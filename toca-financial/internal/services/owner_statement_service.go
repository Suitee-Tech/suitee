package services

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

// OwnerStatementService agrega Transfer + breakdown do mês para um único
// proprietário (lead). O resultado é estável o suficiente para render em
// PDF (RenderMonthlyOwnerStatementPDF) ou em JSON (handler portal).
//
// Lê de transferRepo via Search com filter por owner_id + reference_month;
// não toca em transaction/charge porque o repasse já carrega gross/admin/
// deductions consolidados (vide transfer_service.calculateTransfer).
type OwnerStatementService struct {
	transferRepo transfer.RepositoryInterface
}

func NewOwnerStatementService(repo transfer.RepositoryInterface) *OwnerStatementService {
	return &OwnerStatementService{transferRepo: repo}
}

// MonthlyStatement é o agregado consumido pelo PDF renderer e pela
// resposta JSON do handler. Soma todos os Transfers do owner em um mês,
// preservando os Transfer individuais para a lista detalhada do PDF.
type MonthlyStatement struct {
	TenantID              string                    `json:"tenant_id"`
	OwnerLeadID           string                    `json:"owner_lead_id"`
	Year                  int                       `json:"year"`
	Month                 int                       `json:"month"`
	ReferenceMonth        string                    `json:"reference_month"`
	GrossRent             float64                   `json:"gross_rent"`
	AdminFeeAmount        float64                   `json:"admin_fee_amount"`
	MaintenanceDeductions float64                   `json:"maintenance_deductions"`
	OtherDeductions       float64                   `json:"other_deductions"`
	NetAmount             float64                   `json:"net_amount"`
	OwnerBalanceTotal     float64                   `json:"owner_balance_total"`
	ReservedAmount        float64                   `json:"reserved_amount"`
	BlockedAmount         float64                   `json:"blocked_amount"`
	AvailableAmount       float64                   `json:"available_amount"`
	BalanceCoveredCount   int                       `json:"balance_covered_count"`
	Transfers             []*transfer.OwnerTransfer `json:"transfers"`
	GeneratedAt           time.Time                 `json:"generated_at"`
}

// GenerateMonthly busca todos os Transfers do owner cujo reference_month
// bata com year/month e devolve o agregado. month 1-12; year >= 2020 por
// sanidade. Sem transfers no período → MonthlyStatement vazio (não erro).
func (s *OwnerStatementService) GenerateMonthly(ctx context.Context, tenantID, ownerLeadID string, year, month int) (*MonthlyStatement, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	if ownerLeadID == "" {
		return nil, errors.New("owner_lead_id is required")
	}
	if year < 2020 || year > 2100 {
		return nil, errors.New("year out of range")
	}
	if month < 1 || month > 12 {
		return nil, errors.New("month must be 1..12")
	}
	refMonth := fmt.Sprintf("%04d-%02d", year, month)
	transfers, _, err := s.transferRepo.Search(ctx, tenantID, transfer.SearchFilter{
		OwnerID:        ownerLeadID,
		ReferenceMonth: refMonth,
		Limit:          200, // 200 transfers de um único owner num mês é teto folgado
	})
	if err != nil {
		return nil, err
	}

	stmt := &MonthlyStatement{
		TenantID:       tenantID,
		OwnerLeadID:    ownerLeadID,
		Year:           year,
		Month:          month,
		ReferenceMonth: refMonth,
		Transfers:      transfers,
		GeneratedAt:    time.Now().UTC(),
	}
	for _, t := range transfers {
		stmt.GrossRent += t.GrossRent
		stmt.AdminFeeAmount += t.AdminFeeAmount
		stmt.MaintenanceDeductions += t.MaintenanceDeductions
		stmt.OtherDeductions += t.OtherDeductions
		stmt.NetAmount += t.NetAmount
		if t.OwnerBalance != nil {
			stmt.OwnerBalanceTotal += float64(t.OwnerBalance.TotalCents) / 100
			stmt.ReservedAmount += float64(t.OwnerBalance.ReservedCents) / 100
			stmt.BlockedAmount += float64(t.OwnerBalance.BlockedCents) / 100
			stmt.AvailableAmount += float64(t.OwnerBalance.AvailableCents()) / 100
			stmt.BalanceCoveredCount++
		}
	}
	return stmt, nil
}
