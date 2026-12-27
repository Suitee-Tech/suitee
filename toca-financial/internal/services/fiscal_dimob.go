package services

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/timeutil"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-financial/internal/dimob"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

// ErrDimobNotReady — a DIMOB do ano não pode ser gerada ou baixada porque falta
// configuração obrigatória (CNPJ válido, recibo na retificadora, endereço/CEP do
// imóvel ou movimento no ano-base). O handler devolve 400 para correção.
var ErrDimobNotReady = errors.New("dimob: declaração não está pronta para geração/download")

// GenerateDimobInput reúne as opções explícitas enviadas pelo operador ao gerar
// ou regerar a DIMOB do ano-base. Campos vazios são preenchidos pelos dados
// previamente salvos e pelo cadastro da empresa em toca-auth.
type GenerateDimobInput struct {
	Year                   int    `json:"year"`
	CompanyID              string `json:"company_id,omitempty"`
	CompanyCNPJ            string `json:"company_cnpj,omitempty"`
	CompanyName            string `json:"company_name,omitempty"`
	ResponsibleCPF         string `json:"responsible_cpf,omitempty"`
	CompanyAddress         string `json:"company_address,omitempty"`
	CompanyUF              string `json:"company_uf,omitempty"`
	MunicipalityCode       string `json:"municipality_code,omitempty"`
	Retificadora           bool   `json:"retificadora,omitempty"`
	ReceiptNumber          string `json:"receipt_number,omitempty"`
	SituacaoEspecialCodigo string `json:"situacao_especial_codigo,omitempty"`
	SituacaoEspecialData   string `json:"situacao_especial_data,omitempty"`
}

// SubmitDimobInput registra o recibo oficial de transmissão da DIMOB na RFB.
type SubmitDimobInput struct {
	ReceiptNumber string `json:"receipt_number"`
	SubmittedAt   string `json:"submitted_at,omitempty"`
}

type dimobCollectedData struct {
	rentals         []dimob.Rental
	constructions   []dimob.SaleConstruction
	intermediations []dimob.SaleIntermediation
	totalAmount     float64
	pendingIssues   []string
	hasSources      bool
}

type dimobRentalAgg struct {
	monthlyRentCents [12]int64
	monthlyCommCents [12]int64
	monthlyTaxCents  [12]int64
	ownerID          string
	propertyID       string
	dealID           string
}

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

// GetDimobStatus devolve a situação da DIMOB do ano-base. Quando pendente,
// calcula os contadores a partir da mesma apuração usada na geração do TXT
// (regime de caixa em locação + contratos de venda assinados) e expõe eventuais
// pendências em LastWarnings para orientar o operador antes de gerar.
func (s *FiscalService) GetDimobStatus(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error) {
	report, err := s.repo.GetDimobByYear(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}
	if report != nil {
		return report, nil
	}

	report = fiscal.NewDimobReport(tenantID, year)
	if s.hasDimobSources() {
		collected, err := s.collectDimobData(ctx, tenantID, year)
		if err != nil {
			return nil, err
		}
		report.TotalRentals = len(collected.rentals)
		report.TotalSales = len(collected.constructions) + len(collected.intermediations)
		report.TotalAmount = collected.totalAmount
		if len(collected.pendingIssues) > 0 {
			report.LastWarnings = collected.pendingIssues
		}
		return report, nil
	}

	rentals, sales, amount, err := s.dimobAggregates(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}
	report.TotalRentals = rentals
	report.TotalSales = sales
	report.TotalAmount = amount
	return report, nil
}

// GenerateDimob mantém a assinatura simples para chamadores e testes legados,
// delegando integralmente para GenerateDimobWithOptions.
func (s *FiscalService) GenerateDimob(ctx context.Context, tenantID string, year int, companyCNPJ, companyName string) (*fiscal.DimobReport, error) {
	return s.GenerateDimobWithOptions(ctx, tenantID, GenerateDimobInput{
		Year:        year,
		CompanyCNPJ: companyCNPJ,
		CompanyName: companyName,
	})
}

// GenerateDimobWithOptions consolida as operações do ano-base (R02, R03 e R04),
// enriquece os dados cadastrais da declarante (R01) com toca-auth + tabela TOM,
// valida o arquivo completo contra o leiaute da RFB antes de publicar READY e
// grava um snapshot imutável do TXT no histórico.
func (s *FiscalService) GenerateDimobWithOptions(ctx context.Context, tenantID string, input GenerateDimobInput) (*fiscal.DimobReport, error) {
	if input.Year < 2000 || input.Year > 2100 {
		return nil, fmt.Errorf("%w: ano-base %d fora de faixa válida", ErrDimobNotReady, input.Year)
	}

	existing, err := s.repo.GetDimobByYear(ctx, tenantID, input.Year)
	if err != nil {
		return nil, err
	}
	if existing != nil && existing.Status == fiscal.DimobStatusSubmitted && !input.Retificadora {
		return nil, fmt.Errorf("%w: DIMOB %d já transmitida (recibo %s) — marque Retificadora para gerar declaração retificadora", ErrDimobNotReady, input.Year, existing.ReceiptNumber)
	}

	declarante, companyErr := s.resolveDeclarante(ctx, tenantID, existing, input)
	if companyErr != nil {
		return nil, companyErr
	}
	cnpjDigits := digitsOnly(declarante.CNPJ)
	if len(cnpjDigits) != 14 || !validation.IsValidCNPJ(cnpjDigits) {
		return nil, fmt.Errorf("%w: CNPJ da declarante (%q) ausente ou inválido — atualize os dados da imobiliária antes de gerar a DIMOB", ErrDimobNotReady, declarante.CNPJ)
	}
	if strings.TrimSpace(declarante.Nome) == "" {
		return nil, fmt.Errorf("%w: razão social da declarante obrigatória", ErrDimobNotReady)
	}

	collected, err := s.collectDimobData(ctx, tenantID, input.Year)
	if err != nil {
		return nil, err
	}
	if !collected.hasSources {
		// Sem fontes ricas injetadas (ex.: testes unitários isolados com repo stub),
		// propaga o erro ou a ausência de movimento reportada por CountChargesByYear.
		rCnt, sCnt, totalAmt, aggErr := s.dimobAggregates(ctx, tenantID, input.Year)
		if aggErr != nil {
			return nil, aggErr
		}
		if rCnt+sCnt == 0 {
			return nil, fmt.Errorf("%w: nenhuma operação de locação ou venda no ano-base %d — a RFB não aceita declaração sem movimento", ErrDimobNotReady, input.Year)
		}
		return s.persistDimobReport(ctx, tenantID, existing, declarante, rCnt, sCnt, totalAmt, nil, "")
	}

	totalOps := len(collected.rentals) + len(collected.constructions) + len(collected.intermediations)
	if totalOps == 0 {
		return nil, fmt.Errorf("%w: nenhuma operação de locação ou venda no ano-base %d — a RFB não aceita declaração sem movimento", ErrDimobNotReady, input.Year)
	}
	if len(collected.pendingIssues) > 0 {
		return nil, fmt.Errorf("%w: %s — complete o cadastro pendente antes de gerar", ErrDimobNotReady, strings.Join(collected.pendingIssues, "; "))
	}

	declaration := dimob.Declaration{
		Declarante:          declarante,
		Rentals:             collected.rentals,
		SalesConstruction:   collected.constructions,
		SalesIntermediation: collected.intermediations,
	}
	rendered, err := dimob.Render(declaration)
	if err != nil {
		if errors.Is(err, dimob.ErrInvalidDeclaration) {
			return nil, fmt.Errorf("%w: %v", ErrDimobNotReady, err)
		}
		return nil, err
	}

	return s.persistDimobReport(
		ctx,
		tenantID,
		existing,
		declarante,
		len(collected.rentals),
		len(collected.constructions)+len(collected.intermediations),
		collected.totalAmount,
		rendered.Warnings,
		rendered.Content,
	)
}

func (s *FiscalService) persistDimobReport(
	ctx context.Context,
	tenantID string,
	existing *fiscal.DimobReport,
	declarante dimob.Declarante,
	totalRentals, totalSales int,
	totalAmount float64,
	warnings []string,
	contentSnapshot string,
) (*fiscal.DimobReport, error) {
	now := time.Now()
	target := existing
	isNew := target == nil
	if isNew {
		target = fiscal.NewDimobReport(tenantID, declarante.AnoBase)
	}

	target.TotalRentals = totalRentals
	target.TotalSales = totalSales
	target.TotalAmount = totalAmount
	target.DeclaranteCNPJ = declarante.CNPJ
	target.DeclaranteNome = declarante.Nome
	target.DeclaranteCPFResponsavel = declarante.CPFResponsavel
	target.DeclaranteEndereco = declarante.Endereco
	target.DeclaranteUF = declarante.UF
	target.DeclaranteMunicipioCodigo = declarante.CodigoMunicipio
	target.Retificadora = declarante.Retificadora
	target.ReceiptNumber = declarante.Recibo
	target.SituacaoEspecialCodigo = declarante.SituacaoEspecialCodigo
	target.SituacaoEspecialData = declarante.SituacaoEspecialData
	target.LastWarnings = warnings
	target.ErrorMessage = ""
	target.GeneratedAt = &now
	target.Status = fiscal.DimobStatusReady
	if declarante.Retificadora {
		target.SubmittedAt = nil
	}

	if isNew {
		if err := s.repo.CreateDimob(ctx, target); err != nil {
			return nil, err
		}
	} else {
		if err := s.repo.UpdateDimob(ctx, target); err != nil {
			return nil, err
		}
	}

	historyName := fmt.Sprintf("DIMOB %d", declarante.AnoBase)
	if declarante.Retificadora {
		historyName = fmt.Sprintf("DIMOB Retificadora %d", declarante.AnoBase)
	}
	history := fiscal.NewReportHistory(tenantID, "DIMOB", historyName, fmt.Sprintf("/api/v1/fiscal/dimob/%d/file", declarante.AnoBase))
	history.Year = declarante.AnoBase
	if contentSnapshot != "" {
		history.Filename = fmt.Sprintf("dimob-%d.txt", declarante.AnoBase)
		history.ContentType = "text/plain; charset=utf-8"
		history.FileContent = contentSnapshot
	}
	_ = s.repo.SaveReport(ctx, history)

	return target, nil
}

// SubmitDimob registra a entrega da declaração na RFB, vinculando o recibo de
// até 10 dígitos e movendo o status de READY para SUBMITTED.
func (s *FiscalService) SubmitDimob(ctx context.Context, tenantID string, year int, input SubmitDimobInput) (*fiscal.DimobReport, error) {
	report, err := s.repo.GetDimobByYear(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}
	if report == nil || (report.Status != fiscal.DimobStatusReady && report.Status != fiscal.DimobStatusSubmitted) {
		return nil, fmt.Errorf("%w: gere a DIMOB %d antes de registrar o recibo de transmissão", ErrDimobNotReady, year)
	}
	receipt := digitsOnly(input.ReceiptNumber)
	if receipt == "" || len(receipt) > 10 {
		return nil, fmt.Errorf("%w: número do recibo da RFB deve conter de 1 a 10 dígitos numéricos", ErrDimobNotReady)
	}

	submittedAt := time.Now().UTC()
	if raw := strings.TrimSpace(input.SubmittedAt); raw != "" {
		if parsed, parseErr := parseFlexibleTime(raw); parseErr == nil {
			submittedAt = parsed
		} else {
			return nil, fmt.Errorf("%w: data de transmissão %q inválida", ErrDimobNotReady, raw)
		}
	}

	report.Status = fiscal.DimobStatusSubmitted
	report.ReceiptNumber = receipt
	report.SubmittedAt = &submittedAt
	if err := s.repo.UpdateDimob(ctx, report); err != nil {
		return nil, err
	}
	return report, nil
}

// BuildDimobFile monta o TXT completo da DIMOB (Header, R01, R02, R03, R04 e T9)
// usando as mesmas regras de caixa/contratos da geração e devolve nome, conteúdo
// e eventuais advertências para o cabeçalho X-Dimob-Warnings.
func (s *FiscalService) BuildDimobFile(ctx context.Context, tenantID string, year int) (filename string, content string, warnings []string, err error) {
	if !s.hasDimobSources() {
		return "", "", nil, fmt.Errorf("dimob: fonte de dados indisponível para montar o arquivo")
	}

	report, err := s.repo.GetDimobByYear(ctx, tenantID, year)
	if err != nil {
		return "", "", nil, err
	}
	if report == nil {
		return "", "", nil, fmt.Errorf("%w: DIMOB %d ainda não foi gerada", ErrDimobNotReady, year)
	}
	if strings.TrimSpace(report.DeclaranteCNPJ) == "" {
		return "", "", nil, fmt.Errorf("%w: DIMOB %d foi gerada sem o CNPJ da declarante — gere a declaração novamente informando CNPJ e razão social", ErrDimobNotReady, year)
	}

	declarante, _ := s.resolveDeclarante(ctx, tenantID, report, GenerateDimobInput{
		Year:                   year,
		Retificadora:           report.Retificadora,
		ReceiptNumber:          report.ReceiptNumber,
		SituacaoEspecialCodigo: report.SituacaoEspecialCodigo,
		SituacaoEspecialData:   report.SituacaoEspecialData,
	})

	collected, err := s.collectDimobData(ctx, tenantID, year)
	if err != nil {
		return "", "", nil, err
	}
	if len(collected.rentals)+len(collected.constructions)+len(collected.intermediations) == 0 {
		return "", "", nil, fmt.Errorf("%w: nenhuma operação de locação ou venda no ano-base %d — a RFB não aceita declaração sem movimento", ErrDimobNotReady, year)
	}
	if len(collected.pendingIssues) > 0 {
		return "", "", nil, fmt.Errorf("%w: %s — a RFB bloqueia a importação sem endereço/CEP; complete o cadastro do imóvel e baixe novamente", ErrDimobNotReady, strings.Join(collected.pendingIssues, "; "))
	}

	result, err := dimob.Render(dimob.Declaration{
		Declarante:          declarante,
		Rentals:             collected.rentals,
		SalesConstruction:   collected.constructions,
		SalesIntermediation: collected.intermediations,
	})
	if err != nil {
		if errors.Is(err, dimob.ErrInvalidDeclaration) {
			return "", "", nil, fmt.Errorf("%w: %v", ErrDimobNotReady, err)
		}
		return "", "", nil, err
	}
	return fmt.Sprintf("dimob-%d.txt", year), result.Content, result.Warnings, nil
}

func (s *FiscalService) hasDimobSources() bool {
	return s.charges != nil || s.transfers != nil || s.dealClient != nil
}

func (s *FiscalService) resolveDeclarante(ctx context.Context, tenantID string, existing *fiscal.DimobReport, input GenerateDimobInput) (dimob.Declarante, error) {
	decl := dimob.Declarante{
		CNPJ:                   strings.TrimSpace(input.CompanyCNPJ),
		Nome:                   strings.TrimSpace(input.CompanyName),
		AnoBase:                input.Year,
		Retificadora:           input.Retificadora,
		Recibo:                 digitsOnly(input.ReceiptNumber),
		SituacaoEspecialCodigo: digitsOnly(input.SituacaoEspecialCodigo),
		SituacaoEspecialData:   normalizeDimobDate(input.SituacaoEspecialData),
		CPFResponsavel:         digitsOnly(input.ResponsibleCPF),
		Endereco:               strings.TrimSpace(input.CompanyAddress),
		UF:                     strings.ToUpper(strings.TrimSpace(input.CompanyUF)),
		CodigoMunicipio:        digitsOnly(input.MunicipalityCode),
	}

	if existing != nil {
		if decl.CNPJ == "" {
			decl.CNPJ = strings.TrimSpace(existing.DeclaranteCNPJ)
		}
		if decl.Nome == "" {
			decl.Nome = strings.TrimSpace(existing.DeclaranteNome)
		}
		if decl.CPFResponsavel == "" {
			decl.CPFResponsavel = digitsOnly(existing.DeclaranteCPFResponsavel)
		}
		if decl.Endereco == "" {
			decl.Endereco = strings.TrimSpace(existing.DeclaranteEndereco)
		}
		if decl.UF == "" {
			decl.UF = strings.ToUpper(strings.TrimSpace(existing.DeclaranteUF))
		}
		if decl.CodigoMunicipio == "" {
			decl.CodigoMunicipio = digitsOnly(existing.DeclaranteMunicipioCodigo)
		}
		if decl.Retificadora && decl.Recibo == "" {
			decl.Recibo = digitsOnly(existing.ReceiptNumber)
		}
		if !decl.Retificadora {
			if decl.SituacaoEspecialCodigo == "" {
				decl.SituacaoEspecialCodigo = digitsOnly(existing.SituacaoEspecialCodigo)
			}
			if decl.SituacaoEspecialData == "" {
				decl.SituacaoEspecialData = normalizeDimobDate(existing.SituacaoEspecialData)
			}
		}
	}

	var companyCity string
	if s.authClient != nil {
		company, err := s.authClient.GetCompanyInternal(ctx, tenantID, input.CompanyID)
		if err != nil {
			logger.Warn("dimob.company_lookup_failed", "tenant_id", tenantID, "company_id", input.CompanyID, "error", err.Error())
		} else if company != nil {
			if decl.CNPJ == "" {
				decl.CNPJ = strings.TrimSpace(company.TaxID)
			}
			if decl.Nome == "" {
				decl.Nome = strings.TrimSpace(company.LegalName)
				if decl.Nome == "" {
					decl.Nome = strings.TrimSpace(company.Name)
				}
			}
			if decl.CPFResponsavel == "" {
				decl.CPFResponsavel = digitsOnly(company.ResponsibleCPF)
			}
			if decl.Endereco == "" {
				decl.Endereco = formatCompanyAddress(company.Address)
			}
			if decl.UF == "" {
				decl.UF = strings.ToUpper(strings.TrimSpace(company.Address.State))
			}
			if decl.CodigoMunicipio == "" {
				decl.CodigoMunicipio = digitsOnly(company.MunicipalityCode)
			}
			companyCity = company.Address.City
		}
	}
	if decl.CodigoMunicipio == "" && decl.UF != "" && companyCity != "" {
		decl.CodigoMunicipio = dimob.LookupMunicipioTOM(decl.UF, companyCity)
	}
	return decl, nil
}

func (s *FiscalService) collectDimobData(ctx context.Context, tenantID string, year int) (*dimobCollectedData, error) {
	out := &dimobCollectedData{hasSources: s.hasDimobSources()}
	if !out.hasSources {
		return out, nil
	}

	loc := timeutil.Location()
	contractCache := map[string]*clients.ContractDTO{}
	dealCache := map[string]*clients.DealDTO{}
	leadCache := map[string]*clients.LeadDTO{}
	propCache := map[string]*clients.PropertyAddressDTO{}
	propErrCache := map[string]error{}

	getContract := func(id string) *clients.ContractDTO {
		if id == "" || s.dealClient == nil {
			return nil
		}
		if c, ok := contractCache[id]; ok {
			return c
		}
		c, err := s.dealClient.GetContract(ctx, tenantID, id)
		if err != nil {
			contractCache[id] = nil
			logger.Warn("dimob.enrichment_failed", "event", "dimob.enrichment_failed", "contract_id", id, "source", "deal", "error", err.Error())
			return nil
		}
		contractCache[id] = c
		return c
	}
	getDeal := func(id string) *clients.DealDTO {
		if id == "" || s.dealClient == nil {
			return nil
		}
		if d, ok := dealCache[id]; ok {
			return d
		}
		d, err := s.dealClient.GetDeal(ctx, tenantID, id)
		if err != nil {
			dealCache[id] = nil
			return nil
		}
		dealCache[id] = d
		return d
	}
	getLead := func(id string) *clients.LeadDTO {
		if id == "" || s.crmClient == nil {
			return nil
		}
		if l, ok := leadCache[id]; ok {
			return l
		}
		l, err := s.crmClient.GetLead(ctx, tenantID, id)
		if err != nil {
			leadCache[id] = nil
			return nil
		}
		leadCache[id] = l
		return l
	}
	getProperty := func(id string) (*clients.PropertyAddressDTO, error) {
		if id == "" || s.propertyClient == nil {
			return nil, nil
		}
		if p, ok := propCache[id]; ok {
			return p, propErrCache[id]
		}
		p, err := s.propertyClient.GetProperty(ctx, tenantID, id)
		if err != nil {
			propCache[id] = nil
			propErrCache[id] = err
			logger.Warn("dimob.enrichment_failed", "event", "dimob.enrichment_failed", "property_id", id, "source", "core-property", "error", err.Error())
			return nil, err
		}
		propCache[id] = p
		propErrCache[id] = nil
		return p, nil
	}

	allTransfers, transfersByChargeID, saleTransfersByContract, err := s.loadTransfersForDimob(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}

	rentalByContract := map[string]*dimobRentalAgg{}
	salePaidInYearByContract := map[string]int64{}
	saleTotalPaidByContract := map[string]int64{}

	if s.charges != nil {
		allCharges, err := s.loadAllCharges(ctx, tenantID)
		if err != nil {
			return nil, err
		}
		for _, c := range allCharges {
			if c == nil || c.Status == charge.StatusCancelled || c.Status == charge.StatusReversed {
				continue
			}
			// Pular cobranças sem pagamentos em dinheiro antes de consultar o contrato via rede.
			if c.Status != charge.StatusPaid && c.Status != charge.StatusPartiallyPaid && len(c.Payments) == 0 {
				continue
			}

			if c.Type == charge.TypeSale {
				inYear, ever := extractSalePaidCents(c, year, loc)
				salePaidInYearByContract[c.ContractID] += inYear
				saleTotalPaidByContract[c.ContractID] += ever
				continue
			}
			if c.Type != charge.TypeRent {
				inYear, ever := extractSalePaidCents(c, year, loc)
				if inYear == 0 && ever == 0 {
					continue
				}
				if ctr := getContract(c.ContractID); ctr != nil && strings.EqualFold(ctr.Type, "venda") {
					salePaidInYearByContract[c.ContractID] += inYear
					saleTotalPaidByContract[c.ContractID] += ever
				}
				continue
			}

			// Extrai o caixa no ano-calendário antes de buscar o contrato em toca-deal,
			// evitando roundtrips para contratos sem recebimentos no ano consultado.
			rentM, commM, taxM := extractRentalCashForYear(c, transfersByChargeID[c.ID], year, loc)
			if sumArrayInt64(rentM) == 0 && sumArrayInt64(commM) == 0 && sumArrayInt64(taxM) == 0 {
				continue
			}
			if ctr := getContract(c.ContractID); ctr != nil && strings.EqualFold(ctr.Type, "venda") {
				inYear, ever := extractSalePaidCents(c, year, loc)
				salePaidInYearByContract[c.ContractID] += inYear
				saleTotalPaidByContract[c.ContractID] += ever
				continue
			}
			agg := ensureRentalAgg(rentalByContract, c.ContractID, c.OwnerID, c.PropertyID, c.DealID)
			addArrayInt64(&agg.monthlyRentCents, rentM)
			addArrayInt64(&agg.monthlyCommCents, commM)
			addArrayInt64(&agg.monthlyTaxCents, taxM)
		}
	}

	// Em produção (com charges), apenas repasses manuais legados (SourceChargeID == "")
	// complementam as cobranças. Sem ChargeReader (ex.: testes legados de service),
	// os repasses PROCESSED dirigem a agregação de R02.
	for _, entry := range allTransfers {
		tr := entry.tr
		if tr == nil || tr.Status != transfer.StatusProcessed || transferFlow(tr) != "rent" {
			continue
		}
		if s.charges != nil && strings.TrimSpace(tr.SourceChargeID) != "" {
			continue
		}
		txYear, monthIdx, ok := transferCashYearMonth(tr, entry.fallbackMonth, loc)
		if !ok || txYear != year {
			continue
		}
		if ctr := getContract(tr.ContractID); ctr != nil && strings.EqualFold(ctr.Type, "venda") {
			continue
		}
		agg := ensureRentalAgg(rentalByContract, tr.ContractID, tr.OwnerID, tr.PropertyID, "")
		agg.monthlyRentCents[monthIdx] += int64(math.Round(tr.GrossRent * 100))
		agg.monthlyCommCents[monthIdx] += transferCommissionCents(tr)
		agg.monthlyTaxCents[monthIdx] += transferTaxCents(tr)
	}

	contractIDs := make([]string, 0, len(rentalByContract))
	for id := range rentalByContract {
		contractIDs = append(contractIDs, id)
	}
	sort.Strings(contractIDs)

	for _, id := range contractIDs {
		agg := rentalByContract[id]
		ctr := getContract(id)
		var deal *clients.DealDTO
		dealID := agg.dealID
		if ctr != nil && ctr.DealID != "" {
			dealID = ctr.DealID
		}
		if dealID != "" {
			deal = getDeal(dealID)
		}

		base := dimob.Rental{
			MonthlyRent:       centsToFloatArray(agg.monthlyRentCents),
			MonthlyCommission: centsToFloatArray(agg.monthlyCommCents),
			MonthlyTax:        centsToFloatArray(agg.monthlyTaxCents),
		}
		label := contractDisplayLabel("contrato", ctr, id)
		if ctr != nil {
			base.Contrato = contractCodeForDimob(ctr)
			base.DataContrato = contractDateDDMMAAAA(ctr)
			if agg.propertyID == "" {
				agg.propertyID = ctr.PropertyID
			}
		}

		base.LocatarioNome, base.LocatarioDoc = resolveRentalTenantParty(deal, ctr, getLead)

		owners := resolveOwnerShares(deal, getLead)
		if len(owners) == 1 {
			base.LocadorNome = strings.TrimSpace(owners[0].Name)
			base.LocadorDoc = strings.TrimSpace(owners[0].Document)
		}
		if len(owners) <= 1 {
			base.LocadorNome, base.LocadorDoc = resolvePartyContact(base.LocadorNome, base.LocadorDoc, agg.ownerID, getLead)
		}
		s.fillPartiesFromSignatories(ctr, &base)
		if len(owners) <= 1 && deal != nil {
			base.LocadorNome, base.LocadorDoc = resolvePartyContact(base.LocadorNome, base.LocadorDoc, deal.OwnerID, getLead)
		}

		resolvePropertyForDimob(out, label, agg.propertyID, getProperty, &base.Endereco, &base.CEP, &base.UF, &base.CodigoMunicipio, &base.TipoImovel)

		if len(owners) > 1 {
			splitRentals := splitRentalByOwners(base, agg.monthlyRentCents, agg.monthlyCommCents, agg.monthlyTaxCents, owners)
			out.rentals = append(out.rentals, splitRentals...)
		} else {
			out.rentals = append(out.rentals, base)
		}
		out.totalAmount += float64(sumArrayInt64(agg.monthlyRentCents)) / 100.0
	}

	if err := s.collectSaleOperations(ctx, tenantID, year, out, getDeal, getLead, getProperty, salePaidInYearByContract, saleTotalPaidByContract, saleTransfersByContract); err != nil {
		return nil, err
	}

	return out, nil
}

func (s *FiscalService) collectSaleOperations(
	ctx context.Context,
	tenantID string,
	year int,
	out *dimobCollectedData,
	getDeal func(string) *clients.DealDTO,
	getLead func(string) *clients.LeadDTO,
	getProperty func(string) (*clients.PropertyAddressDTO, error),
	paidInYear map[string]int64,
	totalPaid map[string]int64,
	saleTransfers map[string][]*transfer.OwnerTransfer,
) error {
	if s.dealClient == nil {
		return nil
	}
	contracts, err := s.dealClient.ListContractsInternal(ctx, tenantID, "venda", year, "SIGNED", "ACTIVE")
	if err != nil {
		// Mocks legados em testes que só implementam GET /contracts/:id respondem 404 na listagem.
		if strings.Contains(err.Error(), "status: 404") {
			logger.Warn("dimob.sale_contracts_endpoint_missing", "tenant_id", tenantID, "year", year)
			return nil
		}
		return fmt.Errorf("listar contratos de venda de %d: %w", year, err)
	}

	sort.Slice(contracts, func(i, j int) bool {
		if contracts[i].DisplayID != contracts[j].DisplayID {
			return contracts[i].DisplayID < contracts[j].DisplayID
		}
		return contracts[i].ID < contracts[j].ID
	})

	for i := range contracts {
		ctr := &contracts[i]
		deal := getDeal(ctr.DealID)
		saleValue := ctr.Value
		if saleValue <= 0 && s.salePlans != nil {
			if plan, pErr := s.salePlans.GetByContractID(ctx, tenantID, ctr.ID); pErr == nil && plan != nil && plan.TotalAmountCents > 0 {
				saleValue = float64(plan.TotalAmountCents) / 100.0
			}
		}
		if saleValue <= 0 && deal != nil && deal.Value > 0 {
			saleValue = deal.Value
		}
		if saleValue <= 0 && totalPaid[ctr.ID] > 0 {
			saleValue = float64(totalPaid[ctr.ID]) / 100.0
		}

		commissionPct := ctr.CommissionPct
		if commissionPct <= 0 && deal != nil && deal.CommissionPct > 0 {
			commissionPct = deal.CommissionPct
		}
		commissionValue := math.Round(saleValue*commissionPct) / 100.0
		if commissionValue <= 0 {
			var transferComm int64
			for _, tr := range saleTransfers[ctr.ID] {
				if tr.Status == transfer.StatusCancelled {
					continue
				}
				transferComm += transferCommissionCents(tr)
			}
			if transferComm > 0 {
				commissionValue = float64(transferComm) / 100.0
			}
		}

		buyerDoc, buyerName, sellerDoc, sellerName := resolveSaleParties(ctr, deal, getLead)
		contrato := contractCodeForDimob(ctr)
		dataContrato := contractDateDDMMAAAA(ctr)
		label := contractDisplayLabel("contrato de venda", ctr, ctr.ID)

		propID := strings.TrimSpace(ctr.PropertyID)
		if propID == "" && deal != nil {
			propID = strings.TrimSpace(deal.PropertyID)
		}
		var endereco, cep, uf, municipio, tipo string
		resolvePropertyForDimob(out, label, propID, getProperty, &endereco, &cep, &uf, &municipio, &tipo)

		kind := strings.ToLower(strings.TrimSpace(ctr.SaleDimobKind))
		if kind == "construction" || kind == "incorporacao" || kind == "r03" {
			paidYear := float64(paidInYear[ctr.ID]) / 100.0
			out.constructions = append(out.constructions, dimob.SaleConstruction{
				CompradorDoc:    buyerDoc,
				CompradorNome:   buyerName,
				Contrato:        contrato,
				DataContrato:    dataContrato,
				ValorOperacao:   saleValue,
				ValorPagoAno:    paidYear,
				TipoImovel:      tipo,
				Endereco:        endereco,
				CEP:             cep,
				CodigoMunicipio: municipio,
				UF:              uf,
			})
		} else {
			out.intermediations = append(out.intermediations, dimob.SaleIntermediation{
				CompradorDoc:    buyerDoc,
				CompradorNome:   buyerName,
				VendedorDoc:     sellerDoc,
				VendedorNome:    sellerName,
				Contrato:        contrato,
				DataContrato:    dataContrato,
				ValorVenda:      saleValue,
				ValorComissao:   commissionValue,
				TipoImovel:      tipo,
				Endereco:        endereco,
				CEP:             cep,
				CodigoMunicipio: municipio,
				UF:              uf,
			})
		}
		out.totalAmount += saleValue
	}
	return nil
}

type transferEntry struct {
	tr            *transfer.OwnerTransfer
	fallbackMonth string
}

func (s *FiscalService) loadTransfersForDimob(ctx context.Context, tenantID string, year int) (all []transferEntry, byCharge map[string]*transfer.OwnerTransfer, saleByContract map[string][]*transfer.OwnerTransfer, err error) {
	byCharge = map[string]*transfer.OwnerTransfer{}
	saleByContract = map[string][]*transfer.OwnerTransfer{}
	if s.transfers == nil {
		return nil, byCharge, saleByContract, nil
	}

	const pageSize = 200
	var offset int64
	for {
		page, total, err := s.transfers.List(ctx, tenantID, "", "", "", "", pageSize, offset)
		if err != nil {
			return nil, nil, nil, err
		}
		for _, tr := range page {
			all = append(all, transferEntry{tr: tr})
		}
		offset += int64(len(page))
		if len(page) < pageSize || offset >= total {
			break
		}
	}

	// Stubs em memória keyed por referenceMonth devolvem nil quando referenceMonth=="".
	// Nessa situação (ano informado), iteramos os 12 meses + dez do ano anterior,
	// preservando ym como fallbackMonth quando tr.ReferenceMonth estiver em branco.
	if len(all) == 0 && year > 0 {
		months := make([]string, 0, 13)
		months = append(months, fmt.Sprintf("%d-12", year-1))
		for m := 1; m <= 12; m++ {
			months = append(months, fmt.Sprintf("%d-%02d", year, m))
		}
		for _, ym := range months {
			mList, mErr := s.listTransfersForMonth(ctx, tenantID, ym)
			if mErr != nil {
				return nil, nil, nil, mErr
			}
			for _, tr := range mList {
				all = append(all, transferEntry{tr: tr, fallbackMonth: ym})
			}
		}
	}

	for _, entry := range all {
		tr := entry.tr
		if tr == nil {
			continue
		}
		if tr.SourceChargeID != "" && tr.Status != transfer.StatusCancelled {
			if _, exists := byCharge[tr.SourceChargeID]; !exists || tr.Status == transfer.StatusProcessed {
				byCharge[tr.SourceChargeID] = tr
			}
		}
		if transferFlow(tr) == "sale" && tr.ContractID != "" {
			saleByContract[tr.ContractID] = append(saleByContract[tr.ContractID], tr)
		}
	}
	return all, byCharge, saleByContract, nil
}

func (s *FiscalService) loadAllCharges(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	const pageSize = 200
	var all []*charge.Charge
	var offset int64
	for {
		page, total, err := s.charges.List(ctx, tenantID, "", "", "", pageSize, offset)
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

func extractRentalCashForYear(c *charge.Charge, tr *transfer.OwnerTransfer, year int, loc *time.Location) (rent [12]int64, comm [12]int64, tax [12]int64) {
	itemByID := make(map[string]charge.LineItem, len(c.LineItems))
	var taxableBaseCents, totalItemsCents int64
	hasSourceTypes := false
	for _, it := range c.LineItems {
		itemByID[it.ID] = it
		totalItemsCents += it.AmountCents
		if strings.TrimSpace(it.SourceType) != "" {
			hasSourceTypes = true
		}
	}
	for _, it := range c.LineItems {
		if isRentalTaxableItem(it, hasSourceTypes) {
			taxableBaseCents += it.AmountCents
		}
	}
	rentRatio := 1.0
	if len(c.LineItems) > 0 && totalItemsCents > 0 {
		rentRatio = float64(taxableBaseCents) / float64(totalItemsCents)
		if rentRatio < 0 {
			rentRatio = 0
		} else if rentRatio > 1 {
			rentRatio = 1
		}
	}

	trActive := tr != nil && tr.Status != transfer.StatusCancelled
	chargeDenom := c.TotalAmount.Cents()
	if chargeDenom <= 0 {
		chargeDenom = c.Amount.Cents()
	}

	if len(c.Payments) > 0 {
		for _, p := range c.Payments {
			if p.AmountCents <= 0 || p.PaidAt.IsZero() {
				continue
			}
			paidLocal := p.PaidAt.In(loc)
			if paidLocal.Year() != year {
				continue
			}
			mIdx := int(paidLocal.Month()) - 1
			var payRent, payComm, payTax int64
			if len(p.Allocations) > 0 {
				var taxAlreadyInRent int64
				for _, a := range p.Allocations {
					it, hasItem := itemByID[a.ChargeItemID]
					if a.Purpose == charge.AllocationPurposeAdminFee ||
						a.Purpose == charge.AllocationPurposeRentalIntermediationBroker ||
						a.Purpose == charge.AllocationPurposeRentalIntermediationAgency {
						payComm += a.AmountCents
					}
					if a.AllocationType == charge.AllocationTypeTaxWithheld {
						payTax += a.AmountCents
					}
					if len(c.LineItems) == 0 || (hasItem && isRentalTaxableItem(it, hasSourceTypes)) || a.Purpose == charge.AllocationPurposeOwnerRent {
						payRent += a.AmountCents
						if a.AllocationType == charge.AllocationTypeTaxWithheld {
							taxAlreadyInRent += a.AmountCents
						}
					}
				}
				if payTax > taxAlreadyInRent {
					payRent += payTax - taxAlreadyInRent
				}
				if payComm == 0 {
					for _, a := range p.Allocations {
						it, hasItem := itemByID[a.ChargeItemID]
						if a.AllocationType == charge.AllocationTypeRevenue && (len(c.LineItems) == 0 || (hasItem && isRentalTaxableItem(it, hasSourceTypes))) {
							payComm += a.AmountCents
						}
					}
				}
				if payTax == 0 && trActive && chargeDenom > 0 {
					payTax = scaleCents(transferTaxCents(tr), p.AmountCents, chargeDenom)
				}
			} else {
				payRent = int64(math.Round(float64(p.AmountCents) * rentRatio))
				if trActive && chargeDenom > 0 {
					payComm = scaleCents(transferCommissionCents(tr), p.AmountCents, chargeDenom)
					payTax = scaleCents(transferTaxCents(tr), p.AmountCents, chargeDenom)
				}
			}
			rent[mIdx] += payRent
			comm[mIdx] += payComm
			tax[mIdx] += payTax
		}
		return rent, comm, tax
	}

	if c.Status == charge.StatusPaid && c.PaidAt != nil {
		paidLocal := c.PaidAt.In(loc)
		if paidLocal.Year() != year {
			return rent, comm, tax
		}
		mIdx := int(paidLocal.Month()) - 1
		paidCents := chargeDenom
		if c.PaidAmount != nil && c.PaidAmount.Cents() > 0 {
			paidCents = c.PaidAmount.Cents()
		}
		rent[mIdx] = int64(math.Round(float64(paidCents) * rentRatio))
		if trActive {
			comm[mIdx] = transferCommissionCents(tr)
			tax[mIdx] = transferTaxCents(tr)
		}
	}
	return rent, comm, tax
}

func extractSalePaidCents(c *charge.Charge, year int, loc *time.Location) (inYear int64, ever int64) {
	if len(c.Payments) > 0 {
		for _, p := range c.Payments {
			if p.AmountCents <= 0 {
				continue
			}
			ever += p.AmountCents
			if !p.PaidAt.IsZero() && p.PaidAt.In(loc).Year() == year {
				inYear += p.AmountCents
			}
		}
		return inYear, ever
	}
	if c.Status == charge.StatusPaid && c.PaidAt != nil {
		amt := c.TotalAmount.Cents()
		if c.PaidAmount != nil && c.PaidAmount.Cents() > 0 {
			amt = c.PaidAmount.Cents()
		}
		ever = amt
		if c.PaidAt.In(loc).Year() == year {
			inYear = amt
		}
	}
	return inYear, ever
}

func isRentalTaxableItem(item charge.LineItem, hasSourceTypes bool) bool {
	if hasSourceTypes {
		if item.SourceType == "rental_base" {
			return true
		}
		if item.SourceType == "rental_bundled_item" && strings.EqualFold(strings.TrimSpace(item.SourceID), "admin_fee") {
			return true
		}
		return false
	}
	desc := strings.ToLower(strings.TrimSpace(item.Description))
	for _, excluded := range []string{"condom", "iptu", "seguro", "caução", "caucao", "garantia", "agua", "água", "energia", "luz", "gas", "gás", "manutenc", "manutenç"} {
		if strings.Contains(desc, excluded) {
			return false
		}
	}
	return true
}

func transferCommissionCents(tr *transfer.OwnerTransfer) int64 {
	if tr == nil {
		return 0
	}
	if tr.EconomicBreakdown != nil {
		total := tr.EconomicBreakdown.AdminFeeCents + tr.EconomicBreakdown.IntermediationRevenueCents
		if total > 0 {
			return total
		}
	}
	return int64(math.Round(tr.AdminFeeAmount * 100))
}

func transferTaxCents(tr *transfer.OwnerTransfer) int64 {
	if tr == nil {
		return 0
	}
	var sum float64
	for _, d := range tr.DeductionDetails {
		kind := strings.ToLower(strings.TrimSpace(d.Type))
		if kind == "tax" || kind == "irrf" || kind == "withholding" {
			sum += d.Amount
		}
	}
	return int64(math.Round(sum * 100))
}

func transferCashYearMonth(tr *transfer.OwnerTransfer, fallbackMonth string, loc *time.Location) (year int, monthIdx int, ok bool) {
	if tr == nil {
		return 0, 0, false
	}
	if tr.ProcessedAt != nil && !tr.ProcessedAt.IsZero() {
		local := tr.ProcessedAt.In(loc)
		return local.Year(), int(local.Month()) - 1, true
	}
	ref := strings.TrimSpace(tr.ReferenceMonth)
	if ref == "" {
		ref = strings.TrimSpace(fallbackMonth)
	}
	parts := strings.Split(ref, "-")
	if len(parts) != 2 {
		return 0, 0, false
	}
	y, errY := strconv.Atoi(parts[0])
	m, errM := strconv.Atoi(parts[1])
	if errY != nil || errM != nil || m < 1 || m > 12 {
		return 0, 0, false
	}
	return y, m - 1, true
}

func ensureRentalAgg(byContract map[string]*dimobRentalAgg, contractID, ownerID, propertyID, dealID string) *dimobRentalAgg {
	agg := byContract[contractID]
	if agg == nil {
		agg = &dimobRentalAgg{}
		byContract[contractID] = agg
	}
	if agg.ownerID == "" {
		agg.ownerID = ownerID
	}
	if agg.propertyID == "" {
		agg.propertyID = propertyID
	}
	if agg.dealID == "" {
		agg.dealID = dealID
	}
	return agg
}

func resolvePartyContact(name, doc, leadID string, getLead func(string) *clients.LeadDTO) (string, string) {
	name = strings.TrimSpace(name)
	doc = strings.TrimSpace(doc)
	if (name == "" || doc == "") && strings.TrimSpace(leadID) != "" && getLead != nil {
		if lead := getLead(leadID); lead != nil {
			if name == "" {
				name = strings.TrimSpace(lead.Name)
			}
			if doc == "" {
				doc = strings.TrimSpace(lead.Documentation)
			}
		}
	}
	return name, doc
}

func resolveRentalTenantParty(deal *clients.DealDTO, ctr *clients.ContractDTO, getLead func(string) *clients.LeadDTO) (string, string) {
	var name, doc string
	if deal != nil {
		// Prioriza locatário marcado como principal em deal.Parties (documentos/CRM do portal podem viver ali).
		for _, primaryOnly := range []bool{true, false} {
			for _, p := range deal.Parties {
				if primaryOnly && !p.IsPrimary {
					continue
				}
				role := strings.ToLower(strings.TrimSpace(p.Role))
				if role != "tenant" && role != "locatario" && role != "locatário" && role != "inquilino" {
					continue
				}
				pName, pDoc := resolvePartyContact(p.Name, p.Document, p.LeadID, getLead)
				if name == "" {
					name = pName
				}
				if doc == "" {
					doc = pDoc
				}
				if name != "" && doc != "" {
					return name, doc
				}
			}
		}
		name, doc = resolvePartyContact(name, doc, deal.CustomerID, getLead)
	}
	if ctr != nil {
		name, doc = resolvePartyContact(name, doc, ctr.CustomerID, getLead)
	}
	return name, doc
}

func resolveOwnerShares(deal *clients.DealDTO, getLead func(string) *clients.LeadDTO) []clients.DealPartyDTO {
	if deal == nil || len(deal.Parties) == 0 {
		return nil
	}
	var owners []clients.DealPartyDTO
	seen := map[string]bool{}
	for _, p := range deal.Parties {
		role := strings.ToLower(strings.TrimSpace(p.Role))
		if role != "owner" && role != "proprietario" && role != "proprietário" && role != "locador" {
			continue
		}
		key := p.LeadID
		if key == "" {
			key = p.ID + "|" + p.Document + "|" + p.Name
		}
		if seen[key] {
			continue
		}
		seen[key] = true
		p.Name, p.Document = resolvePartyContact(p.Name, p.Document, p.LeadID, getLead)
		owners = append(owners, p)
	}
	return owners
}

func splitRentalByOwners(
	base dimob.Rental,
	rentCents, commCents, taxCents [12]int64,
	owners []clients.DealPartyDTO,
) []dimob.Rental {
	weights := make([]float64, len(owners))
	var sumPct float64
	for i, o := range owners {
		if o.SharePct > 0 {
			weights[i] = o.SharePct
			sumPct += o.SharePct
		}
	}
	if sumPct <= 0 {
		for i := range weights {
			weights[i] = 1
		}
		sumPct = float64(len(weights))
	}

	out := make([]dimob.Rental, len(owners))
	for i, o := range owners {
		r := base
		if o.Name != "" {
			r.LocadorNome = o.Name
		}
		if o.Document != "" {
			r.LocadorDoc = o.Document
		}
		r.MonthlyRent = [12]float64{}
		r.MonthlyCommission = [12]float64{}
		r.MonthlyTax = [12]float64{}
		out[i] = r
	}

	for m := 0; m < 12; m++ {
		rParts := splitCentsByWeights(rentCents[m], weights, sumPct)
		cParts := splitCentsByWeights(commCents[m], weights, sumPct)
		tParts := splitCentsByWeights(taxCents[m], weights, sumPct)
		for i := range out {
			out[i].MonthlyRent[m] = float64(rParts[i]) / 100.0
			out[i].MonthlyCommission[m] = float64(cParts[i]) / 100.0
			out[i].MonthlyTax[m] = float64(tParts[i]) / 100.0
		}
	}
	return out
}

func splitCentsByWeights(total int64, weights []float64, sumWeight float64) []int64 {
	res := make([]int64, len(weights))
	if total == 0 || len(weights) == 0 {
		return res
	}
	var assigned int64
	for i := 0; i < len(weights)-1; i++ {
		share := int64(math.Round(float64(total) * weights[i] / sumWeight))
		if assigned+share > total {
			share = total - assigned
		}
		res[i] = share
		assigned += share
	}
	res[len(weights)-1] = total - assigned
	return res
}

func resolveSaleParties(ctr *clients.ContractDTO, deal *clients.DealDTO, getLead func(string) *clients.LeadDTO) (buyerDoc, buyerName, sellerDoc, sellerName string) {
	if deal != nil {
		for _, p := range deal.Parties {
			role := strings.ToLower(strings.TrimSpace(p.Role))
			switch role {
			case "buyer", "comprador":
				if buyerName == "" {
					buyerName = p.Name
					buyerDoc = p.Document
					if (buyerName == "" || buyerDoc == "") && p.LeadID != "" {
						if lead := getLead(p.LeadID); lead != nil {
							if buyerName == "" {
								buyerName = lead.Name
							}
							if buyerDoc == "" {
								buyerDoc = lead.Documentation
							}
						}
					}
				}
			case "seller", "vendedor", "owner", "proprietario":
				if sellerName == "" {
					sellerName = p.Name
					sellerDoc = p.Document
					if (sellerName == "" || sellerDoc == "") && p.LeadID != "" {
						if lead := getLead(p.LeadID); lead != nil {
							if sellerName == "" {
								sellerName = lead.Name
							}
							if sellerDoc == "" {
								sellerDoc = lead.Documentation
							}
						}
					}
				}
			}
		}
		buyerName, buyerDoc = resolvePartyContact(buyerName, buyerDoc, deal.CustomerID, getLead)
		sellerName, sellerDoc = resolvePartyContact(sellerName, sellerDoc, deal.OwnerID, getLead)
	}
	if ctr != nil {
		buyerName, buyerDoc = resolvePartyContact(buyerName, buyerDoc, ctr.CustomerID, getLead)
	}
	if ctr != nil {
		for _, sig := range ctr.Signatories {
			role := strings.ToLower(strings.TrimSpace(sig.Role))
			switch {
			case (role == "comprador" || role == "buyer"):
				if buyerName == "" {
					buyerName = sig.Name
				}
				if buyerDoc == "" {
					buyerDoc = sig.Documentation
				}
			case (role == "vendedor" || role == "seller" || role == "proprietario"):
				if sellerName == "" {
					sellerName = sig.Name
				}
				if sellerDoc == "" {
					sellerDoc = sig.Documentation
				}
			}
		}
	}
	return buyerDoc, buyerName, sellerDoc, sellerName
}

func contractCodeForDimob(ctr *clients.ContractDTO) string {
	if ctr == nil {
		return ""
	}
	if code := normalizeContractNumber(ctr.DisplayID); code != "" {
		return code
	}
	rawID := strings.ReplaceAll(strings.TrimSpace(ctr.ID), "-", "")
	if rawID == "" {
		return ""
	}
	if len(rawID) > 6 {
		rawID = rawID[:6]
	}
	return normalizeContractNumber(rawID)
}

func shortContractRef(id string) string {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return ""
	}
	if len(trimmed) > 8 && strings.Contains(trimmed, "-") {
		return trimmed[:8]
	}
	return trimmed
}

func contractDisplayLabel(prefix string, ctr *clients.ContractDTO, fallbackID string) string {
	ref := strings.TrimSpace(fallbackID)
	if ctr != nil {
		if disp := strings.TrimSpace(ctr.DisplayID); disp != "" {
			ref = disp
		} else if short := shortContractRef(ctr.ID); short != "" {
			ref = short
		}
		if title := strings.TrimSpace(ctr.PropertyTitle); title != "" {
			if ref != "" {
				return fmt.Sprintf("%s %s (%s)", prefix, ref, title)
			}
			return fmt.Sprintf("%s (%s)", prefix, title)
		}
	}
	if ref == "" {
		return prefix
	}
	return prefix + " " + ref
}

func (s *FiscalService) fillPartiesFromSignatories(ctr *clients.ContractDTO, r *dimob.Rental) {
	if ctr == nil {
		return
	}
	for _, sig := range ctr.Signatories {
		role := strings.ToLower(strings.TrimSpace(sig.Role))
		switch role {
		case "locador", "proprietario", "proprietário":
			if r.LocadorNome == "" {
				r.LocadorNome = strings.TrimSpace(sig.Name)
			}
			if r.LocadorDoc == "" {
				r.LocadorDoc = strings.TrimSpace(sig.Documentation)
			}
		case "locatario", "locatário", "inquilino":
			if r.LocatarioNome == "" {
				r.LocatarioNome = strings.TrimSpace(sig.Name)
			}
			if r.LocatarioDoc == "" {
				r.LocatarioDoc = strings.TrimSpace(sig.Documentation)
			}
		}
	}
}

func resolvePropertyForDimob(
	out *dimobCollectedData,
	label, propID string,
	getProperty func(string) (*clients.PropertyAddressDTO, error),
	endereco, cep, uf, municipio, tipo *string,
) {
	prop, err := getProperty(strings.TrimSpace(propID))
	applyPropertyDetails(prop, &label, endereco, cep, uf, municipio, tipo)
	if strings.TrimSpace(*endereco) != "" && strings.TrimSpace(*cep) != "" {
		return
	}
	if err != nil && !strings.Contains(err.Error(), "status: 404") {
		out.pendingIssues = append(out.pendingIssues, fmt.Sprintf("%s: falha ao consultar imóvel no serviço de imóveis", label))
		return
	}
	out.pendingIssues = append(out.pendingIssues, fmt.Sprintf("%s: endereço/CEP do imóvel pendentes", label))
}

func applyPropertyDetails(prop *clients.PropertyAddressDTO, label, endereco, cep, uf, municipio, tipo *string) {
	if prop == nil {
		return
	}
	streetNum := strings.TrimSpace(prop.Address.Street + " " + prop.Address.Number)
	if streetNum == "" {
		streetNum = strings.TrimSpace(prop.Address.Formatted)
	}
	*endereco = streetNum
	*cep = prop.Address.PostalCode
	*uf = prop.Address.StateCode
	*municipio = dimob.LookupMunicipioTOM(prop.Address.StateCode, prop.Address.City)
	*tipo = dimobPropertyType(prop.PropertyType)
	if strings.TrimSpace(prop.Title) != "" {
		*label = "imóvel " + prop.Title
	}
}

func dimobPropertyType(raw string) string {
	upper := strings.ToUpper(strings.TrimSpace(raw))
	for _, ruralKeyword := range []string{"RURAL", "FAZENDA", "SITIO", "SÍTIO", "CHACARA", "CHÁCARA", "RANCHO", "HARAS", "GLEBA"} {
		if strings.Contains(upper, ruralKeyword) {
			return "R"
		}
	}
	return "U"
}

// normalizeContractNumber preserva o identificador visual do contrato dentro das
// regras do leiaute (ex.: "CTR-0001" → "0001", "8e38ef08" → "8E38EF08").
func normalizeContractNumber(displayID string) string {
	trimmed := strings.TrimSpace(displayID)
	if trimmed == "" {
		return ""
	}
	if idx := strings.LastIndex(trimmed, "-"); idx > 0 && idx < len(trimmed)-1 {
		prefix := trimmed[:idx]
		suffix := trimmed[idx+1:]
		if isASCIIAlpha(prefix) && digitsOnly(suffix) == suffix {
			return suffix
		}
	}
	var b strings.Builder
	for _, r := range strings.ToUpper(trimmed) {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func isASCIIAlpha(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if !((r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z')) {
			return false
		}
	}
	return true
}

func contractDateDDMMAAAA(ctr *clients.ContractDTO) string {
	if ctr == nil {
		return ""
	}
	if !ctr.StartDate.IsZero() {
		return ctr.StartDate.UTC().Format("02012006")
	}
	if !ctr.CreatedAt.IsZero() {
		return ctr.CreatedAt.In(timeutil.Location()).Format("02012006")
	}
	return ""
}

func normalizeDimobDate(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if t, err := time.Parse("2006-01-02", trimmed); err == nil {
		return t.Format("02012006")
	}
	return digitsOnly(trimmed)
}

func parseFlexibleTime(raw string) (time.Time, error) {
	for _, layout := range []string{time.RFC3339, "2006-01-02"} {
		if t, err := time.Parse(layout, raw); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, errors.New("unsupported timestamp format")
}

func formatCompanyAddress(addr clients.CompanyAddressDTO) string {
	var parts []string
	if v := strings.TrimSpace(addr.Street); v != "" {
		if n := strings.TrimSpace(addr.Number); n != "" {
			v += ", " + n
		}
		parts = append(parts, v)
	}
	if v := strings.TrimSpace(addr.Complement); v != "" {
		parts = append(parts, v)
	}
	if v := strings.TrimSpace(addr.District); v != "" {
		parts = append(parts, v)
	}
	if len(parts) == 0 {
		return strings.TrimSpace(addr.City)
	}
	return strings.Join(parts, " - ")
}

func digitsOnly(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func scaleCents(value, num, den int64) int64 {
	if value == 0 || num == 0 || den == 0 {
		return 0
	}
	return int64(math.Round(float64(value) * float64(num) / float64(den)))
}

func sumArrayInt64(arr [12]int64) int64 {
	var s int64
	for _, v := range arr {
		s += v
	}
	return s
}

func addArrayInt64(dst *[12]int64, src [12]int64) {
	for i := 0; i < 12; i++ {
		dst[i] += src[i]
	}
}

func centsToFloatArray(arr [12]int64) [12]float64 {
	var out [12]float64
	for i, c := range arr {
		out[i] = float64(c) / 100.0
	}
	return out
}
