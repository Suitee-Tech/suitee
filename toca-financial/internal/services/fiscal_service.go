package services

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/timeutil"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	"github.com/oginoino/toca/toca-financial/internal/providers"
)

type chargeReader interface {
	List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error)
}

type salePlanReader interface {
	GetByContractID(ctx context.Context, tenantID, contractID string) (*sale_billing_plan.SaleBillingPlan, error)
}

// transferLister é a fatia mínima do repositório de transfers que o
// FiscalService precisa para montar a DIMOB (#418) e os informes de
// rendimentos (#419) — só o List, que já existe na RepositoryInterface
// de transfer. Definir aqui evita acoplar o FiscalService à interface
// inteira e evita mexer em mocks.
type transferLister interface {
	List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error)
}

type FiscalRepository interface {
	CreateDimob(ctx context.Context, d *fiscal.DimobReport) error
	GetDimobByID(ctx context.Context, tenantID, id string) (*fiscal.DimobReport, error)
	ListDimob(ctx context.Context, tenantID string) ([]*fiscal.DimobReport, error)
	GetDimobByYear(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error)
	UpdateDimob(ctx context.Context, d *fiscal.DimobReport) error
	SaveDimob(ctx context.Context, d *fiscal.DimobReport) error

	CreateNfse(ctx context.Context, n *fiscal.Nfse) error
	SaveNfse(ctx context.Context, n *fiscal.Nfse) error
	ListNfse(ctx context.Context, tenantID, status, referenceMonth string, limit, offset int64) ([]*fiscal.Nfse, int64, error)

	CreateInforme(ctx context.Context, i *fiscal.Informe) error
	UpdateInforme(ctx context.Context, i *fiscal.Informe) error
	SaveInforme(ctx context.Context, i *fiscal.Informe) error
	ListInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error)
	GetInformeByID(ctx context.Context, tenantID, id string) (*fiscal.Informe, error)

	ListDeadlines(ctx context.Context, tenantID string) ([]*fiscal.FiscalDeadline, error)
	GetCalendar(ctx context.Context, tenantID string, year int) ([]*fiscal.FiscalDeadline, error)

	AddReportHistory(ctx context.Context, h *fiscal.ReportHistory) error
	SaveReport(ctx context.Context, h *fiscal.ReportHistory) error
	ListReportHistory(ctx context.Context, tenantID string, filter fiscal.ReportHistoryFilter) ([]*fiscal.ReportHistory, int64, error)
	ArchiveReport(ctx context.Context, tenantID, id string) error
	GetReportByID(ctx context.Context, tenantID, id string) (*fiscal.ReportHistory, error)

	CountChargesByYear(ctx context.Context, tenantID string, year int, t string) (int, float64, error)
}

type FiscalService struct {
	repo FiscalRepository
	// transfers é a fonte dos repasses (OwnerTransfer) usada para
	// reconstruir as operações de locação da DIMOB (#418) e os totais
	// anuais por proprietário dos informes de rendimentos (#419).
	// Injetado via WithTransferLister — nil-safe.
	transfers transferLister
	// crmClient resolve nome e CPF/CNPJ de leads (locador/locatário da DIMOB
	// e proprietário dos informes). Opcional — sem ele, os campos de
	// documento/parte saem vazios e a validação orienta o operador.
	crmClient *clients.CrmClient
	// dealClient resolve o contrato (número, data, partes) de cada locação.
	// Opcional — sem ele, número/data do contrato saem vazios (advertência).
	dealClient *clients.DealClient
	// propertyClient resolve o endereço/CEP/UF do imóvel no toca-core.
	// Opcional — sem ele, a validação BLOQUEIA (a RFB não importa sem
	// endereço/CEP), com mensagem apontando cada contrato pendente.
	propertyClient *clients.PropertyClient
	// authClient resolve os dados cadastrais da imobiliária (CNPJ, razão
	// social, CPF do responsável, endereço, UF, código do município).
	authClient *clients.AuthClient
	// charges é a fonte primária (regime de caixa) para rendimentos/aluguéis
	// pagos no ano e pagamentos de venda.
	charges chargeReader
	// salePlans complementa o valor total da operação nos contratos de venda.
	salePlans salePlanReader
	// nfseProvider emite a NFS-e no provedor externo (P1-05). Nil mantém o
	// comportamento legado de emissão local (usado pelos testes antigos);
	// o router injeta o sandbox por padrão.
	nfseProvider providers.NfseProvider
}

func NewFiscalService(repo FiscalRepository) *FiscalService {
	return &FiscalService{repo: repo}
}

// WithNfseProvider injeta o provedor de NFS-e (P1-05). Encadeável.
func (s *FiscalService) WithNfseProvider(p providers.NfseProvider) *FiscalService {
	s.nfseProvider = p
	return s
}

// WithTransferLister injeta o repositório de transfers usado pelo
// BuildDimobFile para montar o TXT da DIMOB (#418). Encadeável, no mesmo
// padrão de TransferService.WithEventBus.
func (s *FiscalService) WithTransferLister(tl transferLister) *FiscalService {
	s.transfers = tl
	return s
}

// WithCrmClient injeta o cliente do CRM, usado pelo GenerateInformes
// para resolver o nome do proprietário (#419) e pela DIMOB para os
// documentos/nomes de locador e locatário. Encadeável.
func (s *FiscalService) WithCrmClient(c *clients.CrmClient) *FiscalService {
	s.crmClient = c
	return s
}

// WithDealClient injeta o cliente de contratos do toca-deal para enriquecer
// a DIMOB (número e data do contrato, partes). Encadeável.
func (s *FiscalService) WithDealClient(c *clients.DealClient) *FiscalService {
	s.dealClient = c
	return s
}

// WithPropertyClient injeta o cliente de imóveis do toca-core para enriquecer
// a DIMOB (endereço/CEP/UF — obrigatórios no leiaute). Encadeável.
func (s *FiscalService) WithPropertyClient(c *clients.PropertyClient) *FiscalService {
	s.propertyClient = c
	return s
}

// WithAuthClient injeta o cliente do toca-auth para preencher o R01 (dados da
// declarante, CPF do responsável e código do município). Encadeável.
func (s *FiscalService) WithAuthClient(c *clients.AuthClient) *FiscalService {
	s.authClient = c
	return s
}

// WithChargeReader injeta o leitor de cobranças para apuração em regime de
// caixa dos aluguéis (R02) e valores pagos de venda (R03). Encadeável.
func (s *FiscalService) WithChargeReader(cr chargeReader) *FiscalService {
	s.charges = cr
	return s
}

// WithSalePlanReader injeta o leitor de planos de venda para obter o valor total
// da operação quando ausente no contrato/negócio. Encadeável.
func (s *FiscalService) WithSalePlanReader(sp salePlanReader) *FiscalService {
	s.salePlans = sp
	return s
}

// ── Calendar ──

func (s *FiscalService) GetCalendar(ctx context.Context, tenantID string, year int) ([]*fiscal.FiscalDeadline, error) {
	deadlines, err := s.repo.GetCalendar(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}

	// Se não houver prazos no banco, retorna array vazio em vez de gerar dados fictícios
	if len(deadlines) == 0 {
		return []*fiscal.FiscalDeadline{}, nil
	}

	return deadlines, nil
}

// Removed getDefaultDeadlines logic since the UI should only display real deadlines from the database.

// ── NFS-e ──

func (s *FiscalService) ListNfse(ctx context.Context, tenantID, referenceMonth, status string, limit, offset int64) ([]*fiscal.Nfse, int64, error) {
	if limit <= 0 {
		limit = 20
	}
	return s.repo.ListNfse(ctx, tenantID, status, referenceMonth, limit, offset)
}

// IssueNfse emite a NFS-e do mês. Com provedor (P1-05) o fluxo é: grava a
// nota como rascunho → chama o provedor → sucesso preenche número da
// autoridade e links (danfe/xml) e marca ISSUED; falha marca ERROR e devolve
// o erro tipado para o operador corrigir/reemitir. Sem provedor (legado),
// a nota é emitida localmente como antes.
// IssueNfseOptions agrupa os campos da emissão de NFS-e (incluindo os campos
// da NFS-e nacional de locação — Grupo 99.03, LC 214/2025).
type IssueNfseOptions struct {
	ReferenceMonth      string
	RecipientID         string
	RecipientDocument   string
	IssuerDocument      string
	ContractID          string
	ChargeID            string
	PropertyID          string
	CTribNac            string
	ISSQNApplicable     *bool
	Amount              float64
	TaxableAmount       float64
	ReimbursementAmount float64
	IBSAmount           float64
	CBSAmount           float64
	ServiceDescription  string
}

// IssueNfse mantém a assinatura legada delegando para IssueNfseWithOptions.
func (s *FiscalService) IssueNfse(ctx context.Context, tenantID, referenceMonth, recipientID string, amount float64, serviceDescription string) (*fiscal.Nfse, error) {
	return s.IssueNfseWithOptions(ctx, tenantID, IssueNfseOptions{
		ReferenceMonth:     referenceMonth,
		RecipientID:        recipientID,
		Amount:             amount,
		ServiceDescription: serviceDescription,
	})
}

// IssueNfseWithOptions emite a NFS-e do mês propagando documento do tomador e
// metadados do Grupo 99.03 (sem ISSQN). Com provedor (P1-05): grava rascunho →
// chama provedor → marca ISSUED ou ERROR auditável. Sem provedor (legado), a
// nota nasce emitida localmente.
func (s *FiscalService) IssueNfseWithOptions(ctx context.Context, tenantID string, opts IssueNfseOptions) (*fiscal.Nfse, error) {
	ctrib := strings.TrimSpace(opts.CTribNac)
	if !fiscal.IsValidRentalCTribNac(ctrib) {
		return nil, fiscal.ErrInvalidCTribNac
	}

	nfse := fiscal.NewNfse(tenantID, opts.ReferenceMonth, opts.RecipientID, opts.Amount, opts.ServiceDescription)
	nfse.RecipientDocument = strings.TrimSpace(opts.RecipientDocument)
	nfse.IssuerDocument = strings.TrimSpace(opts.IssuerDocument)
	nfse.ContractID = strings.TrimSpace(opts.ContractID)
	nfse.ChargeID = strings.TrimSpace(opts.ChargeID)
	nfse.PropertyID = strings.TrimSpace(opts.PropertyID)
	nfse.CTribNac = ctrib
	nfse.TaxableAmount = opts.TaxableAmount
	nfse.ReimbursementAmount = opts.ReimbursementAmount
	nfse.IBSAmount = opts.IBSAmount
	nfse.CBSAmount = opts.CBSAmount
	if opts.ISSQNApplicable != nil {
		v := *opts.ISSQNApplicable
		nfse.ISSQNApplicable = &v
	} else if fiscal.IsGroup99CTribNac(ctrib) {
		issqn := false
		nfse.ISSQNApplicable = &issqn
	}

	if cfgCheck, ok := s.nfseProvider.(interface{ IsConfigured() bool }); ok && !cfgCheck.IsConfigured() {
		return nil, providers.ErrNfseProviderNotConfigured
	}

	if s.nfseProvider == nil {
		// Legado: sem provedor a nota nasce emitida localmente (mesma
		// semântica de antes do P1-05 — um único write, sem SaveNfse).
		nfse.Status = fiscal.NfseStatusIssued
		if err := s.repo.CreateNfse(ctx, nfse); err != nil {
			return nil, err
		}
	} else {
		// P1-05: rascunho → provedor → recibo (ISSUED) ou ERROR auditável.
		if err := s.repo.CreateNfse(ctx, nfse); err != nil {
			return nil, err
		}
		receipt, err := s.nfseProvider.IssueNfse(ctx, providers.NfseIssueInput{
			TenantID:                 tenantID,
			ReferenceMonth:           opts.ReferenceMonth,
			RecipientName:            opts.RecipientID,
			RecipientDocument:        nfse.RecipientDocument,
			IssuerDocument:           nfse.IssuerDocument,
			ContractID:               nfse.ContractID,
			ChargeID:                 nfse.ChargeID,
			PropertyID:               nfse.PropertyID,
			CTribNac:                 nfse.CTribNac,
			ISSQNApplicable:          nfse.ISSQNApplicable,
			AmountCents:              int64(math.Round(opts.Amount * 100)),
			TaxableAmountCents:       int64(math.Round(opts.TaxableAmount * 100)),
			ReimbursementAmountCents: int64(math.Round(opts.ReimbursementAmount * 100)),
			IBSAmountCents:           int64(math.Round(opts.IBSAmount * 100)),
			CBSAmountCents:           int64(math.Round(opts.CBSAmount * 100)),
			ServiceDescription:       opts.ServiceDescription,
			IdempotencyKey:           nfse.ID,
		})
		if err != nil {
			nfse.Status = fiscal.NfseStatusError
			nfse.UpdatedAt = time.Now()
			if saveErr := s.repo.SaveNfse(ctx, nfse); saveErr != nil {
				return nil, fmt.Errorf("nfse provider failed (%v) and error state could not be saved: %w", err, saveErr)
			}
			history := fiscal.NewReportHistory(tenantID, "NFSE", fmt.Sprintf("NFS-e %s/%s — falha de emissão no provedor", opts.ReferenceMonth, opts.RecipientID), "")
			_ = s.repo.SaveReport(ctx, history)
			return nfse, fmt.Errorf("nfse provider rejected/unavailable for %s/%s: %w", opts.ReferenceMonth, opts.RecipientID, err)
		}
		nfse.Number = receipt.AuthorityNumber
		nfse.PDFURL = receipt.AuthorityURL
		nfse.XMLURL = receipt.XMLURL
		if !receipt.IssuedAt.IsZero() {
			nfse.IssueDate = receipt.IssuedAt
		}
		nfse.Status = fiscal.NfseStatusIssued
		nfse.UpdatedAt = time.Now()
		if err := s.repo.SaveNfse(ctx, nfse); err != nil {
			return nil, fmt.Errorf("persist issued nfse receipt: %w", err)
		}
	}

	// Save to report history — o recibo do provedor traz o link da DANFE.
	history := fiscal.NewReportHistory(tenantID, "NFSE", fmt.Sprintf("NFS-e #%s - %s", nfse.Number, opts.ReferenceMonth), nfse.PDFURL)
	_ = s.repo.SaveReport(ctx, history)

	return nfse, nil
}

// ── Informes ──

// ListInformes devolve os informes do ano e preenche, na leitura, o nome do
// proprietário que ficou vazio na geração. Motivo: a leitura interna do lead
// pelo CRM passava pelo pool de aplicação sob RLS — sem claims de JWT a linha
// existia mas era invisível, e o nome saía vazio. Corrigido na origem (pool de
// serviço), este backfill conserta os informes JÁ gerados sem exigir que o
// operador regrave tudo.
func (s *FiscalService) ListInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	informes, err := s.repo.ListInformes(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}
	for _, inf := range informes {
		if inf == nil || strings.TrimSpace(inf.OwnerName) != "" || inf.OwnerID == "" {
			continue
		}
		name := s.resolveOwnerName(ctx, tenantID, inf.OwnerID)
		if name == "" {
			continue
		}
		inf.OwnerName = name
		if err := s.repo.UpdateInforme(ctx, inf); err != nil {
			logger.Warn("informe.owner_name_backfill_failed", "event", "informe.owner_name_backfill_failed", "informe_id", inf.ID, "owner_id", inf.OwnerID, "error", err.Error())
		}
	}
	return informes, nil
}

// GetInformeByID busca um informe de rendimentos por ID dentro do tenant.
func (s *FiscalService) GetInformeByID(ctx context.Context, tenantID, id string) (*fiscal.Informe, error) {
	return s.repo.GetInformeByID(ctx, tenantID, id)
}

// GenerateInformes monta os Informes de Rendimentos do ano — um por
// proprietário (#419) — estritamente em REGIME DE CAIXA: inclui apenas
// repasses efetivamente pagos (PROCESSED) cuja data de liquidação
// (processed_at) cai no ano-calendário no fuso do tenant. Repasses
// PENDING, APPROVED ou CANCELLED nunca entram no informe anual de IRPF.
//
// Todos os acumulados são somados em centavos (int64) para evitar deriva de
// ponto flutuante. Regerar é idempotente: atualiza o registro existente no lugar.
func (s *FiscalService) GenerateInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	if s.transfers == nil {
		return nil, fmt.Errorf("fonte de repasses indisponível para gerar informes")
	}

	loc := timeutil.LocationForTenant(ctx, tenantID)
	allProcessed, err := s.listProcessedTransfers(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	byOwner := map[string]*informeOwnerAgg{}
	for _, tr := range allProcessed {
		if tr == nil || tr.Status != transfer.StatusProcessed || tr.OwnerID == "" {
			continue
		}
		if tr.ProcessedAt == nil || tr.ProcessedAt.IsZero() {
			continue
		}
		if tr.ProcessedAt.In(loc).Year() != year {
			continue
		}
		agg := byOwner[tr.OwnerID]
		if agg == nil {
			agg = &informeOwnerAgg{}
			byOwner[tr.OwnerID] = agg
		}
		grossCents := int64(math.Round(tr.GrossRent * 100))
		adminFeeCents := int64(math.Round(tr.AdminFeeAmount * 100))
		netCents := int64(math.Round(tr.NetAmount * 100))

		agg.grossCents += grossCents
		agg.adminFeeCents += adminFeeCents
		agg.netCents += netCents

		var intermedCents, saleRevenueCents int64
		if tr.EconomicBreakdown != nil {
			intermedCents = tr.EconomicBreakdown.IntermediationRevenueCents
			saleRevenueCents = tr.EconomicBreakdown.AgencyRevenueCents
		}
		agg.intermedCents += intermedCents

		if transferFlow(tr) == "sale" {
			agg.saleGrossCents += grossCents
			agg.saleNetCents += netCents
			if intermedCents > 0 {
				agg.saleIntermedCents += intermedCents
			} else {
				agg.saleIntermedCents += saleRevenueCents
				agg.intermedCents += saleRevenueCents
			}
			agg.saleCount++
			continue
		}
		agg.rentalGrossCents += grossCents
		agg.rentalAdminFeeCents += adminFeeCents
		agg.rentalIntermedCents += intermedCents
		agg.rentalNetCents += netCents
		agg.rentalCount++
	}

	// Indexa os informes já existentes do ano por owner — regerar
	// atualiza o registro no lugar em vez de duplicar.
	existing, err := s.repo.ListInformes(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}
	existingByOwner := make(map[string]*fiscal.Informe, len(existing))
	for _, inf := range existing {
		existingByOwner[inf.OwnerID] = inf
	}

	// Ordena os owners para uma saída determinística.
	ownerIDs := make([]string, 0, len(byOwner))
	for id := range byOwner {
		ownerIDs = append(ownerIDs, id)
	}
	sort.Strings(ownerIDs)

	now := time.Now()
	out := make([]*fiscal.Informe, 0, len(ownerIDs))
	for _, ownerID := range ownerIDs {
		agg := byOwner[ownerID]
		ownerName := s.resolveOwnerName(ctx, tenantID, ownerID)

		if inf := existingByOwner[ownerID]; inf != nil {
			// Só sobrescreve o nome quando o CRM respondeu — não apagar
			// um nome bom por uma falha transitória de rede.
			if ownerName != "" {
				inf.OwnerName = ownerName
			}
			inf.TotalGross = float64(agg.grossCents) / 100
			inf.TotalAdminFee = float64(agg.adminFeeCents) / 100
			inf.TotalIntermediation = float64(agg.intermedCents) / 100
			inf.TotalNet = float64(agg.netCents) / 100
			applyFlowBreakdown(inf, agg)
			inf.Status = fiscal.InformeStatusReady
			inf.GeneratedAt = &now
			if err := s.repo.UpdateInforme(ctx, inf); err != nil {
				return nil, err
			}
			out = append(out, inf)
			continue
		}

		inf := fiscal.NewInforme(
			tenantID, year, ownerID, ownerName,
			float64(agg.grossCents)/100,
			float64(agg.adminFeeCents)/100,
			float64(agg.intermedCents)/100,
			float64(agg.netCents)/100,
		)
		applyFlowBreakdown(inf, agg)
		inf.Status = fiscal.InformeStatusReady
		inf.GeneratedAt = &now
		if err := s.repo.CreateInforme(ctx, inf); err != nil {
			return nil, err
		}
		out = append(out, inf)
	}

	// Owners who previously had an informe in this year but now have zero
	// processed transfers must not stay READY with stale non-zero totals.
	for ownerID, inf := range existingByOwner {
		if _, active := byOwner[ownerID]; active || inf == nil {
			continue
		}
		inf.TotalGross = 0
		inf.TotalAdminFee = 0
		inf.TotalIntermediation = 0
		inf.TotalNet = 0
		applyFlowBreakdown(inf, &informeOwnerAgg{})
		inf.Status = fiscal.InformeStatusPending
		inf.GeneratedAt = &now
		if err := s.repo.UpdateInforme(ctx, inf); err != nil {
			return nil, err
		}
	}

	// Registra a geração no histórico de relatórios fiscais.
	history := fiscal.NewReportHistory(tenantID, "INFORME", fmt.Sprintf("Informes de Rendimentos %d", year), "")
	_ = s.repo.SaveReport(ctx, history)

	return out, nil
}

// informeOwnerAgg agrega os repasses do ano de um proprietário, separando
// locação (renda tributável do proprietário) de venda (ganho de capital, com a
// comissão de intermediação retida pela imobiliária).
type informeOwnerAgg struct {
	grossCents          int64
	adminFeeCents       int64
	intermedCents       int64
	netCents            int64
	rentalGrossCents    int64
	rentalAdminFeeCents int64
	rentalIntermedCents int64
	rentalNetCents      int64
	rentalCount         int
	saleGrossCents      int64
	saleIntermedCents   int64
	saleNetCents        int64
	saleCount           int
}

// applyFlowBreakdown copia os totais por fluxo para o informe.
func applyFlowBreakdown(inf *fiscal.Informe, agg *informeOwnerAgg) {
	if inf == nil || agg == nil {
		return
	}
	inf.RentalGross = float64(agg.rentalGrossCents) / 100
	inf.RentalAdminFee = float64(agg.rentalAdminFeeCents) / 100
	inf.RentalIntermediation = float64(agg.rentalIntermedCents) / 100
	inf.RentalNet = float64(agg.rentalNetCents) / 100
	inf.RentalCount = agg.rentalCount
	inf.SaleGross = float64(agg.saleGrossCents) / 100
	inf.SaleIntermediation = float64(agg.saleIntermedCents) / 100
	inf.SaleNet = float64(agg.saleNetCents) / 100
	inf.SaleCount = agg.saleCount
}

// transferFlow classifica o repasse em locação ("rent") ou venda ("sale").
// O SettlementType é a fonte primária; o fluxo do detalhamento econômico
// cobre linhas antigas gravadas antes do campo.
func transferFlow(tr *transfer.OwnerTransfer) string {
	if tr == nil {
		return "rent"
	}
	if flow := strings.ToLower(strings.TrimSpace(tr.SettlementType)); flow != "" {
		return flow
	}
	if tr.EconomicBreakdown != nil {
		if flow := strings.ToLower(strings.TrimSpace(tr.EconomicBreakdown.Flow)); flow != "" {
			return flow
		}
	}
	return "rent"
}

// resolveOwnerName devolve o nome de exibição do proprietário via CRM.
// Best-effort: sem cliente CRM ou em caso de erro, devolve "" — o
// informe segue válido, apenas sem o nome resolvido.
func (s *FiscalService) resolveOwnerName(ctx context.Context, tenantID, ownerID string) string {
	if s.crmClient == nil || ownerID == "" {
		return ""
	}
	lead, err := s.crmClient.GetLead(ctx, tenantID, ownerID)
	if err != nil || lead == nil {
		return ""
	}
	return lead.Name
}

// ── Report History ──

func (s *FiscalService) ListReports(ctx context.Context, tenantID string, filter fiscal.ReportHistoryFilter) ([]*fiscal.ReportHistory, int64, error) {
	if filter.Limit <= 0 {
		filter.Limit = 20
	}
	if filter.Type != "" {
		filter.Type = strings.ToUpper(strings.TrimSpace(filter.Type))
	}
	reports, total, err := s.repo.ListReportHistory(ctx, tenantID, filter)
	if err != nil {
		return nil, 0, err
	}
	// Omit heavy snapshot payload on list endpoint; GetReportByID/DownloadReport delivers it.
	sanitized := make([]*fiscal.ReportHistory, 0, len(reports))
	for _, r := range reports {
		if r == nil {
			continue
		}
		clone := *r
		clone.FileContent = ""
		sanitized = append(sanitized, &clone)
	}
	return sanitized, total, nil
}

// ArchiveReport remove um registro do histórico (soft delete). O arquivo
// deixa de aparecer na listagem; a linha fica para auditoria.
func (s *FiscalService) ArchiveReport(ctx context.Context, tenantID, id string) error {
	return s.repo.ArchiveReport(ctx, tenantID, id)
}

func (s *FiscalService) GetReportByID(ctx context.Context, tenantID, id string) (*fiscal.ReportHistory, error) {
	return s.repo.GetReportByID(ctx, tenantID, id)
}

// listProcessedTransfers devolve todos os repasses efetivamente pagos
// (PROCESSED) do tenant, paginando internamente.
func (s *FiscalService) listProcessedTransfers(ctx context.Context, tenantID string) ([]*transfer.OwnerTransfer, error) {
	const pageSize = 200
	var all []*transfer.OwnerTransfer
	var offset int64
	for {
		page, total, err := s.transfers.List(ctx, tenantID, "", "", string(transfer.StatusProcessed), "", pageSize, offset)
		if err != nil {
			return nil, err
		}
		all = append(all, page...)
		offset += int64(len(page))
		if len(page) < pageSize || offset >= total {
			break
		}
	}
	return all, nil
}

// listTransfersForMonth devolve todos os repasses de um mês de
// referência, paginando internamente — a lista de um tenant pode passar
// do tamanho de uma página.
func (s *FiscalService) listTransfersForMonth(ctx context.Context, tenantID, referenceMonth string) ([]*transfer.OwnerTransfer, error) {
	const pageSize = 200
	var all []*transfer.OwnerTransfer
	var offset int64
	for {
		page, total, err := s.transfers.List(ctx, tenantID, "", "", "", referenceMonth, pageSize, offset)
		if err != nil {
			return nil, err
		}
		all = append(all, page...)
		offset += int64(len(page))
		// Página curta = última página; offset alcançou o total = fim.
		if len(page) < pageSize || offset >= total {
			break
		}
	}
	return all, nil
}
