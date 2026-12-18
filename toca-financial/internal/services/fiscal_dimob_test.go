package services

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/dimob"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

type chargeReaderStub struct {
	items []*charge.Charge
	err   error
}

func (s *chargeReaderStub) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	if s.err != nil {
		return nil, 0, s.err
	}
	total := int64(len(s.items))
	if offset >= total {
		return nil, total, nil
	}
	end := offset + limit
	if end > total {
		end = total
	}
	return s.items[offset:end], total, nil
}

type salePlanReaderStub struct {
	byContract map[string]*sale_billing_plan.SaleBillingPlan
}

func (s *salePlanReaderStub) GetByContractID(ctx context.Context, tenantID, contractID string) (*sale_billing_plan.SaleBillingPlan, error) {
	return s.byContract[contractID], nil
}

func TestDimobCashBasis_UsesPaidAtExcludesPassThroughsAndSplitsCoOwners(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-key")

	authServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": map[string]any{
				"id":   "tenant-1",
				"type": "COMPANY",
				"company": clients.CompanyDTO{
					ID:               "comp-1",
					LegalName:        "Imobiliária Cariri Paulista Ltda",
					TaxID:            "11.222.333/0001-81",
					ResponsibleCPF:   "529.982.247-25",
					MunicipalityCode: "",
					Address: clients.CompanyAddressDTO{
						Street:   "Av. Paulista",
						Number:   "1000",
						District: "Bela Vista",
						City:     "São Paulo",
						State:    "SP",
						ZipCode:  "01310-100",
					},
				},
			},
		})
	}))
	defer authServer.Close()

	dealServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/v1/deal/internal/contracts":
			_ = json.NewEncoder(w).Encode(map[string]any{"data": []clients.ContractDTO{}})
		case strings.HasPrefix(r.URL.Path, "/api/v1/deal/internal/contracts/"):
			id := strings.TrimPrefix(r.URL.Path, "/api/v1/deal/internal/contracts/")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": clients.ContractDTO{
					ID:        id,
					DisplayID: "8e38ef08",
					DealID:    "deal-1",
					Type:      "locacao",
					StartDate: time.Date(2024, 12, 1, 0, 0, 0, 0, time.UTC),
				},
			})
		case strings.HasPrefix(r.URL.Path, "/api/v1/deal/internal/deals/"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": clients.DealDTO{
					ID:         "deal-1",
					CustomerID: "lead-tenant",
					OwnerID:    "lead-owner-1",
					Parties: []clients.DealPartyDTO{
						{ID: "p1", LeadID: "lead-owner-1", Name: "Proprietário A", Document: "123.456.789-09", Role: "owner", SharePct: 60},
						{ID: "p2", LeadID: "lead-owner-2", Name: "Proprietário B", Document: "987.654.321-00", Role: "proprietario", SharePct: 40},
					},
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer dealServer.Close()

	crmServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimPrefix(r.URL.Path, "/api/v1/crm/internal/leads/")
		switch id {
		case "lead-tenant":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": clients.LeadDTO{ID: id, Name: "Inquilino Modelo", Documentation: "529.982.247-25"},
			})
		case "lead-owner-1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": clients.LeadDTO{ID: id, Name: "Proprietário A", Documentation: "123.456.789-09"},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer crmServer.Close()

	coreServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": clients.PropertyAddressDTO{
				ID:           "prop-1",
				Title:        "Lodon Residence",
				PropertyType: "APARTAMENTO",
				Address: struct {
					Street       string `json:"street"`
					Number       string `json:"number"`
					Complement   string `json:"complement"`
					Neighborhood string `json:"neighborhood"`
					City         string `json:"city"`
					StateCode    string `json:"stateCode"`
					PostalCode   string `json:"postalCode"`
					Formatted    string `json:"formatted_address"`
				}{Street: "Rua das Acácias", Number: "200", City: "São Paulo", StateCode: "SP", PostalCode: "01310-200"},
			},
		})
	}))
	defer coreServer.Close()

	// Competência Dez/2024 recebida em 05/01/2025 (deve entrar em jan/2025):
	// aluguel base R$ 3.000, condomínio R$ 500 (fora), multa/juros R$ 150 (em payment.AmountCents proporcional)
	cDec24, _ := charge.NewWithLineItems(
		"ctr-1", "tp-1", "lead-owner-1", "prop-1", "tenant-1",
		charge.TypeRent, "Aluguel 12/2024", "2024-12", 3500.00,
		time.Date(2024, 12, 10, 0, 0, 0, 0, time.UTC),
		[]charge.LineItem{
			{Description: "Aluguel", AmountCents: 300000, SourceType: "rental_base", EconomicOwnerID: "lead-owner-1", SettlementMode: charge.SettlementModeCollection},
			{Description: "Condomínio", AmountCents: 50000, SourceType: "rental_bundled_item", SourceID: "condominio", SettlementMode: charge.SettlementModeDirectLiquidation},
		},
	)
	cDec24.ID = "chg-1"
	cDec24.Status = charge.StatusPaid
	paidJan25 := time.Date(2025, 1, 5, 14, 0, 0, 0, time.UTC)
	cDec24.PaidAt = &paidJan25
	cDec24.LateFee = valueobjects.NewMoneyFromFloat(100)
	cDec24.TotalAmount = valueobjects.NewMoneyFromFloat(3600)
	cDec24.Payments = []charge.PaymentEntry{
		{
			ID:          "pay-1",
			AmountCents: 360000,
			PaidAt:      paidJan25,
			Allocations: []charge.Allocation{
				{ID: "a1", PaymentID: "pay-1", ChargeItemID: cDec24.LineItems[0].ID, AmountCents: 250000, AllocationType: charge.AllocationTypeOwnerPayable, Purpose: charge.AllocationPurposeOwnerRent, RuleVersionID: "v1"},
				{ID: "a2", PaymentID: "pay-1", ChargeItemID: cDec24.LineItems[0].ID, AmountCents: 30000, AllocationType: charge.AllocationTypeRevenue, Purpose: charge.AllocationPurposeAdminFee, RuleVersionID: "v1"},
				{ID: "a3", PaymentID: "pay-1", ChargeItemID: cDec24.LineItems[0].ID, AmountCents: 20000, AllocationType: charge.AllocationTypeRevenue, Purpose: charge.AllocationPurposeRentalIntermediationAgency, RuleVersionID: "v1"},
				{ID: "a4", PaymentID: "pay-1", ChargeItemID: cDec24.LineItems[0].ID, AmountCents: 8571, AllocationType: charge.AllocationTypeTaxWithheld, RuleVersionID: "v1"},
				{ID: "a5", PaymentID: "pay-1", ChargeItemID: cDec24.LineItems[1].ID, AmountCents: 51429, AllocationType: charge.AllocationTypeOwnerPayable, RuleVersionID: "v1"},
			},
		},
	}

	// Cobrança estornada não entra na DIMOB; cobrança vencida em 2025 porém paga em 2026 também não.
	cReversed, _ := charge.New("ctr-1", "tp-1", "lead-owner-1", "prop-1", "tenant-1", charge.TypeRent, "Estornada", "2025-02", 2000, time.Date(2025, 2, 10, 0, 0, 0, 0, time.UTC))
	cReversed.Status = charge.StatusReversed
	cPaid2026, _ := charge.New("ctr-1", "tp-1", "lead-owner-1", "prop-1", "tenant-1", charge.TypeRent, "Recebida em 2026", "2025-12", 2000, time.Date(2025, 12, 10, 0, 0, 0, 0, time.UTC))
	cPaid2026.Status = charge.StatusPaid
	paid26 := time.Date(2026, 1, 2, 12, 0, 0, 0, time.UTC)
	cPaid2026.PaidAt = &paid26

	// Repasse STILL PENDING (não liquidado ao proprietário em 2025) mesmo assim já é recebido pelo locatário em jan/2025.
	repo := &fiscalRepoStub{}
	svc := NewFiscalService(repo).
		WithChargeReader(&chargeReaderStub{items: []*charge.Charge{cDec24, cReversed, cPaid2026}}).
		WithTransferLister(&transferListerStub{byMonth: map[string][]*transfer.OwnerTransfer{
			"2024-12": {{SourceChargeID: "chg-1", ContractID: "ctr-1", Status: transfer.StatusPending}},
		}}).
		WithAuthClient(&clients.AuthClient{BaseClient: clients.NewBaseClient(authServer.URL)}).
		WithDealClient(&clients.DealClient{BaseClient: clients.NewBaseClient(dealServer.URL)}).
		WithCrmClient(&clients.CrmClient{BaseClient: clients.NewBaseClient(crmServer.URL)}).
		WithPropertyClient(&clients.PropertyClient{BaseClient: clients.NewBaseClient(coreServer.URL)})

	report, err := svc.GenerateDimobWithOptions(context.Background(), "tenant-1", GenerateDimobInput{Year: 2025, CompanyID: "comp-1"})
	if err != nil {
		t.Fatalf("GenerateDimobWithOptions: %v", err)
	}
	if report.TotalRentals != 2 {
		t.Fatalf("copropriedade 60/40 deveria gerar 2 registros R02, veio %d", report.TotalRentals)
	}
	if report.DeclaranteMunicipioCodigo != "7107" {
		t.Errorf("TOM São Paulo esperado 7107, veio %q", report.DeclaranteMunicipioCodigo)
	}
	if report.DeclaranteCPFResponsavel != "52998224725" {
		t.Errorf("CPF responsável não preenchido do authClient: %q", report.DeclaranteCPFResponsavel)
	}
	if repo.savedReport == nil || repo.savedReport.FileContent == "" {
		t.Fatal("snapshot do arquivo TXT deveria ser salvo no ReportHistory")
	}
	if report.TotalRentals != strings.Count(repo.savedReport.FileContent, "\r\nR02") {
		t.Errorf("TotalRentals (%d) difere dos registros R02 no TXT", report.TotalRentals)
	}

	validationReport := dimob.ValidateFile(repo.savedReport.FileContent)
	if validationReport.HasErrors() {
		t.Fatalf("arquivo TXT gerado com erros: %v", validationReport.Errors())
	}

	lines := strings.Split(strings.TrimSuffix(repo.savedReport.FileContent, "\r\n"), "\r\n")
	// R02[0] = Proprietário A (60% de 3085,71 = 1851,43), R02[1] = Proprietário B (40% = 1234,28)
	if lines[2][174:180] != "8E38EF" {
		t.Errorf("DisplayID hex 8e38ef08 esperado truncado em 8E38EF, veio %q", lines[2][174:180])
	}
	// Janeiro R02 A rendimento: 185143 centavos -> 00000000185143
	if lines[2][188:202] != "00000000185143" {
		t.Errorf("R02 coproprietário 60%% rendimento jan = %q", lines[2][188:202])
	}
	// Janeiro R02 A comissão (60% de 500 = 300,00 = 30000)
	if lines[2][202:216] != "00000000030000" {
		t.Errorf("R02 coproprietário 60%% comissão jan = %q", lines[2][202:216])
	}
	// Janeiro R02 A imposto IRRF (60% de 85,71 = 51,43 = 5143)
	if lines[2][216:230] != "00000000005143" {
		t.Errorf("R02 coproprietário 60%% IRRF jan = %q", lines[2][216:230])
	}
	// Janeiro R02 B rendimento: 123428 centavos (total 308571 preservado sem erro de arredondamento)
	if lines[3][188:202] != "00000000123428" {
		t.Errorf("R02 coproprietário 40%% rendimento jan = %q", lines[3][188:202])
	}
}

func TestDimobSales_EmitsR03R04AndRetificadoraSubmitFlow(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-key")

	dealServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/v1/deal/internal/contracts":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": []clients.ContractDTO{
					{
						ID:            "sale-r03",
						DisplayID:     "VND-0010",
						DealID:        "deal-r03",
						Type:          "venda",
						Status:        "SIGNED",
						SaleDimobKind: "construction",
						PropertyID:    "prop-sale",
						StartDate:     time.Date(2025, 3, 15, 0, 0, 0, 0, time.UTC),
						Value:         0, // resolvido via SaleBillingPlan
					},
					{
						ID:            "sale-r04",
						DisplayID:     "VND-0011",
						DealID:        "deal-r04",
						Type:          "venda",
						Status:        "ACTIVE",
						PropertyID:    "prop-sale",
						StartDate:     time.Date(2025, 6, 20, 0, 0, 0, 0, time.UTC),
						Value:         900000,
						CommissionPct: 6,
					},
				},
			})
		case r.URL.Path == "/api/v1/deal/internal/deals/deal-r03", r.URL.Path == "/api/v1/deal/internal/deals/deal-r04":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": clients.DealDTO{
					ID:         "deal-sale",
					CustomerID: "lead-buyer",
					OwnerID:    "lead-seller",
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer dealServer.Close()

	crmServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimPrefix(r.URL.Path, "/api/v1/crm/internal/leads/")
		switch id {
		case "lead-buyer":
			_ = json.NewEncoder(w).Encode(map[string]any{"data": clients.LeadDTO{ID: id, Name: "Maria Compradora", Documentation: "123.456.789-09"}})
		case "lead-seller":
			_ = json.NewEncoder(w).Encode(map[string]any{"data": clients.LeadDTO{ID: id, Name: "Construtora Vendedora", Documentation: "987.654.321-00"}})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer crmServer.Close()

	coreServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": clients.PropertyAddressDTO{
				ID:           "prop-sale",
				Title:        "Fazenda Boa Vista",
				PropertyType: "FAZENDA_RURAL",
				Address: struct {
					Street       string `json:"street"`
					Number       string `json:"number"`
					Complement   string `json:"complement"`
					Neighborhood string `json:"neighborhood"`
					City         string `json:"city"`
					StateCode    string `json:"stateCode"`
					PostalCode   string `json:"postalCode"`
					Formatted    string `json:"formatted_address"`
				}{Street: "Rodovia SP-340", Number: "KM 120", City: "Belo Horizonte", StateCode: "MG", PostalCode: "30110-000"},
			},
		})
	}))
	defer coreServer.Close()

	salePayment, _ := charge.New("sale-r03", "lead-buyer", "lead-seller", "prop-sale", "tenant-1", charge.TypeSale, "Sinal", "2025-04", 200000, time.Date(2025, 4, 10, 0, 0, 0, 0, time.UTC))
	paidApr25 := time.Date(2025, 4, 12, 15, 0, 0, 0, time.UTC)
	salePayment.Status = charge.StatusPaid
	salePayment.PaidAt = &paidApr25

	repo := &fiscalRepoStub{}
	svc := NewFiscalService(repo).
		WithChargeReader(&chargeReaderStub{items: []*charge.Charge{salePayment}}).
		WithSalePlanReader(&salePlanReaderStub{byContract: map[string]*sale_billing_plan.SaleBillingPlan{
			"sale-r03": {ContractID: "sale-r03", TotalAmountCents: 65000000},
		}}).
		WithDealClient(&clients.DealClient{BaseClient: clients.NewBaseClient(dealServer.URL)}).
		WithCrmClient(&clients.CrmClient{BaseClient: clients.NewBaseClient(crmServer.URL)}).
		WithPropertyClient(&clients.PropertyClient{BaseClient: clients.NewBaseClient(coreServer.URL)})

	report, err := svc.GenerateDimobWithOptions(context.Background(), "tenant-1", GenerateDimobInput{
		Year:        2025,
		CompanyCNPJ: "11.222.333/0001-81",
		CompanyName: "Cariri Negócios",
	})
	if err != nil {
		t.Fatalf("GenerateDimobWithOptions sales: %v", err)
	}
	if report.TotalRentals != 0 || report.TotalSales != 2 {
		t.Fatalf("esperava 0 locações e 2 vendas (R03+R04), veio %d/%d", report.TotalRentals, report.TotalSales)
	}
	if repo.savedReport == nil || !strings.Contains(repo.savedReport.FileContent, "\r\nR03") || !strings.Contains(repo.savedReport.FileContent, "\r\nR04") {
		t.Fatalf("TXT deveria conter R03 e R04")
	}
	if validation := dimob.ValidateFile(repo.savedReport.FileContent); validation.HasErrors() {
		t.Fatalf("TXT R03/R04 inválido: %v", validation.Errors())
	}

	// Submete recibo -> SUBMITTED
	repo.dimobByYear = report
	submitted, err := svc.SubmitDimob(context.Background(), "tenant-1", 2025, SubmitDimobInput{ReceiptNumber: "0012345678"})
	if err != nil {
		t.Fatalf("SubmitDimob: %v", err)
	}
	if submitted.Status != fiscal.DimobStatusSubmitted || submitted.ReceiptNumber != "0012345678" {
		t.Fatalf("estado pós-envio inesperado: %+v", submitted)
	}

	// Tentar gerar sem Retificadora após SUBMITTED deve bloquear
	if _, err := svc.GenerateDimobWithOptions(context.Background(), "tenant-1", GenerateDimobInput{Year: 2025}); !errors.Is(err, ErrDimobNotReady) {
		t.Fatalf("esperava ErrDimobNotReady ao regerar sem retificadora, veio %v", err)
	}

	// Gerar como Retificadora usando o recibo armazenado volta a READY com flag = "1" no R01
	repo.dimobByYear = submitted
	retif, err := svc.GenerateDimobWithOptions(context.Background(), "tenant-1", GenerateDimobInput{
		Year:         2025,
		Retificadora: true,
	})
	if err != nil {
		t.Fatalf("Retificadora falhou: %v", err)
	}
	if retif.Status != fiscal.DimobStatusReady || !retif.Retificadora || retif.ReceiptNumber != "0012345678" {
		t.Fatalf("retificadora inesperada: %+v", retif)
	}
	lines := strings.Split(strings.TrimSuffix(repo.savedReport.FileContent, "\r\n"), "\r\n")
	if lines[1][21:22] != "1" || lines[1][22:32] != "0012345678" {
		t.Errorf("R01 retificadora incorreto: flag=%q recibo=%q", lines[1][21:22], lines[1][22:32])
	}
}

func TestDimobDealPartiesCPFAndContractIDFallbackAndYearPrefilter(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-key")

	var getContractCalls atomic.Int64
	contractUUID := "8e38ef08-50db-4706-910c-bb3c8daa95eb"

	authServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": map[string]any{
				"id":   "tenant-1",
				"type": "COMPANY",
				"company": clients.CompanyDTO{
					ID:               "comp-1",
					LegalName:        "Cariri Imóveis Ltda",
					TaxID:            "11.222.333/0001-81",
					ResponsibleCPF:   "529.982.247-25",
					MunicipalityCode: "7107",
					Address: clients.CompanyAddressDTO{
						Street: "Av. Paulista", Number: "100", City: "São Paulo", State: "SP", ZipCode: "01310-100",
					},
				},
			},
		})
	}))
	defer authServer.Close()

	dealServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/v1/deal/internal/contracts":
			_ = json.NewEncoder(w).Encode(map[string]any{"data": []clients.ContractDTO{}})
		case r.URL.Path == "/api/v1/deal/internal/contracts/"+contractUUID:
			getContractCalls.Add(1)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": clients.ContractDTO{
					ID:            contractUUID,
					DisplayID:     "", // Sem display_id explícito; deve usar prefixo hex do UUID (8E38EF).
					DealID:        "69a41aa0-2c0f-437f-b17b-6e4118d235c8",
					Type:          "locacao",
					PropertyID:    "prop-1",
					PropertyTitle: "Lodon Residence",
					StartDate:     time.Date(2026, 1, 10, 0, 0, 0, 0, time.UTC),
					Signatories: []clients.ContractSignatoryDTO{
						{Name: "Cecília Riberiro", Role: "owner"},
						{Name: "Ariano Suassuna", Role: "tenant"},
					},
				},
			})
		case r.URL.Path == "/api/v1/deal/internal/deals/69a41aa0-2c0f-437f-b17b-6e4118d235c8":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": clients.DealDTO{
					ID:         "69a41aa0-2c0f-437f-b17b-6e4118d235c8",
					CustomerID: "488fa86b-9d44-4bb7-9a9b-b2419d9c71f8",
					OwnerID:    "6a733556-325f-4e98-beb9-40cc0c6a11a9",
					Parties: []clients.DealPartyDTO{
						{ID: "p-tenant", LeadID: "488fa86b-9d44-4bb7-9a9b-b2419d9c71f8", Name: "Ariano Suassuna", Document: "58445357310", Role: "tenant", IsPrimary: true},
						{ID: "p-owner", LeadID: "6a733556-325f-4e98-beb9-40cc0c6a11a9", Name: "Cecília Riberiro", Document: "85822376851", Role: "owner", IsPrimary: true},
					},
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer dealServer.Close()

	crmServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimPrefix(r.URL.Path, "/api/v1/crm/internal/leads/")
		// Simula CRM com Documentation vazio mesmo quando o Portal/Esteira preencheu o CPF em deal.Parties.
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": clients.LeadDTO{ID: id, Name: id, Documentation: ""},
		})
	}))
	defer crmServer.Close()

	coreServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": clients.PropertyAddressDTO{
				ID:           "prop-1",
				Title:        "Lodon Residence",
				PropertyType: "APARTAMENTO",
				Address: struct {
					Street       string `json:"street"`
					Number       string `json:"number"`
					Complement   string `json:"complement"`
					Neighborhood string `json:"neighborhood"`
					City         string `json:"city"`
					StateCode    string `json:"stateCode"`
					PostalCode   string `json:"postalCode"`
					Formatted    string `json:"formatted_address"`
				}{Street: "Rua das Flores", Number: "50", City: "São Paulo", StateCode: "SP", PostalCode: "01310-200"},
			},
		})
	}))
	defer coreServer.Close()

	paid2026Charge, _ := charge.NewWithLineItems(
		contractUUID, "tp-1", "6a733556-325f-4e98-beb9-40cc0c6a11a9", "prop-1", "tenant-1",
		charge.TypeRent, "Aluguel 02/2026", "2026-02", 3200.00,
		time.Date(2026, 2, 10, 0, 0, 0, 0, time.UTC),
		[]charge.LineItem{
			{Description: "Aluguel Base", AmountCents: 320000, SourceType: "rental_base"},
		},
	)
	paid2026Charge.Status = charge.StatusPaid
	paidFeb26 := time.Date(2026, 2, 10, 12, 0, 0, 0, time.UTC)
	paid2026Charge.PaidAt = &paidFeb26

	unpaid2026Charge, _ := charge.New(
		contractUUID, "tp-1", "6a733556-325f-4e98-beb9-40cc0c6a11a9", "prop-1", "tenant-1",
		charge.TypeRent, "Aluguel 03/2026", "2026-03", 3200.00,
		time.Date(2026, 3, 10, 0, 0, 0, 0, time.UTC),
	)

	repo := &fiscalRepoStub{}
	svc := NewFiscalService(repo).
		WithChargeReader(&chargeReaderStub{items: []*charge.Charge{paid2026Charge, unpaid2026Charge}}).
		WithAuthClient(&clients.AuthClient{BaseClient: clients.NewBaseClient(authServer.URL)}).
		WithDealClient(&clients.DealClient{BaseClient: clients.NewBaseClient(dealServer.URL)}).
		WithCrmClient(&clients.CrmClient{BaseClient: clients.NewBaseClient(crmServer.URL)}).
		WithPropertyClient(&clients.PropertyClient{BaseClient: clients.NewBaseClient(coreServer.URL)})

	// 1. Consulta para 2025 não deve disparar GetContract em toca-deal para cobranças pagas ou pendentes de 2026.
	if _, err := svc.GenerateDimobWithOptions(context.Background(), "tenant-1", GenerateDimobInput{Year: 2025, CompanyID: "comp-1"}); !errors.Is(err, ErrDimobNotReady) {
		t.Fatalf("esperava ErrDimobNotReady para 2025 sem movimento, veio %v", err)
	}
	if calls := getContractCalls.Load(); calls != 0 {
		t.Fatalf("esperava 0 chamadas HTTP GetContract para cobranças fora de 2025, houve %d", calls)
	}

	// 2. Geração para 2026 deve resolver CPFs do locador/locatário via deal.Parties e código 8E38EF do UUID sem avisos.
	report, err := svc.GenerateDimobWithOptions(context.Background(), "tenant-1", GenerateDimobInput{Year: 2026, CompanyID: "comp-1"})
	if err != nil {
		t.Fatalf("GenerateDimobWithOptions 2026: %v", err)
	}
	if report.TotalRentals != 1 {
		t.Fatalf("esperava 1 locação em 2026, veio %d", report.TotalRentals)
	}
	if len(report.LastWarnings) != 0 {
		t.Fatalf("não esperava avisos quando CPFs estão em deal.Parties e contrato tem UUID, veio: %v", report.LastWarnings)
	}
	validation := dimob.ValidateFile(repo.savedReport.FileContent)
	if validation.HasErrors() {
		t.Fatalf("arquivo inválido: %v", validation.Errors())
	}
	if len(validation.Issues) != 0 {
		t.Fatalf("validação RFB não deveria emitir advertências ou erros, veio: %v", validation.Issues)
	}
	r02Lines := strings.Split(strings.TrimSuffix(repo.savedReport.FileContent, "\r\n"), "\r\n")
	if len(r02Lines) < 3 {
		t.Fatalf("esperava ao menos 3 linhas no arquivo DIMOB, veio %d", len(r02Lines))
	}
	r02 := r02Lines[2]
	if !strings.Contains(r02, "85822376851") {
		t.Errorf("R02 sem CPF do locador vindo de deal.Parties: %q", r02)
	}
	if !strings.Contains(r02, "58445357310") {
		t.Errorf("R02 sem CPF do locatário vindo de deal.Parties: %q", r02)
	}
	if !strings.Contains(r02, "8E38EF") {
		t.Errorf("R02 sem código de contrato derivado do UUID 8E38EF: %q", r02)
	}
}

func TestDimobSales_DealPropertyFallbackAndCore500Error(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-key")

	dealServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/deal/internal/contracts":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": []clients.ContractDTO{
					{
						ID:            "00000000-0000-4000-8000-000000000901",
						DealID:        "deal-fixture-1",
						Type:          "venda",
						Status:        "SIGNED",
						PropertyID:    "", // fallback deve resolver via deal.PropertyID
						PropertyTitle: "Casa Modelo Jardins",
						StartDate:     time.Date(2026, 12, 17, 0, 0, 0, 0, time.UTC),
						Value:         3200000,
					},
				},
			})
		case "/api/v1/deal/internal/deals/deal-fixture-1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": clients.DealDTO{
					ID:         "deal-fixture-1",
					PropertyID: "prop-fixture-1",
					Parties: []clients.DealPartyDTO{
						{Role: "buyer", Name: "Comprador Exemplo", Document: "11144477735"},
						{Role: "owner", Name: "Proprietario Exemplo", Document: "52998224725"},
					},
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer dealServer.Close()

	var coreStatus int = http.StatusOK
	coreServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if coreStatus != http.StatusOK {
			w.WriteHeader(coreStatus)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": clients.PropertyAddressDTO{
				ID:           "prop-fixture-1",
				Title:        "Casa Modelo Jardins",
				PropertyType: "house",
				Address: struct {
					Street       string `json:"street"`
					Number       string `json:"number"`
					Complement   string `json:"complement"`
					Neighborhood string `json:"neighborhood"`
					City         string `json:"city"`
					StateCode    string `json:"stateCode"`
					PostalCode   string `json:"postalCode"`
					Formatted    string `json:"formatted_address"`
				}{Street: "Rua Exemplo", Number: "1000", City: "São Paulo", StateCode: "SP", PostalCode: "01001000"},
			},
		})
	}))
	defer coreServer.Close()

	newSvc := func() *FiscalService {
		return NewFiscalService(&fiscalRepoStub{}).
			WithDealClient(&clients.DealClient{BaseClient: clients.NewBaseClient(dealServer.URL)}).
			WithPropertyClient(&clients.PropertyClient{BaseClient: clients.NewBaseClient(coreServer.URL)})
	}
	input := GenerateDimobInput{Year: 2026, CompanyCNPJ: "11.222.333/0001-81", CompanyName: "Imobiliaria Modelo Ltda"}

	report, err := newSvc().GenerateDimobWithOptions(context.Background(), "tenant-1", input)
	if err != nil {
		t.Fatalf("esperava geração com fallback de deal.PropertyID, veio erro: %v", err)
	}
	if report.TotalSales != 1 {
		t.Fatalf("TotalSales = %d, want 1", report.TotalSales)
	}

	coreStatus = http.StatusInternalServerError
	_, err = newSvc().GenerateDimobWithOptions(context.Background(), "tenant-1", input)
	if !errors.Is(err, ErrDimobNotReady) || !strings.Contains(err.Error(), "falha ao consultar imóvel no serviço de imóveis") {
		t.Fatalf("esperava erro claro de falha no serviço de imóveis, veio: %v", err)
	}
}
