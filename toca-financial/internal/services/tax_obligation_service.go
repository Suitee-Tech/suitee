package services

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
	"github.com/oginoino/toca/toca-financial/internal/domain/tax_obligation"
)

// TaxObligationService dá vida ao tributo retido na comissão.
//
// O plano de contas tem "Tributos retidos a recolher" (2.1.05) e a liquidação da
// comissão credita essa conta pelos descontos de IRRF/INSS/ISS. Faltava o
// passivo ter existência: quanto foi retido, de quem, em que competência, até
// quando recolher e quando foi recolhido. Sem isso o valor ficava parado na
// conta contábil, o operador não tinha o que pagar e a imobiliária não conseguia
// provar o recolhimento.
//
// A obrigação é DERIVADA da comissão (itens = desconto que a originou), então
// toda operação aqui é idempotente e reconstruível: `SyncCommission` recalcula a
// partir do estado atual da comissão e pode ser chamada quantas vezes for
// preciso (retry, correção, ou uma passada de reparo).
type TaxObligationService struct {
	repo tax_obligation.Repository
	// commissions é a fonte da verdade dos descontos (a obrigação é derivada).
	commissions commissionLookup
	journal     *JournalService
	db          *database.PostgresDB
	now         func() time.Time
}

// NewTaxObligationService recebe o repositório das obrigações e o das comissões
// (de onde os descontos são derivados).
func NewTaxObligationService(repo tax_obligation.Repository, commissions commissionLookup) *TaxObligationService {
	return &TaxObligationService{repo: repo, commissions: commissions, now: time.Now}
}

// WithDB injeta o pool para tornar Pay e recomputações atômicos no razão e
// serializados por obrigação via advisory lock.
func (s *TaxObligationService) WithDB(db *database.PostgresDB) *TaxObligationService {
	s.db = db
	return s
}

func (s *TaxObligationService) runTx(ctx context.Context, fn func(context.Context) error) error {
	return runInServiceOrFallbackTx(ctx, s.db, fn)
}

// WithJournal liga o lançamento contábil da baixa (débito em tributos retidos /
// crédito em caixa). Sem ele a baixa é registrada, mas o razão não é fechado.
func (s *TaxObligationService) WithJournal(journalService *JournalService) *TaxObligationService {
	s.journal = journalService
	return s
}

func (s *TaxObligationService) lockTenantObligations(ctx context.Context, tenantID string) error {
	if s.db != nil && database.TxFromCtx(ctx) != nil && strings.TrimSpace(tenantID) != "" {
		if _, err := s.db.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", tenantID+":tax_obligation:tenant"); err != nil {
			return fmt.Errorf("lock tax obligation: %w", err)
		}
	}
	return nil
}

// ApplyDeduction registra o desconto de uma comissão na obrigação da competência.
// Chamado dentro do fluxo que lança o desconto.
func (s *TaxObligationService) ApplyDeduction(ctx context.Context, c *commission.Commission, d commission.Deduction) error {
	if s == nil || s.repo == nil || c == nil {
		return nil
	}
	kind, ok := taxKindForDeduction(d.Kind)
	if !ok {
		return fmt.Errorf("tax obligation: tipo de desconto desconhecido %q", d.Kind)
	}
	return s.runTx(ctx, func(ctx context.Context) error {
		if err := s.lockTenantObligations(ctx, c.TenantID); err != nil {
			return err
		}
		return s.applyItems(ctx, c, []commission.Deduction{d}, kind)
	})
}

// SyncCommission recalcula as obrigações desta comissão a partir dos descontos
// atuais: apaga o que ela tinha e relança. É o caminho de reparo e o que garante
// que remoção de desconto (ou mudança de valor) não deixe obrigação fantasma.
func (s *TaxObligationService) SyncCommission(ctx context.Context, tenantID, commissionID string) error {
	if s == nil || s.repo == nil || strings.TrimSpace(commissionID) == "" {
		return nil
	}
	if s.commissions == nil {
		return errors.New("tax obligation service requires a commission lookup")
	}
	return s.runTx(ctx, func(ctx context.Context) error {
		if err := s.lockTenantObligations(ctx, tenantID); err != nil {
			return err
		}
		c, err := s.commissions.GetByID(ctx, tenantID, commissionID)
		if err != nil || c == nil {
			return err
		}
		return s.syncCommissionObligations(ctx, c)
	})
}

// commissionLookup é o mínimo que o serviço precisa da comissão.
type commissionLookup interface {
	GetByID(ctx context.Context, tenantID, id string) (*commission.Commission, error)
	List(ctx context.Context, tenantID string, limit, offset int64) ([]*commission.Commission, int64, error)
}

// Recompute reconstrói as obrigações a partir das comissões do tenant — a
// ferramenta de reparo de uma sincronização que falhou (o desconto está gravado
// na comissão, então a obrigação é sempre derivável). Sem `commissionID`,
// reprocessa as comissões recentes.
func (s *TaxObligationService) Recompute(ctx context.Context, tenantID, commissionID string) (int, error) {
	if s == nil || s.repo == nil {
		return 0, nil
	}
	if s.commissions == nil {
		return 0, errors.New("tax obligation service requires a commission lookup")
	}
	lookup := s.commissions
	if strings.TrimSpace(commissionID) != "" {
		if err := s.SyncCommission(ctx, tenantID, commissionID); err != nil {
			return 0, err
		}
		return 1, nil
	}
	processed := 0
	err := s.runTx(ctx, func(ctx context.Context) error {
		if err := s.lockTenantObligations(ctx, tenantID); err != nil {
			return err
		}
		const pageSize int64 = 200
		for offset := int64(0); ; offset += pageSize {
			commissions, _, err := lookup.List(ctx, tenantID, pageSize, offset)
			if err != nil {
				return err
			}
			if len(commissions) == 0 {
				break
			}
			for _, c := range commissions {
				if c == nil {
					continue
				}
				if err := s.syncCommissionObligations(ctx, c); err != nil {
					return fmt.Errorf("comissão %s: %w", c.ID, err)
				}
				processed++
			}
			if int64(len(commissions)) < pageSize {
				break
			}
		}
		return nil
	})
	return processed, err
}

// RemoveCommission registra que a comissão saiu (cancelamento/estorno) — os itens
// dela deixam de contar como retenção ativa.
func (s *TaxObligationService) RemoveCommission(ctx context.Context, c *commission.Commission, reason string) error {
	if s == nil || s.repo == nil || c == nil {
		return nil
	}
	_ = reason
	return s.runTx(ctx, func(ctx context.Context) error {
		if err := s.lockTenantObligations(ctx, c.TenantID); err != nil {
			return err
		}
		for _, kind := range taxKindsForDeductions(c.Deductions) {
			competences := competencesForKind(c.Deductions, kind)
			for _, competence := range competences {
				obligation, err := s.repo.GetByKindCompetence(ctx, c.TenantID, kind, competence)
				if err != nil || obligation == nil {
					if err != nil {
						return err
					}
					continue
				}
				expected := obligation.UpdatedAt
				if _, err := obligation.RemoveCommissionItems(c.ID, s.now()); err != nil {
					return err
				}
				if err := s.persist(ctx, obligation, expected); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// EnsureDeductionChangeAllowed barra mudança em desconto cujo tributo já foi
// RECOLHIDO.
//
// O ciclo do dinheiro é: desconto → obrigação aberta → guia recolhida. Depois do
// recolhimento, mexer no desconto (remover, ou lançar outro na mesma
// competência) deixaria o razão contando um imposto que não corresponde mais ao
// que foi retido do corretor. O caminho para desfazer é estorno, não edição.
func (s *TaxObligationService) EnsureDeductionChangeAllowed(ctx context.Context, tenantID string, kind commission.DeductionKind, competence string) error {
	if s == nil || s.repo == nil {
		return nil
	}
	if err := s.lockTenantObligations(ctx, tenantID); err != nil {
		return err
	}
	taxKind, ok := taxKindForDeduction(kind)
	if !ok || strings.TrimSpace(competence) == "" {
		return nil
	}
	obligation, err := s.repo.GetByKindCompetence(ctx, tenantID, taxKind, competence)
	if err != nil {
		return err
	}
	if obligation == nil || obligation.Status != tax_obligation.StatusPaid {
		return nil
	}
	return fmt.Errorf("%w: %s da competência %s já foi recolhido — estorne o recolhimento antes de mexer no desconto",
		tax_obligation.ErrAlreadySettled, taxKind, competence)
}

// Pay dá baixa na obrigação: registra o comprovante do recolhimento e fecha o
// razão (débito em tributos retidos / crédito em caixa). Idempotente pelo
// source_event_id do lançamento, então um retry não recolhe duas vezes.
func (s *TaxObligationService) Pay(ctx context.Context, tenantID, id, actor, proofURL, proofFilename, note string) (*tax_obligation.Obligation, error) {
	var result *tax_obligation.Obligation
	err := s.runTx(ctx, func(ctx context.Context) error {
		if err := s.lockTenantObligations(ctx, tenantID); err != nil {
			return err
		}
		if s.db != nil {
			if _, err := s.db.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", tenantID+":tax_obligation:"+id); err != nil {
				return fmt.Errorf("lock tax obligation pay: %w", err)
			}
		}
		obligation, err := s.repo.GetByID(ctx, tenantID, id)
		if err != nil {
			return err
		}
		if obligation == nil {
			return tax_obligation.ErrNotFound
		}
		expected := obligation.UpdatedAt
		if err := obligation.Pay(actor, proofURL, proofFilename, note, s.now()); err != nil {
			return err
		}
		if s.journal != nil && obligation.JournalEntryID == "" {
			entry, err := s.buildSettlementEntry(obligation, actor)
			if err != nil {
				return err
			}
			sourceEventID := "tax_obligation.settled:" + obligation.ID
			created, err := s.journal.CreateCanonicalWithSourceEventID(ctx, sourceEventID, entry)
			if err != nil {
				return fmt.Errorf("registrar recolhimento no razão: %w", err)
			}
			if created != nil {
				obligation.JournalEntryID = created.ID
			}
		}
		if err := s.repo.Update(ctx, obligation, expected); err != nil {
			return err
		}
		result = obligation
		return nil
	})
	return result, err
}

// buildSettlementEntry monta o lançamento do recolhimento: a obrigação
// (2.1.05 — tributos retidos a recolher) é baixada contra o caixa.
func (s *TaxObligationService) buildSettlementEntry(o *tax_obligation.Obligation, actor string) (*journal.Entry, error) {
	if o.AmountCents <= 0 {
		return nil, fmt.Errorf("obrigação %s sem valor a recolher", o.ID)
	}
	paidAt := s.now()
	if o.PaidAt != nil && !o.PaidAt.IsZero() {
		paidAt = *o.PaidAt
	}
	debitAccount := journal.AccountTaxWithheld
	if o.Kind == tax_obligation.KindOutros {
		debitAccount = journal.AccountOtherPayable
	}
	entry, err := journal.New(o.TenantID, "", fmt.Sprintf("Recolhimento de %s — competência %s", o.Kind, o.Competence), paidAt, []journal.Leg{
		{Account: debitAccount, Direction: journal.Debit, AmountCents: o.AmountCents},
		{Account: journal.AccountCash, Direction: journal.Credit, AmountCents: o.AmountCents},
	})
	if err != nil {
		return nil, err
	}
	entry.OperationID = o.ID
	entry.CashFlowSource = "tax_obligation"
	return entry, nil
}

func (s *TaxObligationService) List(ctx context.Context, tenantID string, filter tax_obligation.ListFilter) ([]*tax_obligation.Obligation, error) {
	return s.repo.List(ctx, tenantID, filter)
}

func (s *TaxObligationService) Totals(ctx context.Context, tenantID string, filter tax_obligation.ListFilter) (*tax_obligation.Totals, error) {
	return s.repo.Totals(ctx, tenantID, filter)
}

func (s *TaxObligationService) GetByID(ctx context.Context, tenantID, id string) (*tax_obligation.Obligation, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

// applyItems lança os descontos de um tipo na obrigação da competência,
// criando-a quando ainda não existe.
func (s *TaxObligationService) applyItems(ctx context.Context, c *commission.Commission, deductions []commission.Deduction, kind tax_obligation.Kind) error {
	for _, deduction := range deductions {
		competence := competenceFor(c, deduction)
		obligation, err := s.repo.GetByKindCompetence(ctx, c.TenantID, kind, competence)
		if err != nil {
			return err
		}
		if obligation == nil {
			obligation, err = tax_obligation.New(c.TenantID, kind, competence, s.now())
			if err != nil {
				return err
			}
			if _, err := obligation.ApplyItem(itemFor(c, deduction, competence), s.now()); err != nil {
				return err
			}
			if err := s.repo.Create(ctx, obligation); err != nil {
				return err
			}
			continue
		}
		expected := obligation.UpdatedAt
		changed, err := obligation.ApplyItem(itemFor(c, deduction, competence), s.now())
		if err != nil {
			return err
		}
		if !changed {
			continue
		}
		if err := s.persist(ctx, obligation, expected); err != nil {
			return err
		}
	}
	return nil
}

// syncCommissionObligations alinha as obrigações ao estado ATUAL da comissão:
// remove tudo que ela tinha e relança o que existe hoje.
func (s *TaxObligationService) syncCommissionObligations(ctx context.Context, c *commission.Commission) error {
	// Primeiro tira a comissão de todas as obrigações abertas do tenant, para o
	// caso de o desconto ter mudado de tipo (IRRF → ISS) ou de competência.
	open := []tax_obligation.Status{tax_obligation.StatusOpen}
	const pageSize = 200
	for offset := 0; ; offset += pageSize {
		obligations, err := s.repo.List(ctx, c.TenantID, tax_obligation.ListFilter{Status: open, Limit: pageSize, Offset: offset})
		if err != nil {
			return err
		}
		if len(obligations) == 0 {
			break
		}
		for _, obligation := range obligations {
			expected := obligation.UpdatedAt
			removed, err := obligation.RemoveCommissionItems(c.ID, s.now())
			if err != nil {
				return err
			}
			if removed == 0 {
				continue
			}
			if err := s.persist(ctx, obligation, expected); err != nil {
				return err
			}
		}
		if len(obligations) < pageSize {
			break
		}
	}
	for _, kind := range taxKindsForDeductions(c.Deductions) {
		if err := s.applyItems(ctx, c, deductionsOfKind(c.Deductions, kind), kind); err != nil {
			return err
		}
	}
	return nil
}

func (s *TaxObligationService) persist(ctx context.Context, obligation *tax_obligation.Obligation, expected time.Time) error {
	if err := s.repo.Update(ctx, obligation, expected); err != nil {
		// A revisão pode ter mudado: relê uma vez, mas NEVER sobrescreve uma
		// obrigação que já transitou para PAID/CANCELLED concorrentemente.
		current, getErr := s.repo.GetByID(ctx, obligation.TenantID, obligation.ID)
		if getErr != nil || current == nil {
			return err
		}
		if current.Status == tax_obligation.StatusPaid || current.Status != obligation.Status {
			return fmt.Errorf("%w: obrigação %s alterada concorrentemente para %s", tax_obligation.ErrAlreadySettled, obligation.ID, current.Status)
		}
		if current.UpdatedAt.Equal(expected) {
			return err
		}
		reloaded := *obligation
		reloaded.UpdatedAt = current.UpdatedAt
		return s.repo.Update(ctx, &reloaded, current.UpdatedAt)
	}
	return nil
}

func itemFor(c *commission.Commission, d commission.Deduction, competence string) tax_obligation.Item {
	at := d.CreatedAt
	if at.IsZero() {
		at = time.Now()
	}
	return tax_obligation.Item{
		CommissionID: c.ID,
		DeductionID:  d.ID,
		ContractID:   c.ContractID,
		BrokerID:     c.BrokerID,
		AmountCents:  int64(math.Round(d.Amount * 100)),
		Competence:   competence,
		At:           at.UTC().Truncate(time.Microsecond),
	}
}

// competenceFor é a competência do lançamento: o mês em que o desconto foi
// registrado (carimbado uma vez, em CreatedAt). Sem o carimbo, uma recomputação
// jogaria o mesmo desconto em competências diferentes.
func competenceFor(c *commission.Commission, d commission.Deduction) string {
	at := d.CreatedAt
	if at.IsZero() {
		at = c.UpdatedAt
	}
	if at.IsZero() {
		at = time.Now()
	}
	return tax_obligation.CompetenceOf(at)
}

func taxKindForDeduction(kind commission.DeductionKind) (tax_obligation.Kind, bool) {
	switch kind {
	case commission.DeductionIRRF:
		return tax_obligation.KindIRRF, true
	case commission.DeductionINSS:
		return tax_obligation.KindINSS, true
	case commission.DeductionISS:
		return tax_obligation.KindISS, true
	case commission.DeductionOutros:
		return tax_obligation.KindOutros, true
	default:
		return "", false
	}
}

func taxKindsForDeductions(deductions []commission.Deduction) []tax_obligation.Kind {
	seen := map[tax_obligation.Kind]bool{}
	out := make([]tax_obligation.Kind, 0, 4)
	for _, d := range deductions {
		kind, ok := taxKindForDeduction(d.Kind)
		if !ok || seen[kind] {
			continue
		}
		seen[kind] = true
		out = append(out, kind)
	}
	return out
}

func deductionsOfKind(deductions []commission.Deduction, kind tax_obligation.Kind) []commission.Deduction {
	out := make([]commission.Deduction, 0, len(deductions))
	for _, d := range deductions {
		if mapped, ok := taxKindForDeduction(d.Kind); ok && mapped == kind {
			out = append(out, d)
		}
	}
	return out
}

func competencesForKind(deductions []commission.Deduction, kind tax_obligation.Kind) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(deductions))
	for _, d := range deductions {
		if mapped, ok := taxKindForDeduction(d.Kind); !ok || mapped != kind {
			continue
		}
		competence := tax_obligation.CompetenceOf(d.CreatedAt)
		if seen[competence] {
			continue
		}
		seen[competence] = true
		out = append(out, competence)
	}
	return out
}
