package services

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
)

// ErrApprovalRequired — o desconto do acordo passa do limiar de alçada e quem
// está operando não tem a permissão de aprovar. O handler traduz em 403.
var ErrApprovalRequired = errors.New("desconto acima do limiar exige aprovação")

// Limiar de alçada de desconto (mesma variável do gate M11 das cobranças).
const (
	defaultAdjustmentApprovalThresholdBRL = 5000.0
	adjustmentThresholdEnv                = "FINANCIAL_ADJUSTMENT_APPROVAL_THRESHOLD_BRL"
)

// AdjustmentApprovalThresholdBRL resolve o limiar a partir do ambiente.
// Valor inválido ou negativo cai no default — nunca em "sem limiar": erro de
// configuração não pode afrouxar o controle.
func AdjustmentApprovalThresholdBRL() float64 {
	raw := strings.TrimSpace(os.Getenv(adjustmentThresholdEnv))
	if raw == "" {
		return defaultAdjustmentApprovalThresholdBRL
	}
	value, err := strconv.ParseFloat(raw, 64)
	if err != nil || value < 0 {
		return defaultAdjustmentApprovalThresholdBRL
	}
	return value
}

// ErrAgreementConflict — já existe acordo vigente para o caso (409).
var ErrAgreementConflict = errors.New("caso já possui acordo vigente")

// WithAgreementRepository injeta o repositório do acordo (Fase 2).
func (s *CollectionService) WithAgreementRepository(repo collection.AgreementRepository) *CollectionService {
	s.agreementRepo = repo
	return s
}

// WithChargeService injeta o serviço de cobrança usado para materializar as
// parcelas do acordo e dar baixa nas cobranças (Fase 2).
func (s *CollectionService) WithChargeService(cs *ChargeService) *CollectionService {
	s.chargeService = cs
	return s
}

// WithTransactionService injeta o serviço de lançamentos usado para registrar
// as custas do processo judicial como despesa (Fase 2, G12).
func (s *CollectionService) WithTransactionService(ts *TransactionService) *CollectionService {
	s.transactionService = ts
	return s
}

// WithApprovalThreshold define o valor de desconto a partir do qual o acordo
// exige segunda assinatura (`finance:approve_adjustment`). Zero desabilita a
// exigência.
func (s *CollectionService) WithApprovalThreshold(v float64) *CollectionService {
	s.approvalThreshold = v
	return s
}

// CreateAgreement formaliza o acordo do caso (G2 do plano).
//
// Efeitos, na ordem em que acontecem (a ordem importa — ver comentário):
//  1. valida entrada e estado do caso;
//  2. cria o acordo (ACTIVE);
//  3. cria as cobranças das parcelas (entrada + N parcelas), cada uma com chave
//     de idempotência derivada de (acordo, parcela);
//  4. troca as cobranças do caso pelas parcelas e o coloca em NEGOTIATED;
//  5. cancela as cobranças originais, com motivo.
//
// Por que criar as parcelas ANTES de cancelar as originais: o pagamento de
// qualquer cobrança do caso dispara a reconciliação, que resolve o caso quando
// todas as cobranças estão fechadas. Cancelar primeiro deixaria o caso com
// apenas cobranças canceladas por alguns instantes — e o caso seria encerrado
// como RESOLVED no meio do acordo.
func (s *CollectionService) CreateAgreement(
	ctx context.Context,
	tenantID, collectionID string,
	in collection.NewAgreementInput,
	actor string,
	canApprove bool,
) (*collection.Collection, *collection.Agreement, error) {
	if s.agreementRepo == nil || s.chargeService == nil {
		return nil, nil, fmt.Errorf("agreement repository and charge service are required")
	}

	var (
		atualizado *collection.Collection
		acordo     *collection.Agreement
	)
	err := s.runTx(ctx, func(ctx context.Context) error {
		if s.db != nil && database.TxFromCtx(ctx) != nil {
			if _, err := s.db.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", tenantID+":collection:agreement:"+collectionID); err != nil {
				return fmt.Errorf("lock collection agreement: %w", err)
			}
		}

		caso, err := s.GetByID(ctx, tenantID, collectionID)
		if err != nil {
			return err
		}
		if caso.Status == collection.StatusResolved {
			return fmt.Errorf("%w: caso resolvido não aceita acordo", collection.ErrInvalidStatusTransition)
		}
		if !caso.CanTransitionTo(collection.StatusNegotiated) {
			return fmt.Errorf("%w: caso em %s não pode ser negociado (cancele a garantia ou encerre o processo antes)",
				collection.ErrInvalidStatusTransition, caso.Status)
		}

		existing, err := s.agreementRepo.GetActiveByCollection(ctx, tenantID, collectionID)
		if err != nil {
			return err
		}
		if existing != nil {
			return fmt.Errorf("%w (acordo %s em %s)", ErrAgreementConflict, existing.ID, existing.Status)
		}

		now := time.Now()
		in.OriginalTotal = caso.TotalDebt
		in.CreatedBy = actor
		if err := in.Validate(now); err != nil {
			return err
		}

		approvalRequired := s.approvalThreshold > 0 && in.Discount > s.approvalThreshold
		if approvalRequired && !canApprove {
			return fmt.Errorf("%w: desconto de %.2f acima do limiar de %.2f",
				ErrApprovalRequired, in.Discount, s.approvalThreshold)
		}

		acordo = collection.NewAgreement(collectionID, tenantID, caso.ContractID, in, now)
		acordo.OriginalChargeIDs = append([]string(nil), caso.ChargeIDs...)
		acordo.ApprovalRequired = approvalRequired
		if approvalRequired && canApprove {
			acordo.ApprovedBy = actor
		}

		originais, err := s.chargeRepo.ListByIDs(ctx, tenantID, caso.ChargeIDs)
		if err != nil {
			return err
		}
		modelo := &charge.Charge{TenantPartyID: caso.DebtorID, TenantID: tenantID, ContractID: caso.ContractID, Type: charge.TypeOther}
		for _, c := range originais {
			if c == nil {
				continue
			}
			if modelo.OwnerID == "" {
				modelo = c
			}
		}

		parcelas := acordo.Parcelas()
		criadas := make([]string, 0, len(parcelas))
		for _, p := range parcelas {
			descricao := fmt.Sprintf("Acordo %s — parcela %d/%d", shortID(acordo.ID), p.Numero, acordo.Installments)
			if p.EhEntrada {
				descricao = fmt.Sprintf("Acordo %s — entrada", shortID(acordo.ID))
			}
			sourceID := events.DeriveNotificationID(acordo.ID, "agreement-installment", fmt.Sprintf("%d", p.Numero))
			nova, err := s.chargeService.CreateWithSourceEventID(
				ctx, sourceID,
				caso.ContractID, modelo.DealID, modelo.LeadID, modelo.TenantPartyID, modelo.OwnerID, modelo.PropertyID,
				tenantID, modelo.Type, descricao,
				p.Vencimento.Format("2006-01"), p.Valor, p.Vencimento,
			)
			if err != nil {
				return fmt.Errorf("criar parcela %d do acordo: %w", p.Numero, err)
			}
			criadas = append(criadas, nova.ID)
		}
		acordo.InstallmentChargeIDs = criadas

		if err := s.agreementRepo.Create(ctx, acordo); err != nil {
			return err
		}

		valorAcordado := acordo.TotalAmount
		caso.ChargeIDs = append([]string(nil), criadas...)
		caso.TotalDebt = valorAcordado
		caso.NegotiatedAmount = &valorAcordado
		negociadoEm := now
		caso.NegotiatedDate = &negociadoEm
		caso.Actions = append(caso.Actions, collection.Action{
			Date:        now,
			Type:        "agreement_created",
			Description: fmt.Sprintf("Acordo de R$ %.2f em %dx%s (desconto de R$ %.2f)", valorAcordado, acordo.Installments, entradaDescricao(acordo), acordo.Discount),
			UserID:      actor,
		})
		atualizado, err = s.UpdateDetails(ctx, caso, collection.StatusNegotiated, actor)
		if err != nil {
			// Sem DB/tx (fakes unitários), compensa em memória como antes.
			if database.TxFromCtx(ctx) == nil {
				for _, id := range criadas {
					if _, cErr := s.chargeService.Cancel(ctx, tenantID, id, "acordo não aplicado: "+err.Error()); cErr != nil {
						log.Printf("[Collections] compensation failed for installment %s: %v", id, cErr)
					}
				}
				acordo.Cancel("acordo não aplicado: "+err.Error(), now)
				if uErr := s.agreementRepo.Update(ctx, acordo); uErr != nil {
					log.Printf("[Collections] compensation failed for agreement %s: %v", acordo.ID, uErr)
				}
			}
			return err
		}

		for _, id := range acordo.OriginalChargeIDs {
			if _, err := s.chargeService.Cancel(ctx, tenantID, id, "renegociada no acordo "+shortID(acordo.ID)); err != nil {
				if database.TxFromCtx(ctx) != nil {
					return fmt.Errorf("cancelar cobrança original %s do acordo: %w", id, err)
				}
				log.Printf("[Collections] failed to cancel original charge %s of agreement %s: %v", id, acordo.ID, err)
			}
		}

		s.publishAgreementEvent(ctx, "collection.agreement_created", contracts.CollectionAgreementEventPayload{
			AgreementID:    acordo.ID,
			CollectionID:   collectionID,
			ContractID:     caso.ContractID,
			TenantID:       tenantID,
			TotalAmount:    acordo.TotalAmount,
			Discount:       acordo.Discount,
			Installments:   acordo.Installments,
			OriginalTotal:  acordo.OriginalTotal,
			InstallmentIDs: criadas,
			Status:         string(acordo.Status),
			Timestamp:      now.UTC().Format(time.RFC3339),
		})

		atualizado.Agreement = acordo
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	return atualizado, acordo, nil
}

// GetAgreement devolve o acordo vigente do caso (nil quando não existe).
func (s *CollectionService) GetAgreement(ctx context.Context, tenantID, collectionID string) (*collection.Agreement, error) {
	if s.agreementRepo == nil {
		return nil, fmt.Errorf("agreement repository is required")
	}
	if _, err := s.GetByID(ctx, tenantID, collectionID); err != nil {
		return nil, err
	}
	return s.agreementRepo.GetActiveByCollection(ctx, tenantID, collectionID)
}

// BreakAgreement quebra o acordo: o caso volta a ACTIVE e as parcelas não pagas
// seguem como dívida vencida (são elas a dívida agora).
//
// `restoreDiscount` recria o desconto concedido como cobrança nova
// ("restabelecimento do desconto"), que é a prática comum quando o acordo não é
// cumprido. Fica DESLIGADO por padrão: criar dívida é decisão do operador, não
// efeito colateral de um clique.
func (s *CollectionService) BreakAgreement(ctx context.Context, tenantID, collectionID, reason, actor string, restoreDiscount bool) (*collection.Collection, *collection.Agreement, error) {
	return s.endAgreement(ctx, tenantID, collectionID, reason, actor, restoreDiscount, true)
}

// CancelAgreement encerra o acordo sem tratar como quebra (erro de cadastro).
func (s *CollectionService) CancelAgreement(ctx context.Context, tenantID, collectionID, reason, actor string) (*collection.Collection, *collection.Agreement, error) {
	return s.endAgreement(ctx, tenantID, collectionID, reason, actor, false, false)
}

func (s *CollectionService) endAgreement(ctx context.Context, tenantID, collectionID, reason, actor string, restoreDiscount, quebra bool) (*collection.Collection, *collection.Agreement, error) {
	if s.agreementRepo == nil {
		return nil, nil, fmt.Errorf("agreement repository is required")
	}
	var (
		atualizado *collection.Collection
		acordo     *collection.Agreement
	)
	err := s.runTx(ctx, func(ctx context.Context) error {
		if s.db != nil && database.TxFromCtx(ctx) != nil {
			if _, err := s.db.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", tenantID+":collection:agreement:"+collectionID); err != nil {
				return fmt.Errorf("lock collection agreement end: %w", err)
			}
		}
		var err error
		acordo, err = s.agreementRepo.GetActiveByCollection(ctx, tenantID, collectionID)
		if err != nil {
			return err
		}
		if acordo == nil {
			return collection.ErrAgreementNotFound
		}

		now := time.Now()
		if quebra {
			err = acordo.Break(reason, now)
		} else {
			err = acordo.Cancel(reason, now)
		}
		if err != nil {
			return err
		}
		if err := s.agreementRepo.Update(ctx, acordo); err != nil {
			return err
		}

		var (
			pagas         []string
			emAberto      []string
			pagoCents     int64
			restabelecida float64
		)
		if s.chargeService != nil && s.chargeRepo != nil {
			parcelas, err := s.chargeRepo.ListByIDs(ctx, tenantID, acordo.InstallmentChargeIDs)
			if err != nil {
				return err
			}
			for _, p := range parcelas {
				if p == nil {
					continue
				}
				if p.PaidAmount != nil {
					pagoCents += p.PaidAmount.Cents()
				}
				if charge.IsOutstandingStatus(p.Status) {
					emAberto = append(emAberto, p.ID)
					continue
				}
				pagas = append(pagas, p.ID)
			}
		}

		descontoCents := valueobjects.NewMoneyFromFloat(acordo.Discount).Cents()
		if quebra && restoreDiscount {
			descontoCents = 0
		}
		originalCents := valueobjects.NewMoneyFromFloat(acordo.OriginalTotal).Cents()
		restabelecidaCents := originalCents - descontoCents - pagoCents
		if restabelecidaCents < 0 {
			restabelecidaCents = 0
		}
		restabelecida = float64(restabelecidaCents) / 100.0

		caso, err := s.GetByID(ctx, tenantID, collectionID)
		if err != nil {
			return err
		}

		var restabelecidaID string
		if restabelecidaCents > 0 && s.chargeService != nil {
			sourceID := events.DeriveNotificationID(acordo.ID, "agreement-debt-restored", fmt.Sprintf("%t", quebra))
			descricao := fmt.Sprintf("Dívida restabelecida — acordo %s %s", shortID(acordo.ID), map[bool]string{true: "quebrado", false: "cancelado"}[quebra])
			if quebra && restoreDiscount && acordo.Discount > 0 {
				descricao += " (desconto revogado)"
			}
			nova, err := s.chargeService.CreateWithSourceEventID(
				ctx, sourceID,
				caso.ContractID, "", "", caso.DebtorID, donoDoCaso(ctx, s, caso), imovelDoCaso(ctx, s, caso),
				tenantID, charge.TypeOther, descricao,
				now.Format("2006-01"), restabelecida, now.AddDate(0, 0, 5),
			)
			if err != nil {
				return fmt.Errorf("restabelecer a dívida do acordo: %w", err)
			}
			restabelecidaID = nova.ID
		}

		caso.ChargeIDs = append(append([]string(nil), pagas...), restabelecidaID)
		for _, id := range caso.ChargeIDs {
			if id == "" {
				caso.ChargeIDs = caso.ChargeIDs[:len(caso.ChargeIDs)-1]
				break
			}
		}
		caso.TotalDebt = restabelecida

		acao := "agreement_cancelled"
		if quebra {
			acao = "agreement_broken"
		}
		caso.Actions = append(caso.Actions, collection.Action{
			Date:        now,
			Type:        acao,
			Description: fmt.Sprintf("Acordo %s: %s (dívida restabelecida em R$ %.2f)", shortID(acordo.ID), reason, restabelecida),
			UserID:      actor,
		})
		atualizado, err = s.UpdateDetails(ctx, caso, collection.StatusActive, actor)
		if err != nil {
			return err
		}

		for _, id := range emAberto {
			if _, err := s.chargeService.Cancel(ctx, tenantID, id, "acordo encerrado: "+reason); err != nil {
				if database.TxFromCtx(ctx) != nil {
					return fmt.Errorf("cancelar parcela em aberto %s: %w", id, err)
				}
				log.Printf("[Collections] failed to cancel open installment %s: %v", id, err)
			}
		}

		evento := "collection.agreement_cancelled"
		if quebra {
			evento = "collection.agreement_broken"
		}
		s.publishAgreementEvent(ctx, evento, contracts.CollectionAgreementEventPayload{
			AgreementID:   acordo.ID,
			CollectionID:  collectionID,
			ContractID:    caso.ContractID,
			TenantID:      tenantID,
			TotalAmount:   acordo.TotalAmount,
			Discount:      acordo.Discount,
			Installments:  acordo.Installments,
			OriginalTotal: acordo.OriginalTotal,
			Status:        string(acordo.Status),
			Reason:        reason,
			Timestamp:     now.UTC().Format(time.RFC3339),
		})

		atualizado.Agreement = acordo
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	return atualizado, acordo, nil
}

// recalcularDividaDoCaso soma o saldo das cobranças abertas do caso.
func (s *CollectionService) recalcularDividaDoCaso(ctx context.Context, caso *collection.Collection) (float64, error) {
	if s.chargeRepo == nil || caso == nil || len(caso.ChargeIDs) == 0 {
		return caso.TotalDebt, nil
	}
	charges, err := s.chargeRepo.ListByIDs(ctx, caso.TenantID, caso.ChargeIDs)
	if err != nil {
		return 0, err
	}
	total := 0.0
	for _, c := range charges {
		if c == nil || !charge.IsOutstandingStatus(c.Status) {
			continue
		}
		saldo := c.TotalAmount.Float()
		if c.PaidAmount != nil {
			saldo -= c.PaidAmount.Float()
		}
		if saldo > 0 {
			total += saldo
		}
	}
	return total, nil
}

// ReconcileAgreement marca o acordo como cumprido quando todas as parcelas
// estão fechadas. Chamado no caminho de pagamento (ResolveChargePayment).
//
// Só o cumprimento é automático: quebra de acordo tem efeito financeiro (volta a
// cobrar, pode restabelecer desconto) e é decisão do operador, não do motor.
func (s *CollectionService) ReconcileAgreement(ctx context.Context, tenantID, collectionID string) {
	if s.agreementRepo == nil || s.chargeRepo == nil {
		return
	}
	var fulfilledID string
	err := s.runTx(ctx, func(ctx context.Context) error {
		if s.db != nil && database.TxFromCtx(ctx) != nil {
			if _, err := s.db.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", tenantID+":collection:agreement:"+collectionID); err != nil {
				return fmt.Errorf("lock collection agreement reconcile: %w", err)
			}
		}
		acordo, err := s.agreementRepo.GetActiveByCollection(ctx, tenantID, collectionID)
		if err != nil || acordo == nil {
			return err
		}
		if len(acordo.InstallmentChargeIDs) == 0 {
			return nil
		}
		charges, err := s.chargeRepo.ListByIDs(ctx, tenantID, acordo.InstallmentChargeIDs)
		if err != nil {
			return err
		}
		for _, c := range charges {
			if c != nil && charge.IsOutstandingStatus(c.Status) {
				return nil // ainda há parcela aberta
			}
		}
		acordo.Fulfill(time.Now())
		if err := s.agreementRepo.Update(ctx, acordo); err != nil {
			return err
		}
		fulfilledID = acordo.ID
		return nil
	})
	if err != nil {
		log.Printf("[Collections] failed to fulfill agreement for collection %s: %v", collectionID, err)
		return
	}
	if fulfilledID == "" {
		return
	}
	audit.Record(ctx, audit.Entry{
		Action:     "collection.agreement_fulfilled",
		EntityType: "Collection",
		EntityID:   collectionID,
		After:      map[string]any{"agreement_id": fulfilledID},
		Metadata:   map[string]any{"path": "ReconcileAgreement", "tenant_id": tenantID},
	})
}

func (s *CollectionService) publishAgreementEvent(ctx context.Context, name string, payload contracts.CollectionAgreementEventPayload) {
	if s.eventBus == nil {
		return
	}
	event := contracts.CollectionAgreementEvent{
		EventIDVal: events.DeriveNotificationID(payload.AgreementID, name, payload.Status),
		Data:       payload,
	}
	event.EventName = name
	publish := func() {
		if err := s.eventBus.PublishReliable(context.Background(), event); err != nil {
			log.Printf("[Collections] failed to publish %s for agreement %s: %v", name, payload.AgreementID, err)
		}
	}
	if !database.DeferUntilCommit(ctx, publish) {
		if err := s.eventBus.PublishReliable(ctx, event); err != nil {
			log.Printf("[Collections] failed to publish %s for agreement %s: %v", name, payload.AgreementID, err)
		}
	}
}

func entradaDescricao(a *collection.Agreement) string {
	if a == nil || a.DownPayment <= 0 {
		return ""
	}
	return fmt.Sprintf(" com entrada de R$ %.2f", a.DownPayment)
}

func shortID(id string) string {
	if len(id) <= 8 {
		return id
	}
	return id[:8]
}

// donoDoCaso e imovelDoCaso leem o vínculo econômico das cobranças do caso.
//
// Usado no restabelecimento de desconto (acordo quebrado): a cobrança nova
// precisa nascer com o mesmo dono/imóvel, senão o pagamento dela não gera
// repasse ao proprietário.
func donoDoCaso(ctx context.Context, s *CollectionService, caso *collection.Collection) string {
	c := primeiraCobrancaDoCaso(ctx, s, caso)
	if c == nil {
		return ""
	}
	return c.OwnerID
}

func imovelDoCaso(ctx context.Context, s *CollectionService, caso *collection.Collection) string {
	c := primeiraCobrancaDoCaso(ctx, s, caso)
	if c == nil {
		return ""
	}
	return c.PropertyID
}

func primeiraCobrancaDoCaso(ctx context.Context, s *CollectionService, caso *collection.Collection) *charge.Charge {
	if s.chargeRepo == nil || caso == nil || len(caso.ChargeIDs) == 0 {
		return nil
	}
	charges, err := s.chargeRepo.ListByIDs(ctx, caso.TenantID, caso.ChargeIDs)
	if err != nil {
		return nil
	}
	for _, c := range charges {
		if c != nil {
			return c
		}
	}
	return nil
}
