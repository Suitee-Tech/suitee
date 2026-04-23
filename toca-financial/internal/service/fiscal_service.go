package service

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
)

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
	SaveInforme(ctx context.Context, i *fiscal.Informe) error
	ListInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error)

	ListDeadlines(ctx context.Context, tenantID string) ([]*fiscal.FiscalDeadline, error)
	GetCalendar(ctx context.Context, tenantID string, year int) ([]*fiscal.FiscalDeadline, error)

	AddReportHistory(ctx context.Context, h *fiscal.ReportHistory) error
	SaveReport(ctx context.Context, h *fiscal.ReportHistory) error
	ListReportHistory(ctx context.Context, tenantID string, limit, offset int64) ([]*fiscal.ReportHistory, int64, error)
	GetReportByID(ctx context.Context, id string) (*fiscal.ReportHistory, error)

	CountChargesByYear(ctx context.Context, tenantID string, year int, t string) (int, float64, error)
}

type FiscalService struct {
	repo FiscalRepository
}

func NewFiscalService(repo FiscalRepository) *FiscalService {
	return &FiscalService{repo: repo}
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

// ── DIMOB ──

func (s *FiscalService) GetDimobStatus(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error) {
	report, err := s.repo.GetDimobByYear(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}
	if report == nil {
		// Return a pending report with aggregated data
		report = fiscal.NewDimobReport(tenantID, year)

		rentalCount, rentalAmount, _ := s.repo.CountChargesByYear(ctx, tenantID, year, "RENT")
		saleCount, saleAmount, _ := s.repo.CountChargesByYear(ctx, tenantID, year, "SALE")

		report.TotalRentals = rentalCount
		report.TotalSales = saleCount
		report.TotalAmount = rentalAmount + saleAmount
	}
	return report, nil
}

func (s *FiscalService) GenerateDimob(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error) {
	// Check if report already exists
	existing, err := s.repo.GetDimobByYear(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}

	rentalCount, rentalAmount, _ := s.repo.CountChargesByYear(ctx, tenantID, year, "RENT")
	saleCount, saleAmount, _ := s.repo.CountChargesByYear(ctx, tenantID, year, "SALE")

	if existing != nil {
		existing.Status = fiscal.DimobStatusGenerating
		existing.TotalRentals = rentalCount
		existing.TotalSales = saleCount
		existing.TotalAmount = rentalAmount + saleAmount
		now := time.Now()
		existing.GeneratedAt = &now
		existing.Status = fiscal.DimobStatusReady
		if err := s.repo.UpdateDimob(ctx, existing); err != nil {
			return nil, err
		}

		// Save to report history
		history := fiscal.NewReportHistory(tenantID, "DIMOB", fmt.Sprintf("DIMOB %d", year), "")
		_ = s.repo.SaveReport(ctx, history)

		return existing, nil
	}

	report := fiscal.NewDimobReport(tenantID, year)
	report.TotalRentals = rentalCount
	report.TotalSales = saleCount
	report.TotalAmount = rentalAmount + saleAmount
	now := time.Now()
	report.GeneratedAt = &now
	report.Status = fiscal.DimobStatusReady

	if err := s.repo.SaveDimob(ctx, report); err != nil {
		return nil, err
	}

	// Save to report history
	history := fiscal.NewReportHistory(tenantID, "DIMOB", fmt.Sprintf("DIMOB %d", year), "")
	_ = s.repo.SaveReport(ctx, history)

	return report, nil
}

// ── NFS-e ──

func (s *FiscalService) ListNfse(ctx context.Context, tenantID, month, status string, limit, offset int64) ([]*fiscal.Nfse, int64, error) {
	if limit <= 0 {
		limit = 20
	}
	return s.repo.ListNfse(ctx, tenantID, month, status, limit, offset)
}

func (s *FiscalService) IssueNfse(ctx context.Context, tenantID, referenceMonth, recipientID string, amount float64, serviceDescription string) (*fiscal.Nfse, error) {
	nfse := fiscal.NewNfse(tenantID, referenceMonth, recipientID, amount, serviceDescription)
	nfse.Status = fiscal.NfseStatusIssued

	if err := s.repo.SaveNfse(ctx, nfse); err != nil {
		return nil, err
	}

	// Save to report history
	history := fiscal.NewReportHistory(tenantID, "NFSE", fmt.Sprintf("NFS-e #%s - %s", nfse.Number, referenceMonth), "")
	_ = s.repo.SaveReport(ctx, history)

	return nfse, nil
}

// ── Informes ──

func (s *FiscalService) ListInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	return s.repo.ListInformes(ctx, tenantID, year)
}

func (s *FiscalService) GenerateInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	// In a real system, this would aggregate transfer data by owner
	// For now, create a placeholder informe based on existing data
	existing, err := s.repo.ListInformes(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}

	if len(existing) > 0 {
		// Update existing informes status
		for _, inf := range existing {
			now := time.Now()
			inf.GeneratedAt = &now
			inf.Status = fiscal.InformeStatusReady
		}
		return existing, nil
	}

	// Create a default informe entry indicating generation completed
	informe := fiscal.NewInforme(tenantID, year, "", "Todos os proprietários", 0, 0, 0)
	now := time.Now()
	informe.GeneratedAt = &now
	informe.Status = fiscal.InformeStatusReady

	if err := s.repo.SaveInforme(ctx, informe); err != nil {
		return nil, err
	}

	// Save to report history
	history := fiscal.NewReportHistory(tenantID, "INFORME", fmt.Sprintf("Informes de Rendimentos %d", year), "")
	_ = s.repo.SaveReport(ctx, history)

	return []*fiscal.Informe{informe}, nil
}

// ── Report History ──

func (s *FiscalService) ListReports(ctx context.Context, tenantID string, limit, offset int64) ([]*fiscal.ReportHistory, int64, error) {
	if limit <= 0 {
		limit = 20
	}
	return s.repo.ListReportHistory(ctx, tenantID, limit, offset)
}

func (s *FiscalService) GetReportByID(ctx context.Context, id string) (*fiscal.ReportHistory, error) {
	return s.repo.GetReportByID(ctx, id)
}
