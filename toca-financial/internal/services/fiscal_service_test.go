package services

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	"github.com/oginoino/toca/toca-financial/internal/providers"
)

// fiscalRepoStub é um FiscalRepository de teste. GetDimobByYear devolve um
// report configurável; SaveDimob/UpdateDimob capturam o último argumento
// para asserção. O resto é no-op — BuildDimobFile e GenerateDimob não
// exercitam os demais métodos.
type fiscalRepoStub struct {
	dimobByYear  *fiscal.DimobReport
	createdDimob *fiscal.DimobReport
	savedDimob   *fiscal.DimobReport
	updatedDimob *fiscal.DimobReport

	createdNfse        *fiscal.Nfse
	savedNfse          *fiscal.Nfse
	listNfseStatus     string
	listNfseMonth      string
	reportByID         *fiscal.ReportHistory
	savedReport        *fiscal.ReportHistory
	reportLookupTenant string
	reportLookupID     string

	existingInformes []*fiscal.Informe
	createdInformes  []*fiscal.Informe
	updatedInformes  []*fiscal.Informe

	// countChargesErr injeta falha de agregação por tipo ("RENT"/"SALE").
	// countChargesByType devolve contagem/valor por tipo.
	countChargesErr    map[string]error
	countChargesByType map[string]struct {
		count  int
		amount float64
	}
}

func (f *fiscalRepoStub) CreateDimob(ctx context.Context, d *fiscal.DimobReport) error {
	f.createdDimob = d
	return nil
}
func (f *fiscalRepoStub) GetDimobByID(ctx context.Context, tenantID, id string) (*fiscal.DimobReport, error) {
	return nil, nil
}
func (f *fiscalRepoStub) ListDimob(ctx context.Context, tenantID string) ([]*fiscal.DimobReport, error) {
	return nil, nil
}
func (f *fiscalRepoStub) GetDimobByYear(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error) {
	return f.dimobByYear, nil
}
func (f *fiscalRepoStub) UpdateDimob(ctx context.Context, d *fiscal.DimobReport) error {
	f.updatedDimob = d
	return nil
}
func (f *fiscalRepoStub) SaveDimob(ctx context.Context, d *fiscal.DimobReport) error {
	f.savedDimob = d
	return nil
}
func (f *fiscalRepoStub) CreateNfse(ctx context.Context, n *fiscal.Nfse) error {
	f.createdNfse = n
	return nil
}
func (f *fiscalRepoStub) SaveNfse(ctx context.Context, n *fiscal.Nfse) error {
	f.savedNfse = n
	return nil
}
func (f *fiscalRepoStub) ListNfse(ctx context.Context, tenantID, status, referenceMonth string, limit, offset int64) ([]*fiscal.Nfse, int64, error) {
	f.listNfseStatus = status
	f.listNfseMonth = referenceMonth
	return nil, 0, nil
}
func (f *fiscalRepoStub) CreateInforme(ctx context.Context, i *fiscal.Informe) error {
	f.createdInformes = append(f.createdInformes, i)
	return nil
}
func (f *fiscalRepoStub) UpdateInforme(ctx context.Context, i *fiscal.Informe) error {
	f.updatedInformes = append(f.updatedInformes, i)
	return nil
}
func (f *fiscalRepoStub) SaveInforme(ctx context.Context, i *fiscal.Informe) error { return nil }
func (f *fiscalRepoStub) ListInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	return f.existingInformes, nil
}
func (f *fiscalRepoStub) GetInformeByID(ctx context.Context, tenantID, id string) (*fiscal.Informe, error) {
	for _, inf := range f.existingInformes {
		if inf.ID == id {
			return inf, nil
		}
	}
	return nil, nil
}
func (f *fiscalRepoStub) ListDeadlines(ctx context.Context, tenantID string) ([]*fiscal.FiscalDeadline, error) {
	return nil, nil
}
func (f *fiscalRepoStub) GetCalendar(ctx context.Context, tenantID string, year int) ([]*fiscal.FiscalDeadline, error) {
	return nil, nil
}
func (f *fiscalRepoStub) AddReportHistory(ctx context.Context, h *fiscal.ReportHistory) error {
	return nil
}
func (f *fiscalRepoStub) SaveReport(ctx context.Context, h *fiscal.ReportHistory) error {
	f.savedReport = h
	return nil
}
func (f *fiscalRepoStub) ListReportHistory(ctx context.Context, tenantID string, limit, offset int64) ([]*fiscal.ReportHistory, int64, error) {
	return nil, 0, nil
}
func (f *fiscalRepoStub) GetReportByID(ctx context.Context, tenantID, id string) (*fiscal.ReportHistory, error) {
	f.reportLookupTenant = tenantID
	f.reportLookupID = id
	return f.reportByID, nil
}
func (f *fiscalRepoStub) CountChargesByYear(ctx context.Context, tenantID string, year int, t string) (int, float64, error) {
	// Injeção de falha por tipo: sem isso o caminho de erro de
	// GetDimobStatus/GenerateDimob é inalcançável em teste.
	if err, ok := f.countChargesErr[t]; ok && err != nil {
		return 0, 0, err
	}
	if agg, ok := f.countChargesByType[t]; ok {
		return agg.count, agg.amount, nil
	}
	return 0, 0, nil
}

// transferListerStub devolve repasses pré-carregados por mês de referência
// ("YYYY-MM"), respeitando limit/offset para exercitar a paginação de
// listTransfersForMonth.
type transferListerStub struct {
	byMonth map[string][]*transfer.OwnerTransfer
}

func (s *transferListerStub) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	all := s.byMonth[referenceMonth]
	total := int64(len(all))
	if offset >= total {
		return nil, total, nil
	}
	end := offset + limit
	if end > total {
		end = total
	}
	return all[offset:end], total, nil
}

func newDimobReportWithDeclarante(year int) *fiscal.DimobReport {
	r := fiscal.NewDimobReport("tenant-1", year)
	r.DeclaranteCNPJ = "11.222.333/0001-81"
	r.DeclaranteNome = "Imobiliária Modelo Ltda"
	r.Status = fiscal.DimobStatusReady
	return r
}

func TestIssueNfse_PersistsNewDocumentViaCreate(t *testing.T) {
	repo := &fiscalRepoStub{}
	svc := NewFiscalService(repo)

	got, err := svc.IssueNfse(
		context.Background(),
		"tenant-1",
		"2026-07",
		"recipient-1",
		1250.50,
		"Intermediação imobiliária",
	)
	if err != nil {
		t.Fatalf("IssueNfse: %v", err)
	}
	if repo.createdNfse == nil {
		t.Fatal("new NFS-e must be persisted with CreateNfse")
	}
	if repo.savedNfse != nil {
		t.Fatal("new NFS-e must not use the update-only SaveNfse path")
	}
	if got != repo.createdNfse {
		t.Fatal("service must return the persisted NFS-e instance")
	}
	if got.Status != fiscal.NfseStatusIssued {
		t.Fatalf("status = %q, want %q", got.Status, fiscal.NfseStatusIssued)
	}
}

func TestListNfse_MapsStatusAndReferenceMonthToRepository(t *testing.T) {
	repo := &fiscalRepoStub{}
	svc := NewFiscalService(repo)

	if _, _, err := svc.ListNfse(context.Background(), "tenant-1", "2026-07", "ISSUED", 20, 0); err != nil {
		t.Fatalf("ListNfse: %v", err)
	}
	if repo.listNfseStatus != "ISSUED" {
		t.Fatalf("repository status = %q, want ISSUED", repo.listNfseStatus)
	}
	if repo.listNfseMonth != "2026-07" {
		t.Fatalf("repository reference month = %q, want 2026-07", repo.listNfseMonth)
	}
}

func TestGetReportByID_PropagatesTenantScope(t *testing.T) {
	report := fiscal.NewReportHistory("tenant-1", "DIMOB", "DIMOB 2025", "")
	repo := &fiscalRepoStub{reportByID: report}
	svc := NewFiscalService(repo)

	got, err := svc.GetReportByID(context.Background(), "tenant-1", report.ID)
	if err != nil {
		t.Fatalf("GetReportByID: %v", err)
	}
	if got != report {
		t.Fatal("service must return the repository report")
	}
	if repo.reportLookupTenant != "tenant-1" {
		t.Fatalf("repository tenant = %q, want tenant-1", repo.reportLookupTenant)
	}
	if repo.reportLookupID != report.ID {
		t.Fatalf("repository report id = %q, want %q", repo.reportLookupID, report.ID)
	}
}

func TestBuildDimobFile_Success(t *testing.T) {
	repo := &fiscalRepoStub{dimobByYear: newDimobReportWithDeclarante(2025)}
	transfers := &transferListerStub{byMonth: map[string][]*transfer.OwnerTransfer{
		"2025-01": {{ContractID: "ctr-1", GrossRent: 1500, AdminFeeAmount: 150, Status: transfer.StatusProcessed}},
		"2025-02": {{ContractID: "ctr-1", GrossRent: 1500, AdminFeeAmount: 150, Status: transfer.StatusProcessed}},
	}}
	svc := NewFiscalService(repo).WithTransferLister(transfers)

	filename, content, err := svc.BuildDimobFile(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("BuildDimobFile: %v", err)
	}
	if filename != "dimob-2025.txt" {
		t.Errorf("filename = %q, want dimob-2025.txt", filename)
	}
	lines := strings.Split(strings.TrimRight(content, "\r\n"), "\r\n")
	if len(lines) != 3 { // R01 + 1×R02 + T9
		t.Fatalf("esperava 3 linhas, veio %d: %q", len(lines), lines)
	}
	if lines[0] != "R01|11222333000181|IMOBILIÁRIA MODELO LTDA|2025|N|" {
		t.Errorf("R01 inesperado: %q", lines[0])
	}
	if !strings.HasPrefix(lines[1], "R02|LOCACAO|") {
		t.Errorf("linha 1 deveria ser R02 de locação: %q", lines[1])
	}
	// Jan e fev = 1500,00; comissão 300,00; total 3000,00.
	if strings.Count(lines[1], "1500,00") != 2 {
		t.Errorf("esperava 2 meses com 1500,00: %q", lines[1])
	}
	if !strings.HasSuffix(lines[1], "|300,00|3000,00|") {
		t.Errorf("R02 deveria terminar em comissão|total: %q", lines[1])
	}
	if lines[2] != "T9|1|" {
		t.Errorf("T9 = %q, want T9|1|", lines[2])
	}
}

func TestBuildDimobFile_NoReport(t *testing.T) {
	repo := &fiscalRepoStub{dimobByYear: nil}
	svc := NewFiscalService(repo).WithTransferLister(&transferListerStub{})
	if _, _, err := svc.BuildDimobFile(context.Background(), "tenant-1", 2025); !errors.Is(err, ErrDimobNotReady) {
		t.Errorf("esperava ErrDimobNotReady para DIMOB não gerada, veio %v", err)
	}
}

func TestBuildDimobFile_MissingCNPJ(t *testing.T) {
	r := fiscal.NewDimobReport("tenant-1", 2025)
	r.DeclaranteNome = "Imobiliária Modelo Ltda" // sem CNPJ
	repo := &fiscalRepoStub{dimobByYear: r}
	svc := NewFiscalService(repo).WithTransferLister(&transferListerStub{})
	if _, _, err := svc.BuildDimobFile(context.Background(), "tenant-1", 2025); !errors.Is(err, ErrDimobNotReady) {
		t.Errorf("esperava ErrDimobNotReady para DIMOB sem CNPJ, veio %v", err)
	}
}

func TestBuildDimobFile_NoTransferLister(t *testing.T) {
	repo := &fiscalRepoStub{dimobByYear: newDimobReportWithDeclarante(2025)}
	svc := NewFiscalService(repo) // sem WithTransferLister
	_, _, err := svc.BuildDimobFile(context.Background(), "tenant-1", 2025)
	if err == nil {
		t.Fatal("esperava erro quando o transferLister é nil")
	}
	if errors.Is(err, ErrDimobNotReady) {
		t.Errorf("transferLister nil é erro de configuração (500), não ErrDimobNotReady: %v", err)
	}
}

func TestBuildDimobFile_SkipsCancelled(t *testing.T) {
	repo := &fiscalRepoStub{dimobByYear: newDimobReportWithDeclarante(2025)}
	transfers := &transferListerStub{byMonth: map[string][]*transfer.OwnerTransfer{
		"2025-03": {
			{ContractID: "ctr-A", GrossRent: 2000, AdminFeeAmount: 200, Status: transfer.StatusProcessed},
			{ContractID: "ctr-B", GrossRent: 999, AdminFeeAmount: 99, Status: transfer.StatusCancelled},
		},
	}}
	svc := NewFiscalService(repo).WithTransferLister(transfers)
	_, content, err := svc.BuildDimobFile(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("BuildDimobFile: %v", err)
	}
	lines := strings.Split(strings.TrimRight(content, "\r\n"), "\r\n")
	if len(lines) != 3 { // só ctr-A: R01 + 1×R02 + T9
		t.Fatalf("repasse cancelado deveria ser ignorado, linhas = %d: %q", len(lines), lines)
	}
	if lines[len(lines)-1] != "T9|1|" {
		t.Errorf("T9 = %q, want T9|1|", lines[len(lines)-1])
	}
	if strings.Contains(content, "999,00") {
		t.Error("repasse cancelado não deveria aparecer no TXT")
	}
}

func TestBuildDimobFile_MultipleContracts(t *testing.T) {
	repo := &fiscalRepoStub{dimobByYear: newDimobReportWithDeclarante(2025)}
	transfers := &transferListerStub{byMonth: map[string][]*transfer.OwnerTransfer{
		"2025-06": {
			{ContractID: "ctr-2", GrossRent: 1000, AdminFeeAmount: 100, Status: transfer.StatusProcessed},
			{ContractID: "ctr-1", GrossRent: 3000, AdminFeeAmount: 300, Status: transfer.StatusApproved},
		},
	}}
	svc := NewFiscalService(repo).WithTransferLister(transfers)
	_, content, err := svc.BuildDimobFile(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("BuildDimobFile: %v", err)
	}
	lines := strings.Split(strings.TrimRight(content, "\r\n"), "\r\n")
	if len(lines) != 4 { // R01 + 2×R02 + T9
		t.Fatalf("esperava 4 linhas, veio %d: %q", len(lines), lines)
	}
	if lines[3] != "T9|2|" {
		t.Errorf("T9 = %q, want T9|2|", lines[3])
	}
}

func TestGenerateDimob_StoresDeclarante(t *testing.T) {
	repo := &fiscalRepoStub{} // sem report existente → cria um novo
	svc := NewFiscalService(repo)
	report, err := svc.GenerateDimob(context.Background(), "tenant-1", 2025, "11.222.333/0001-81", "Imobiliária Modelo Ltda")
	if err != nil {
		t.Fatalf("GenerateDimob: %v", err)
	}
	if report.DeclaranteCNPJ != "11.222.333/0001-81" {
		t.Errorf("DeclaranteCNPJ = %q", report.DeclaranteCNPJ)
	}
	if repo.createdDimob == nil || repo.createdDimob.DeclaranteNome != "Imobiliária Modelo Ltda" {
		t.Error("declarante não foi persistida via CreateDimob")
	}
}

func TestGenerateDimob_RegenPreservesDeclarante(t *testing.T) {
	existing := newDimobReportWithDeclarante(2025) // já tem CNPJ + nome
	repo := &fiscalRepoStub{dimobByYear: existing}
	svc := NewFiscalService(repo)
	report, err := svc.GenerateDimob(context.Background(), "tenant-1", 2025, "", "")
	if err != nil {
		t.Fatalf("GenerateDimob: %v", err)
	}
	if report.DeclaranteCNPJ != "11.222.333/0001-81" {
		t.Errorf("regerar sem CNPJ deveria preservar o existente, veio %q", report.DeclaranteCNPJ)
	}
}

func TestGenerateDimob_NewReportPersistsViaCreate(t *testing.T) {
	// Regressão: relatório novo precisa ser INSERT (CreateDimob). Antes
	// o caminho usava SaveDimob — que é UPDATE e não persiste linha nova.
	repo := &fiscalRepoStub{} // sem report existente
	svc := NewFiscalService(repo)
	if _, err := svc.GenerateDimob(context.Background(), "tenant-1", 2025, "11.222.333/0001-81", "Imob"); err != nil {
		t.Fatalf("GenerateDimob: %v", err)
	}
	if repo.createdDimob == nil {
		t.Error("relatório novo deveria ser persistido via CreateDimob")
	}
	if repo.updatedDimob != nil {
		t.Error("relatório novo não deveria chamar UpdateDimob")
	}
}

// ── FIN-02: falha de agregação não pode virar DIMOB vazia publicada como pronta ──

func TestGenerateDimob_RentalAggregationFailureAborts(t *testing.T) {
	repo := &fiscalRepoStub{
		countChargesErr: map[string]error{"RENT": errors.New("postgres indisponível")},
	}
	svc := NewFiscalService(repo)

	report, err := svc.GenerateDimob(context.Background(), "tenant-1", 2025, "11.222.333/0001-81", "Imob")
	if err == nil {
		t.Fatal("falha ao contar locação deveria interromper a geração")
	}
	if report != nil {
		t.Errorf("nenhum relatório deveria ser devolvido, veio %+v", report)
	}
	if repo.createdDimob != nil {
		t.Error("nada pode ser persistido quando a agregação falha")
	}
	if repo.updatedDimob != nil {
		t.Error("nada pode ser atualizado quando a agregação falha")
	}
}

func TestGenerateDimob_SaleAggregationFailureAborts(t *testing.T) {
	repo := &fiscalRepoStub{
		countChargesErr: map[string]error{"SALE": errors.New("timeout")},
	}
	svc := NewFiscalService(repo)

	if _, err := svc.GenerateDimob(context.Background(), "tenant-1", 2025, "11.222.333/0001-81", "Imob"); err == nil {
		t.Fatal("falha ao contar venda deveria interromper a geração")
	}
	if repo.createdDimob != nil {
		t.Error("nada pode ser persistido quando a agregação falha")
	}
}

func TestGenerateDimob_AggregationFailureDoesNotOverwriteExisting(t *testing.T) {
	// Regressão do defeito: a regeração sobrescrevia um relatório já pronto
	// com totais zerados e status READY quando a consulta falhava.
	existing := newDimobReportWithDeclarante(2025)
	existing.Status = fiscal.DimobStatusReady
	existing.TotalAmount = 987654.32
	repo := &fiscalRepoStub{
		dimobByYear:     existing,
		countChargesErr: map[string]error{"RENT": errors.New("postgres indisponível")},
	}
	svc := NewFiscalService(repo)

	if _, err := svc.GenerateDimob(context.Background(), "tenant-1", 2025, "", ""); err == nil {
		t.Fatal("falha de agregação deveria interromper a regeração")
	}
	if repo.updatedDimob != nil {
		t.Error("relatório existente não pode ser sobrescrito com totais incompletos")
	}
	if existing.TotalAmount != 987654.32 {
		t.Errorf("total existente foi corrompido: %v", existing.TotalAmount)
	}
}

func TestGetDimobStatus_AggregationFailureReturnsError(t *testing.T) {
	// Sem relatório persistido o status é sintetizado das agregações. Falha
	// ali devolvia 200 com total zerado, indistinguível de "sem operações".
	repo := &fiscalRepoStub{
		countChargesErr: map[string]error{"SALE": errors.New("postgres indisponível")},
	}
	svc := NewFiscalService(repo)

	report, err := svc.GetDimobStatus(context.Background(), "tenant-1", 2025)
	if err == nil {
		t.Fatal("falha de agregação deveria ser propagada, não devolver total zerado")
	}
	if report != nil {
		t.Errorf("nenhum relatório deveria ser devolvido, veio %+v", report)
	}
}

func TestDimobAggregates_SumsRentalsAndSales(t *testing.T) {
	repo := &fiscalRepoStub{
		countChargesByType: map[string]struct {
			count  int
			amount float64
		}{
			"RENT": {count: 3, amount: 1000.50},
			"SALE": {count: 1, amount: 250000},
		},
	}
	svc := NewFiscalService(repo)

	report, err := svc.GetDimobStatus(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("GetDimobStatus: %v", err)
	}
	if report.TotalRentals != 3 || report.TotalSales != 1 {
		t.Errorf("contagens = %d/%d, want 3/1", report.TotalRentals, report.TotalSales)
	}
	if report.TotalAmount != 251000.50 {
		t.Errorf("TotalAmount = %v, want 251000.50", report.TotalAmount)
	}
}

func TestGenerateInformes_AggregatesByOwner(t *testing.T) {
	repo := &fiscalRepoStub{}
	transfers := &transferListerStub{byMonth: map[string][]*transfer.OwnerTransfer{
		"2025-01": {
			{OwnerID: "owner-1", GrossRent: 1000, AdminFeeAmount: 100, NetAmount: 900, Status: transfer.StatusProcessed},
			{OwnerID: "owner-2", GrossRent: 2000, AdminFeeAmount: 200, NetAmount: 1800, Status: transfer.StatusProcessed},
		},
		"2025-02": {
			{OwnerID: "owner-1", GrossRent: 1000, AdminFeeAmount: 100, NetAmount: 900, Status: transfer.StatusApproved},
		},
	}}
	svc := NewFiscalService(repo).WithTransferLister(transfers)

	informes, err := svc.GenerateInformes(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("GenerateInformes: %v", err)
	}
	if len(informes) != 2 {
		t.Fatalf("esperava 2 informes (um por owner), veio %d", len(informes))
	}
	// Saída ordenada por owner ID: owner-1 vem antes de owner-2.
	o1 := informes[0]
	if o1.OwnerID != "owner-1" {
		t.Fatalf("informe[0] owner = %q, want owner-1", o1.OwnerID)
	}
	if o1.TotalGross != 2000 || o1.TotalAdminFee != 200 || o1.TotalNet != 1800 {
		t.Errorf("owner-1 agregado errado: gross=%v fee=%v net=%v", o1.TotalGross, o1.TotalAdminFee, o1.TotalNet)
	}
	if informes[1].OwnerID != "owner-2" || informes[1].TotalGross != 2000 {
		t.Errorf("owner-2 agregado errado: owner=%q gross=%v", informes[1].OwnerID, informes[1].TotalGross)
	}
	if len(repo.createdInformes) != 2 {
		t.Errorf("esperava 2 informes criados via CreateInforme, veio %d", len(repo.createdInformes))
	}
	for _, inf := range informes {
		if inf.Status != fiscal.InformeStatusReady {
			t.Errorf("informe %s status = %q, want READY", inf.OwnerID, inf.Status)
		}
	}
}

func TestGenerateInformes_SkipsCancelled(t *testing.T) {
	repo := &fiscalRepoStub{}
	transfers := &transferListerStub{byMonth: map[string][]*transfer.OwnerTransfer{
		"2025-05": {
			{OwnerID: "owner-1", GrossRent: 1000, AdminFeeAmount: 100, NetAmount: 900, Status: transfer.StatusProcessed},
			{OwnerID: "owner-1", GrossRent: 5000, AdminFeeAmount: 500, NetAmount: 4500, Status: transfer.StatusCancelled},
		},
	}}
	svc := NewFiscalService(repo).WithTransferLister(transfers)

	informes, err := svc.GenerateInformes(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("GenerateInformes: %v", err)
	}
	if len(informes) != 1 {
		t.Fatalf("esperava 1 informe, veio %d", len(informes))
	}
	if informes[0].TotalGross != 1000 {
		t.Errorf("repasse cancelado deveria ser ignorado, gross = %v want 1000", informes[0].TotalGross)
	}
}

func TestGenerateInformes_RegenUpdatesExisting(t *testing.T) {
	// owner-1 já tem informe no ano — regerar atualiza, não duplica.
	prior := fiscal.NewInforme("tenant-1", 2025, "owner-1", "Maria", 1, 1, 1, 1)
	repo := &fiscalRepoStub{existingInformes: []*fiscal.Informe{prior}}
	transfers := &transferListerStub{byMonth: map[string][]*transfer.OwnerTransfer{
		"2025-07": {
			{OwnerID: "owner-1", GrossRent: 3000, AdminFeeAmount: 300, NetAmount: 2700, Status: transfer.StatusProcessed},
		},
	}}
	svc := NewFiscalService(repo).WithTransferLister(transfers)

	informes, err := svc.GenerateInformes(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("GenerateInformes: %v", err)
	}
	if len(informes) != 1 {
		t.Fatalf("esperava 1 informe, veio %d", len(informes))
	}
	if informes[0].ID != prior.ID {
		t.Errorf("regerar deveria reaproveitar o informe existente (id %s), veio %s", prior.ID, informes[0].ID)
	}
	if informes[0].TotalGross != 3000 {
		t.Errorf("informe existente não foi reagregado: gross = %v", informes[0].TotalGross)
	}
	if len(repo.updatedInformes) != 1 {
		t.Errorf("esperava 1 UpdateInforme, veio %d", len(repo.updatedInformes))
	}
	if len(repo.createdInformes) != 0 {
		t.Errorf("regerar não deveria criar informe novo, veio %d", len(repo.createdInformes))
	}
}

func TestGenerateInformes_NoTransferLister(t *testing.T) {
	svc := NewFiscalService(&fiscalRepoStub{}) // sem WithTransferLister
	if _, err := svc.GenerateInformes(context.Background(), "tenant-1", 2025); err == nil {
		t.Error("esperava erro quando o transferLister é nil")
	}
}

func TestGenerateInformes_NoTransfers(t *testing.T) {
	repo := &fiscalRepoStub{}
	svc := NewFiscalService(repo).WithTransferLister(&transferListerStub{})
	informes, err := svc.GenerateInformes(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("GenerateInformes: %v", err)
	}
	if len(informes) != 0 {
		t.Errorf("sem repasses não deveria gerar informes, veio %d", len(informes))
	}
}

func TestGenerateInformes_AggregatesIntermediation(t *testing.T) {
	// T-05: a linha de intermediação imobiliária do informe anual soma a
	// comissão retida do EconomicBreakdown (centavos) dos repasses do ano.
	repo := &fiscalRepoStub{}
	transfers := &transferListerStub{byMonth: map[string][]*transfer.OwnerTransfer{
		"2025-03": {
			{
				OwnerID: "owner-1", GrossRent: 3000, AdminFeeAmount: 300, NetAmount: 2200,
				Status: transfer.StatusProcessed,
				EconomicBreakdown: &transfer.EconomicBreakdown{
					IntermediationRevenueCents: 50000, // R$ 500,00
				},
			},
		},
		"2025-08": {
			{
				OwnerID: "owner-1", GrossRent: 2000, AdminFeeAmount: 200, NetAmount: 1750,
				Status: transfer.StatusProcessed,
				EconomicBreakdown: &transfer.EconomicBreakdown{
					IntermediationRevenueCents: 5000, // R$ 50,00
				},
			},
		},
	}}
	svc := NewFiscalService(repo).WithTransferLister(transfers)

	informes, err := svc.GenerateInformes(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("GenerateInformes: %v", err)
	}
	if len(informes) != 1 {
		t.Fatalf("esperava 1 informe, veio %d", len(informes))
	}
	if informes[0].TotalIntermediation != 550 {
		t.Errorf("intermediação agregada = %v, want 550", informes[0].TotalIntermediation)
	}
	if informes[0].TotalNet != 3950 {
		t.Errorf("net = %v, want 3950", informes[0].TotalNet)
	}
}

func TestGenerateInformes_IntermediationWithoutBreakdownIsZero(t *testing.T) {
	// Repasses legados sem EconomicBreakdown não inventam intermediação.
	repo := &fiscalRepoStub{}
	transfers := &transferListerStub{byMonth: map[string][]*transfer.OwnerTransfer{
		"2025-05": {
			{OwnerID: "owner-1", GrossRent: 1000, AdminFeeAmount: 100, NetAmount: 900, Status: transfer.StatusProcessed},
		},
	}}
	svc := NewFiscalService(repo).WithTransferLister(transfers)

	informes, err := svc.GenerateInformes(context.Background(), "tenant-1", 2025)
	if err != nil {
		t.Fatalf("GenerateInformes: %v", err)
	}
	if len(informes) != 1 {
		t.Fatalf("esperava 1 informe, veio %d", len(informes))
	}
	if informes[0].TotalIntermediation != 0 {
		t.Errorf("sem breakdown a intermediação deveria ser 0, veio %v", informes[0].TotalIntermediation)
	}
}

func TestIssueNfse_WithSandboxProviderFillsAuthorityReceipt(t *testing.T) {
	repo := &fiscalRepoStub{}
	svc := NewFiscalService(repo).WithNfseProvider(providers.NewSandboxNfseProvider())

	got, err := svc.IssueNfse(
		context.Background(), "tenant-1", "2026-07", "recipient-1", 1250.50,
		"Intermediação imobiliária",
	)
	if err != nil {
		t.Fatalf("IssueNfse: %v", err)
	}
	if repo.createdNfse == nil || repo.savedNfse == nil {
		t.Fatal("fluxo com provedor deve criar (rascunho) e salvar (recibo)")
	}
	if got.Status != fiscal.NfseStatusIssued {
		t.Fatalf("status = %q, want ISSUED", got.Status)
	}
	if got.Number == "" || got.PDFURL == "" || got.XMLURL == "" {
		t.Fatalf("recibo de autoridade não preenchido: %+v", got)
	}
}

func TestIssueNfse_ProviderFailureMarksErrorAndWrapsTypedError(t *testing.T) {
	repo := &fiscalRepoStub{}
	sandbox := providers.NewSandboxNfseProvider()
	sandbox.FailWith = providers.ErrNfseProviderUnavailable
	svc := NewFiscalService(repo).WithNfseProvider(sandbox)

	got, err := svc.IssueNfse(
		context.Background(), "tenant-1", "2026-07", "recipient-1", 100,
		"Intermediação",
	)
	if err == nil {
		t.Fatal("esperava erro do provedor")
	}
	if !errors.Is(err, providers.ErrNfseProviderUnavailable) {
		t.Fatalf("err = %v, want wrap de ErrNfseProviderUnavailable", err)
	}
	if got == nil || got.Status != fiscal.NfseStatusError {
		t.Fatalf("nota deveria ficar ERROR, veio %+v", got)
	}
	if repo.savedNfse == nil || repo.savedNfse.Status != fiscal.NfseStatusError {
		t.Fatal("estado ERROR não foi persistido")
	}
}

func TestGenerateDimob_HistoryCarriesFileURL(t *testing.T) {
	repo := &fiscalRepoStub{}
	svc := NewFiscalService(repo).WithTransferLister(&transferListerStub{})

	if _, err := svc.GenerateDimob(context.Background(), "tenant-1", 2025, "12345678000199", "Imobiliária Teste"); err != nil {
		t.Fatalf("GenerateDimob: %v", err)
	}
	if repo.savedReport == nil {
		t.Fatal("histórico do relatório não foi salvo")
	}
	if repo.savedReport.FileURL != "/api/v1/fiscal/dimob/2025/file" {
		t.Fatalf("file_url = %q, want /api/v1/fiscal/dimob/2025/file", repo.savedReport.FileURL)
	}
}

func TestIssueNfse_HistoryCarriesDanfeURL(t *testing.T) {
	repo := &fiscalRepoStub{}
	svc := NewFiscalService(repo).WithNfseProvider(providers.NewSandboxNfseProvider())

	got, err := svc.IssueNfse(context.Background(), "tenant-1", "2026-07", "recipient-1", 100, "Intermediação")
	if err != nil {
		t.Fatalf("IssueNfse: %v", err)
	}
	if repo.savedReport == nil {
		t.Fatal("histórico da NFS-e não foi salvo")
	}
	if repo.savedReport.FileURL != got.PDFURL || repo.savedReport.FileURL == "" {
		t.Fatalf("file_url do histórico = %q, danfe da nota = %q", repo.savedReport.FileURL, got.PDFURL)
	}
}
