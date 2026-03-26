package service

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"github.com/oginoino/toca/toca-financial/internal/repository/mongodb"
)

type FiscalService struct {
	repo *mongodb.FiscalRepository
}

func NewFiscalService(repo *mongodb.FiscalRepository) *FiscalService {
	return &FiscalService{repo: repo}
}

// ── Calendar ──

func (s *FiscalService) GetCalendar(ctx context.Context, tenantID string, year int) ([]*fiscal.FiscalDeadline, error) {
	deadlines, err := s.repo.GetCalendar(ctx, tenantID, year)
	if err != nil {
		return nil, err
	}

	// If no deadlines exist yet, return the standard Brazilian fiscal deadlines for the year
	if len(deadlines) == 0 {
		if year == 0 {
			year = time.Now().Year()
		}
		deadlines = s.getDefaultDeadlines(tenantID, year)
	}

	return deadlines, nil
}

func (s *FiscalService) getDefaultDeadlines(tenantID string, year int) []*fiscal.FiscalDeadline {
	now := time.Now()
	deadlines := []*fiscal.FiscalDeadline{
		{
			ID:          fmt.Sprintf("dimob-%d", year),
			TenantID:    tenantID,
			Type:        "DIMOB",
			Title:       fmt.Sprintf("DIMOB %d", year),
			Description: fmt.Sprintf("Declaração de Informações sobre Atividades Imobiliárias - Ano-calendário %d", year),
			DueDate:     time.Date(year+1, 2, 28, 23, 59, 59, 0, time.UTC),
		},
		{
			ID:          fmt.Sprintf("informe-%d", year),
			TenantID:    tenantID,
			Type:        "INFORME",
			Title:       fmt.Sprintf("Informes de Rendimentos %d", year),
			Description: fmt.Sprintf("Informe de rendimentos dos proprietários - Ano-calendário %d", year),
			DueDate:     time.Date(year+1, 2, 28, 23, 59, 59, 0, time.UTC),
		},
	}

	// Add monthly NFS-e deadlines
	for month := time.January; month <= time.December; month++ {
		dueDate := time.Date(year, month+1, 15, 23, 59, 59, 0, time.UTC)
		if month == time.December {
			dueDate = time.Date(year+1, time.January, 15, 23, 59, 59, 0, time.UTC)
		}
		deadlines = append(deadlines, &fiscal.FiscalDeadline{
			ID:          fmt.Sprintf("nfse-%d-%02d", year, month),
			TenantID:    tenantID,
			Type:        "NFSE",
			Title:       fmt.Sprintf("NFS-e %s/%d", month.String()[:3], year),
			Description: fmt.Sprintf("Emissão de NFS-e referente a %s/%d", month.String(), year),
			DueDate:     dueDate,
		})
	}

	// Set statuses based on current date
	for _, d := range deadlines {
		switch {
		case d.DueDate.Before(now.AddDate(0, 0, -1)):
			d.Status = fiscal.DeadlineStatusOverdue
		case d.DueDate.Before(now.AddDate(0, 0, 15)):
			d.Status = fiscal.DeadlineStatusDueSoon
		default:
			d.Status = fiscal.DeadlineStatusUpcoming
		}
	}

	return deadlines
}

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
	return s.repo.ListReports(ctx, tenantID, limit, offset)
}

func (s *FiscalService) GetReportByID(ctx context.Context, id string) (*fiscal.ReportHistory, error) {
	return s.repo.GetReportByID(ctx, id)
}
