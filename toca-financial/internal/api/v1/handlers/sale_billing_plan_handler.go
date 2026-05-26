package handlers

import (
	"math"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

type SaleBillingPlanHandler struct {
	service *service.SaleBillingPlanService
}

func NewSaleBillingPlanHandler(s *service.SaleBillingPlanService) *SaleBillingPlanHandler {
	return &SaleBillingPlanHandler{service: s}
}

// CreateSaleBillingPlanRequest is the JSON body of POST
// /sale-billing-plans/contracts/:id. Amount fields are in BRL (float64);
// the handler converts to cents internally so the domain stays integer.
//
// The composite legs (dacao, troca, saldo) are optional. Any leg with
// amount 0 is treated as "not used". When saldo_amount > 0 the operator
// must also provide saldo_due_date (a saldo charge needs a deterministic
// vencimento).
type CreateSaleBillingPlanRequest struct {
	DealID                 string     `json:"deal_id"`
	BuyerPartyID           string     `json:"buyer_party_id"`
	OwnerID                string     `json:"owner_id"`
	PropertyID             string     `json:"property_id"`
	Mode                   string     `json:"mode" binding:"required,oneof=SINGLE INSTALLMENTS"`
	TotalAmount            float64    `json:"total_amount" binding:"required,gt=0"`
	DownPaymentAmount      float64    `json:"down_payment_amount"`
	InstallmentAmount      float64    `json:"installment_amount"`
	InstallmentCount       int        `json:"installment_count" binding:"required,min=1"`
	FirstDueDate           time.Time  `json:"first_due_date" binding:"required"`
	RecurrenceIntervalDays int        `json:"recurrence_interval_days"`
	// Composite legs
	DacaoAmount      float64    `json:"dacao_amount,omitempty"`
	DacaoDescription string     `json:"dacao_description,omitempty"`
	TrocaAmount      float64    `json:"troca_amount,omitempty"`
	TrocaDescription string     `json:"troca_description,omitempty"`
	SaldoAmount      float64    `json:"saldo_amount,omitempty"`
	SaldoDueDate     *time.Time `json:"saldo_due_date,omitempty"`
	SaldoDescription string     `json:"saldo_description,omitempty"`
}

func (h *SaleBillingPlanHandler) Create(c *gin.Context) {
	ctx := c.Request.Context()
	contractID := c.Param("id")
	if contractID == "" {
		response.ValidationError(c, "contract id is required")
		return
	}
	tenantID, err := context.GetTenantID(ctx)
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	var req CreateSaleBillingPlanRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	composite := sale_billing_plan.CompositeInput{
		DacaoAmountCents: int64(math.Round(req.DacaoAmount * 100)),
		DacaoDescription: req.DacaoDescription,
		TrocaAmountCents: int64(math.Round(req.TrocaAmount * 100)),
		TrocaDescription: req.TrocaDescription,
		SaldoAmountCents: int64(math.Round(req.SaldoAmount * 100)),
		SaldoDueDate:     req.SaldoDueDate,
		SaldoDescription: req.SaldoDescription,
	}
	plan, created, err := h.service.CreateAndGenerateCharges(
		ctx, tenantID, contractID, req.DealID, req.BuyerPartyID, req.OwnerID, req.PropertyID,
		sale_billing_plan.Mode(req.Mode),
		int64(math.Round(req.TotalAmount*100)),
		int64(math.Round(req.DownPaymentAmount*100)),
		int64(math.Round(req.InstallmentAmount*100)),
		req.InstallmentCount, req.FirstDueDate, req.RecurrenceIntervalDays,
		composite,
	)
	if err != nil {
		response.ValidationError(c, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"data":            plan,
		"charges_created": created,
	})
}

func (h *SaleBillingPlanHandler) GetByContract(c *gin.Context) {
	ctx := c.Request.Context()
	contractID := c.Param("id")
	tenantID, err := context.GetTenantID(ctx)
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	plan, err := h.service.GetByContractID(ctx, tenantID, contractID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	if plan == nil {
		response.NotFound(c, "sale billing plan not found")
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": plan})
}
