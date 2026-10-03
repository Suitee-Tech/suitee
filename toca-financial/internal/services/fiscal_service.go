package services

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-financial/internal/dimob"
	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	"github.com/oginoino/toca/toca-financial/internal/providers"
)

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
	ListReportHistory(ctx context.Context, tenantID string, limit, offset int64) ([]*fiscal.ReportHistory, int64, error)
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
	// crmClient resolve o nome do proprietário (lead) ao gerar informes
	// (#419). Opcional — sem ele, o informe fica só com o owner_id.
	crmClient *clients.CrmClient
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
// para resolver o nome do proprietário (#419). Encadeável.
func (s *FiscalService) WithCrmClient(c *clients.CrmClient) *FiscalService {
	s.crmClient = c
	return s
}

// ErrDimobNotReady — a DIMOB do ano não pode ser baixada ainda: não foi
// gerada, foi gerada sem o CNPJ da declarante, ou os dados agregados não
// formam uma declaração válida. O handler trata como 400 — o usuário
// corrige (re)gerando a declaração.
var ErrDimobNotReady = errors.New("dimob: declaração não está pronta para download")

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

// ── DIMOB ──

// dimobAggregates reúne as contagens e os valores de locação e venda do ano.
//
// As duas consultas são a única fonte dos totais da declaração. Uma falha aqui
// não pode ser tratada como "não houve operações": os contadores voltam zerados,
// e publicar esse zero como READY produz uma DIMOB plausível e vazia. Por isso
// o erro é propagado e interrompe a geração.
func (s *FiscalService) dimobAggregates(ctx context.Context, tenantID string, year int) (rentals, sales int, amount float64, err error) {
	rentalCount, rentalAmount, err := s.repo.CountChargesByYear(ctx, tenantID, year, "RENT")
	if err != nil {
		return 0, 0, 0, fmt.Errorf("contar cobranças de locação de %d: %w", year, err)
	}
	saleCount, saleAmount, err := s.repo.CountChargesByYear(ctx, tenantID, year, "SALE")
	if err != nil {
		return 0, 0, 0, fmt.Errorf("contar cobranças de venda de %d: %w", year, err)
	}
	return rentalCount, saleCount, rentalAmount + saleAmount, nil
}

func (s *FiscalService) GetDimobStatus(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error) {
	report, err := s.repo.GetDimobByYear(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}
	if report == nil {
		// Return a pending report with aggregated data
		report = fiscal.NewDimobReport(tenantID, year)

		rentals, sales, amount, err := s.dimobAggregates(ctx, tenantID, year)
		if err != nil {
			return nil, err
		}

		report.TotalRentals = rentals
		report.TotalSales = sales
		report.TotalAmount = amount
	}
	return report, nil
}

func (s *FiscalService) GenerateDimob(ctx context.Context, tenantID string, year int, companyCNPJ, companyName string) (*fiscal.DimobReport, error) {
	// Check if report already exists
	existing, err := s.repo.GetDimobByYear(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}

	// Falha de agregação interrompe antes de qualquer escrita: nenhum status
	// READY é persistido com totais que não vieram de consulta bem-sucedida.
	rentals, sales, amount, err := s.dimobAggregates(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}

	// Dados da declarante (a imobiliária) para o registro R01 do TXT.
	cnpj := strings.TrimSpace(companyCNPJ)
	name := strings.TrimSpace(companyName)

	if existing != nil {
		existing.TotalRentals = rentals
		existing.TotalSales = sales
		existing.TotalAmount = amount
		// Só sobrescreve a declarante quando o caller informa um valor —
		// regerar a DIMOB sem reenviar o CNPJ preserva o que já está salvo.
		if cnpj != "" {
			existing.DeclaranteCNPJ = cnpj
		}
		if name != "" {
			existing.DeclaranteNome = name
		}
		now := time.Now()
		existing.GeneratedAt = &now
		existing.Status = fiscal.DimobStatusReady
		if err := s.repo.UpdateDimob(ctx, existing); err != nil {
			return nil, err
		}

		// Save to report history — o arquivo é o download por streaming do
		// endpoint de arquivo (path relativo ao gateway).
		history := fiscal.NewReportHistory(tenantID, "DIMOB", fmt.Sprintf("DIMOB %d", year),
			fmt.Sprintf("/api/v1/fiscal/dimob/%d/file", year))
		_ = s.repo.SaveReport(ctx, history)

		return existing, nil
	}

	report := fiscal.NewDimobReport(tenantID, year)
	report.TotalRentals = rentals
	report.TotalSales = sales
	report.TotalAmount = amount
	report.DeclaranteCNPJ = cnpj
	report.DeclaranteNome = name
	now := time.Now()
	report.GeneratedAt = &now
	report.Status = fiscal.DimobStatusReady

	// CreateDimob (INSERT) e não SaveDimob: SaveDimob faz UPDATE e um
	// relatório novo ainda não tem linha — o UPDATE não afetaria nada,
	// e o BuildDimobFile nunca encontraria a DIMOB depois.
	if err := s.repo.CreateDimob(ctx, report); err != nil {
		return nil, err
	}

	// Save to report history — o arquivo é o download por streaming do
	// endpoint de arquivo (path relativo ao gateway).
	history := fiscal.NewReportHistory(tenantID, "DIMOB", fmt.Sprintf("DIMOB %d", year),
		fmt.Sprintf("/api/v1/fiscal/dimob/%d/file", year))
	_ = s.repo.SaveReport(ctx, history)

	return report, nil
}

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
func (s *FiscalService) IssueNfse(ctx context.Context, tenantID, referenceMonth, recipientID string, amount float64, serviceDescription string) (*fiscal.Nfse, error) {
	nfse := fiscal.NewNfse(tenantID, referenceMonth, recipientID, amount, serviceDescription)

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
			TenantID:           tenantID,
			ReferenceMonth:     referenceMonth,
			RecipientName:      recipientID,
			AmountCents:        int64(math.Round(amount * 100)),
			ServiceDescription: serviceDescription,
			IdempotencyKey:     nfse.ID,
		})
		if err != nil {
			nfse.Status = fiscal.NfseStatusError
			nfse.UpdatedAt = time.Now()
			if saveErr := s.repo.SaveNfse(ctx, nfse); saveErr != nil {
				return nil, fmt.Errorf("nfse provider failed (%v) and error state could not be saved: %w", err, saveErr)
			}
			history := fiscal.NewReportHistory(tenantID, "NFSE", fmt.Sprintf("NFS-e %s/%s — falha de emissão no provedor", referenceMonth, recipientID), err.Error())
			_ = s.repo.SaveReport(ctx, history)
			return nfse, fmt.Errorf("nfse provider rejected/unavailable for %s/%s: %w", referenceMonth, recipientID, err)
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
	history := fiscal.NewReportHistory(tenantID, "NFSE", fmt.Sprintf("NFS-e #%s - %s", nfse.Number, referenceMonth), nfse.PDFURL)
	_ = s.repo.SaveReport(ctx, history)

	return nfse, nil
}

// ── Informes ──

func (s *FiscalService) ListInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	return s.repo.ListInformes(ctx, tenantID, year)
}

// GetInformeByID busca um informe de rendimentos por ID dentro do tenant.
func (s *FiscalService) GetInformeByID(ctx context.Context, tenantID, id string) (*fiscal.Informe, error) {
	return s.repo.GetInformeByID(ctx, tenantID, id)
}

// GenerateInformes monta os Informes de Rendimentos do ano — um por
// proprietário (#419). Para cada owner, agrega os repasses (OwnerTransfer)
// dos 12 meses: aluguel bruto, taxa de administração e valor líquido
// repassado. Repasses cancelados são ignorados.
//
// Regerar é idempotente: se o owner já tem informe no ano, o registro é
// atualizado no lugar; senão, um novo é criado. Exige WithTransferLister.
func (s *FiscalService) GenerateInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	if s.transfers == nil {
		return nil, fmt.Errorf("fonte de repasses indisponível para gerar informes")
	}

	// Agrega os repasses do ano por proprietário.
	type ownerAgg struct {
		gross          float64
		adminFee       float64
		intermediation float64
		net            float64
	}
	byOwner := map[string]*ownerAgg{}
	for month := 1; month <= 12; month++ {
		referenceMonth := fmt.Sprintf("%d-%02d", year, month)
		monthTransfers, err := s.listTransfersForMonth(ctx, tenantID, referenceMonth)
		if err != nil {
			return nil, err
		}
		for _, tr := range monthTransfers {
			if tr.Status == transfer.StatusCancelled || tr.OwnerID == "" {
				continue
			}
			agg := byOwner[tr.OwnerID]
			if agg == nil {
				agg = &ownerAgg{}
				byOwner[tr.OwnerID] = agg
			}
			agg.gross += tr.GrossRent
			agg.adminFee += tr.AdminFeeAmount
			agg.net += tr.NetAmount
			// T-05: a intermediação imobiliária retida no repasse (comissão
			// já descontada da base do proprietário) entra como linha própria
			// do informe anual — a mesma leitura do demonstrativo mensal.
			if tr.EconomicBreakdown != nil {
				agg.intermediation += float64(tr.EconomicBreakdown.IntermediationRevenueCents) / 100
			}
		}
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
			inf.TotalGross = agg.gross
			inf.TotalAdminFee = agg.adminFee
			inf.TotalIntermediation = agg.intermediation
			inf.TotalNet = agg.net
			inf.Status = fiscal.InformeStatusReady
			inf.GeneratedAt = &now
			if err := s.repo.UpdateInforme(ctx, inf); err != nil {
				return nil, err
			}
			out = append(out, inf)
			continue
		}

		inf := fiscal.NewInforme(tenantID, year, ownerID, ownerName, agg.gross, agg.adminFee, agg.intermediation, agg.net)
		inf.Status = fiscal.InformeStatusReady
		inf.GeneratedAt = &now
		if err := s.repo.CreateInforme(ctx, inf); err != nil {
			return nil, err
		}
		out = append(out, inf)
	}

	// Registra a geração no histórico de relatórios fiscais.
	history := fiscal.NewReportHistory(tenantID, "INFORME", fmt.Sprintf("Informes de Rendimentos %d", year), "")
	_ = s.repo.SaveReport(ctx, history)

	return out, nil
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

func (s *FiscalService) ListReports(ctx context.Context, tenantID string, limit, offset int64) ([]*fiscal.ReportHistory, int64, error) {
	if limit <= 0 {
		limit = 20
	}
	return s.repo.ListReportHistory(ctx, tenantID, limit, offset)
}

func (s *FiscalService) GetReportByID(ctx context.Context, tenantID, id string) (*fiscal.ReportHistory, error) {
	return s.repo.GetReportByID(ctx, tenantID, id)
}

// ── DIMOB — geração do arquivo TXT (layout RFB, #418) ──

// BuildDimobFile monta o conteúdo TXT da DIMOB no layout pipe-delimited
// da Receita Federal e devolve um nome de arquivo sugerido + o conteúdo
// pronto para download.
//
// As operações de locação (registros R02) são reconstruídas a partir dos
// repasses (OwnerTransfer) do ano-base: cada contrato vira um R02, com o
// aluguel bruto distribuído nos 12 meses e a taxa de administração somada
// como comissão. Repasses cancelados são ignorados. Operações de venda
// (R02 VENDA) não são cobertas nesta rodada — viriam de outra fonte.
//
// Exige que a DIMOB do ano já tenha sido gerada (GenerateDimob): é de lá
// que vêm o CNPJ e a razão social da declarante (registro R01).
func (s *FiscalService) BuildDimobFile(ctx context.Context, tenantID string, year int) (string, string, error) {
	if s.transfers == nil {
		// Erro de configuração (router não injetou o transferLister), não
		// erro do usuário — não embrulha em ErrDimobNotReady.
		return "", "", fmt.Errorf("dimob: fonte de repasses indisponível para montar o arquivo")
	}

	report, err := s.repo.GetDimobByYear(ctx, tenantID, year)
	if err != nil {
		return "", "", err
	}
	if report == nil {
		return "", "", fmt.Errorf("%w: DIMOB %d ainda não foi gerada", ErrDimobNotReady, year)
	}
	if strings.TrimSpace(report.DeclaranteCNPJ) == "" {
		return "", "", fmt.Errorf("%w: DIMOB %d foi gerada sem o CNPJ da declarante — gere a declaração novamente informando CNPJ e razão social", ErrDimobNotReady, year)
	}

	// Agrega os repasses do ano-base por contrato. Cada contrato é uma
	// relação de locação → um registro R02, com 12 valores mensais de
	// aluguel bruto e a soma das taxas de administração como comissão.
	type rentalAgg struct {
		monthly    [12]float64
		commission float64
	}
	byContract := map[string]*rentalAgg{}

	for month := 1; month <= 12; month++ {
		referenceMonth := fmt.Sprintf("%d-%02d", year, month)
		monthTransfers, err := s.listTransfersForMonth(ctx, tenantID, referenceMonth)
		if err != nil {
			return "", "", err
		}
		for _, tr := range monthTransfers {
			// Repasse cancelado não representa aluguel efetivamente
			// recebido — fora da declaração.
			if tr.Status == transfer.StatusCancelled {
				continue
			}
			agg := byContract[tr.ContractID]
			if agg == nil {
				agg = &rentalAgg{}
				byContract[tr.ContractID] = agg
			}
			agg.monthly[month-1] += tr.GrossRent
			agg.commission += tr.AdminFeeAmount
		}
	}

	// Ordena os contratos para um TXT determinístico: a mesma entrada
	// produz sempre o mesmo arquivo, o que facilita conferência e testes.
	contractIDs := make([]string, 0, len(byContract))
	for id := range byContract {
		contractIDs = append(contractIDs, id)
	}
	sort.Strings(contractIDs)

	operations := make([]dimob.Operation, 0, len(contractIDs))
	for _, id := range contractIDs {
		agg := byContract[id]
		operations = append(operations, dimob.Operation{
			Type: dimob.OperationRental,
			// Nome/documento da contraparte (locatário) e endereço do
			// imóvel não estão no domínio de repasses — o enriquecimento
			// via toca-crm/toca-deal fica para uma rodada futura.
			MonthlyAmounts:   agg.monthly,
			CommissionAmount: agg.commission,
		})
	}

	declaration := dimob.Declaration{
		Declarante: dimob.Declarante{
			CNPJ:    report.DeclaranteCNPJ,
			Nome:    report.DeclaranteNome,
			AnoBase: year,
		},
		Operations: operations,
	}

	content, err := dimob.Render(declaration)
	if err != nil {
		// Declaração inconsistente (ex.: CNPJ torto) — erro do usuário.
		if errors.Is(err, dimob.ErrInvalidDeclaration) {
			return "", "", fmt.Errorf("%w: %v", ErrDimobNotReady, err)
		}
		return "", "", err
	}

	return fmt.Sprintf("dimob-%d.txt", year), content, nil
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
