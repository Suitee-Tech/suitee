package clients

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/config"
)

type Charge struct {
	ID                     string     `json:"id"`
	Description            string     `json:"description"`
	ReferenceMonth         string     `json:"reference_month"`
	Amount                 float64    `json:"amount"`
	TotalAmount            float64    `json:"total_amount"`
	PaidAmount             *float64   `json:"paid_amount,omitempty"`
	RemainingAmountCents   int64      `json:"remaining_amount_cents,omitempty"`
	PaymentSource          string     `json:"payment_source,omitempty"`
	PaymentProvider        string     `json:"payment_provider,omitempty"`
	PSPReceiptURL          string     `json:"psp_receipt_url,omitempty"`
	DueDate                time.Time  `json:"due_date"`
	Status                 string     `json:"status"`
	PaymentURL             string     `json:"payment_url,omitempty"`
	PaymentExpiresAt       *time.Time `json:"payment_expires_at,omitempty"`
	StalePaymentLink       bool       `json:"stale_payment_link,omitempty"`
	PaymentLinkState       string     `json:"payment_link_state,omitempty"`
	EnabledMethods         []string   `json:"enabled_methods,omitempty"`
	AgencyName             string     `json:"agency_name,omitempty"`
	LinkReissueRequestedAt *time.Time `json:"link_reissue_requested_at,omitempty"`
	PaidAt                 *time.Time `json:"paid_at,omitempty"`
	LateFee                float64    `json:"late_fee"`
	Interest               float64    `json:"interest"`
	Discount               float64    `json:"discount"`
	DaysOverdue            int        `json:"days_overdue"`
}

// ErrFinancialTenantRequired é devolvido antes de sair da rede quando o chamador
// não informa o tenant.
//
// SECURITY (achado A3 da revisão de permissões de 2026-09-19): a rota interna do
// toca-financial resolve o tenant pela CREDENCIAL
// (`auth.ResolveTenantForInternalRequest`) e, para chamada de serviço, exige o
// valor explícito. Falhar aqui, com mensagem própria, evita o ciclo quebrado que
// existia: a chamada saía sem tenant, o serviço respondia 400 e o handler do
// portal traduzia QUALQUER erro em 403 — a tela Financeiro do cliente dizia
// "acesso negado" quando o defeito era o parâmetro ausente.
var ErrFinancialTenantRequired = errors.New("financial: tenant_id is required for internal calls")

type FinancialClient struct {
	BaseClient *BaseClient
}

func NewFinancialClient() *FinancialClient {
	return &FinancialClient{
		BaseClient: NewBaseClient(os.Getenv("FINANCIAL_SERVICE_URL")),
	}
}

// ListChargesByCustomer lists charges by dealID, customerAccountID and role.
//
// `tenantID` é o tenant do NEGÓCIO (o mesmo que o toca-deal já resolveu em
// `findMyDeal`), não um valor vindo do navegador: o serviço de destino o valida
// contra a credencial e recusa qualquer outro.
func (c *FinancialClient) ListChargesByCustomer(ctx context.Context, tenantID, dealID, accountID, role string) ([]*Charge, error) {
	return c.ListChargesByCustomerWithContract(ctx, tenantID, dealID, "", accountID, role)
}

// ListChargesByCustomerWithContract lists charges matching dealID (and optional contractID) for a customer.
func (c *FinancialClient) ListChargesByCustomerWithContract(ctx context.Context, tenantID, dealID, contractID, accountID, role string) ([]*Charge, error) {
	if strings.TrimSpace(tenantID) == "" {
		return nil, ErrFinancialTenantRequired
	}
	query := url.Values{"tenant_id": {tenantID}}
	if strings.TrimSpace(contractID) != "" {
		query.Set("contract_id", contractID)
	}
	if accountID != "" {
		query.Set("account_id", accountID)
	}
	if role != "" {
		query.Set("role", role)
	}
	return c.listCharges(ctx, "/api/v1/financial/internal/deals/"+url.PathEscape(dealID)+"/charges?"+query.Encode())
}

// ListChargesByDeal lists all charges for a deal (visão de operador, mesmo
// tenant do negócio).
func (c *FinancialClient) ListChargesByDeal(ctx context.Context, tenantID, dealID string) ([]*Charge, error) {
	if strings.TrimSpace(tenantID) == "" {
		return nil, ErrFinancialTenantRequired
	}
	query := url.Values{"tenant_id": {tenantID}}
	return c.listCharges(ctx, "/api/v1/financial/internal/deals/"+url.PathEscape(dealID)+"/charges?"+query.Encode())
}

// SalePlanReadiness é a resposta de GET
// /financial/internal/deals/:id/sale-plan-readiness. Active=false significa
// "nenhum draft ativo" (o operador ainda não configurou a forma de
// recebimento); Active=true traz o total congelado e o modo para o chamador
// conferir contra o valor do contrato.
type SalePlanReadiness struct {
	Active           bool   `json:"active"`
	TotalAmountCents int64  `json:"total_amount_cents"`
	Mode             string `json:"mode"`
}

// GetSalePlanReadiness consulta o estado do plano SALE pré-contrato de um
// negócio. Consumido pelo toca-deal (T-01) para recusar, no servidor,
// contratos de venda gerados/enviados sem forma de recebimento compatível —
// o mesmo guard que a esteira aplica no frontend.
func (c *FinancialClient) GetSalePlanReadiness(ctx context.Context, tenantID, dealID string) (*SalePlanReadiness, error) {
	if strings.TrimSpace(tenantID) == "" {
		return nil, ErrFinancialTenantRequired
	}
	query := url.Values{"tenant_id": {tenantID}}
	path := "/api/v1/financial/internal/deals/" + url.PathEscape(dealID) + "/sale-plan-readiness?" + query.Encode()

	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("financial service returned status: %d", resp.StatusCode)
	}

	var body struct {
		Data SalePlanReadiness `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return nil, err
	}
	return &body.Data, nil
}

func (c *FinancialClient) listCharges(ctx context.Context, path string) ([]*Charge, error) {
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("financial service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data []*Charge `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}

// PlanLimits defines maximum active resources included in a platform tier.
type PlanLimits struct {
	Leads      int `json:"leads"`
	Properties int `json:"properties"`
	Users      int `json:"users"`
}

// PlanSummary describes the commercial tier returned by toca-financial.
type PlanSummary struct {
	Tier        string     `json:"tier"`
	Name        string     `json:"name"`
	Cycle       string     `json:"cycle"`
	AmountCents int64      `json:"amount_cents"`
	Limits      PlanLimits `json:"limits"`
	Features    []string   `json:"features"`
}

// PlanAccess mirrors the internal entitlement payload exposed by toca-financial.
type PlanAccess struct {
	ControlEnabled      bool         `json:"access_control_enabled"`
	SubscriptionEnabled bool         `json:"subscription_enabled"`
	Entitled            bool         `json:"entitled"`
	Status              string       `json:"status"`
	Plan                *PlanSummary `json:"plan"`
	Features            []string     `json:"features"`
	Usage               PlanLimits   `json:"usage"`
	OverLimit           []string     `json:"over_limit,omitempty"`
	Reason              string       `json:"reason,omitempty"`
}

// PlanQuotaCheck mirrors the internal quota verification payload exposed by toca-financial.
type PlanQuotaCheck struct {
	Allowed  bool   `json:"allowed"`
	Resource string `json:"resource"`
	Used     int    `json:"used"`
	Limit    int    `json:"limit"`
	Status   string `json:"status"`
	PlanTier string `json:"plan_tier,omitempty"`
	Reason   string `json:"reason,omitempty"`
}

// PlanDeniedError represents an entitlement or quota gate rejection from toca-financial.
type PlanDeniedError struct {
	StatusCode int
	Code       string
	Message    string
	Feature    string
	Resource   string
	Used       int
	Limit      int
	PlanTier   string
	UpgradeURL string
}

func (e *PlanDeniedError) Error() string {
	if e.Message != "" {
		return e.Message
	}
	return e.Code
}

// PlanDeniedPayload returns HTTP status, error code, message and structured metadata
// matching the API gateway subscription denial contract.
func (e *PlanDeniedError) PlanDeniedPayload() (int, string, string, map[string]interface{}) {
	data := map[string]interface{}{"upgrade_url": e.UpgradeURL}
	if e.Feature != "" {
		data["feature"] = e.Feature
	}
	if e.Resource != "" {
		data["resource"] = e.Resource
	}
	if e.Limit > 0 {
		data["used"] = e.Used
		data["limit"] = e.Limit
	}
	if e.PlanTier != "" {
		data["plan_tier"] = e.PlanTier
	}
	return e.StatusCode, e.Code, e.Error(), data
}

// AsPlanDeniedError unwraps err into *PlanDeniedError when present.
func AsPlanDeniedError(err error) (*PlanDeniedError, bool) {
	var target *PlanDeniedError
	if errors.As(err, &target) {
		return target, true
	}
	return nil, false
}

func (c *FinancialClient) configured() bool {
	return c != nil && c.BaseClient != nil && strings.TrimSpace(c.BaseClient.BaseURL) != ""
}

// GetPlatformAccess queries the read-only internal entitlement decision for tenantID.
func (c *FinancialClient) GetPlatformAccess(ctx context.Context, tenantID string) (*PlanAccess, error) {
	if strings.TrimSpace(tenantID) == "" {
		return nil, ErrFinancialTenantRequired
	}
	if !c.configured() {
		return nil, fmt.Errorf("financial service url not configured")
	}
	query := url.Values{"tenant_id": {tenantID}}
	path := "/api/v1/financial/internal/platform-subscription/access?" + query.Encode()
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("financial service returned status: %d", resp.StatusCode)
	}
	var envelope struct {
		Success bool       `json:"success"`
		Data    PlanAccess `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&envelope); err != nil {
		return nil, err
	}
	if !envelope.Success {
		return nil, fmt.Errorf("financial service returned invalid access envelope")
	}
	return &envelope.Data, nil
}

// CheckPlatformQuota queries whether tenantID can create another unit of resource.
func (c *FinancialClient) CheckPlatformQuota(ctx context.Context, tenantID, resource string) (*PlanQuotaCheck, error) {
	if strings.TrimSpace(tenantID) == "" {
		return nil, ErrFinancialTenantRequired
	}
	if !c.configured() {
		return nil, fmt.Errorf("financial service url not configured")
	}
	query := url.Values{"tenant_id": {tenantID}, "resource": {resource}}
	path := "/api/v1/financial/internal/platform-subscription/quota-check?" + query.Encode()
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("financial service returned status: %d", resp.StatusCode)
	}
	var envelope struct {
		Success bool           `json:"success"`
		Data    PlanQuotaCheck `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&envelope); err != nil {
		return nil, err
	}
	if !envelope.Success {
		return nil, fmt.Errorf("financial service returned invalid quota envelope")
	}
	return &envelope.Data, nil
}

// EnsureFeature returns nil when unconfigured (non-release), control is disabled, or tenantID holds the feature.
func (c *FinancialClient) EnsureFeature(ctx context.Context, tenantID, feature string) error {
	if strings.TrimSpace(tenantID) == "" {
		if config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE")) {
			return ErrFinancialTenantRequired
		}
		return nil
	}
	if !c.configured() {
		if config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE")) {
			return fmt.Errorf("financial service URL is not configured")
		}
		return nil
	}
	access, err := c.GetPlatformAccess(ctx, tenantID)
	if err != nil {
		return err
	}
	if !access.ControlEnabled {
		return nil
	}
	if !access.Entitled {
		return &PlanDeniedError{
			StatusCode: http.StatusPaymentRequired,
			Code:       "plan_required",
			Message:    "Seu período gratuito ou assinatura encerrou. Escolha um plano para continuar.",
			Feature:    feature,
			UpgradeURL: "/assinatura",
		}
	}
	for _, f := range access.Features {
		if f == feature {
			return nil
		}
	}
	upgradeMsg := "Este recurso faz parte do plano Pro. Faça upgrade para liberar."
	if feature == "custom_domain" {
		upgradeMsg = "Domínio próprio no Site está disponível no plano Enterprise sob consulta."
	}
	return &PlanDeniedError{
		StatusCode: http.StatusForbidden,
		Code:       "plan_upgrade_required",
		Message:    upgradeMsg,
		Feature:    feature,
		UpgradeURL: "/assinatura",
	}
}

// EnsureQuota returns nil when unconfigured (non-release), control is disabled, or tenantID is below resource quota.
func (c *FinancialClient) EnsureQuota(ctx context.Context, tenantID, resource string) error {
	if strings.TrimSpace(tenantID) == "" {
		if config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE")) {
			return ErrFinancialTenantRequired
		}
		return nil
	}
	if !c.configured() {
		if config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE")) {
			return fmt.Errorf("financial service URL is not configured")
		}
		return nil
	}
	check, err := c.CheckPlatformQuota(ctx, tenantID, resource)
	if err != nil {
		return err
	}
	if check.Allowed {
		return nil
	}
	if check.Reason == "plan_inactive" {
		return &PlanDeniedError{
			StatusCode: http.StatusPaymentRequired,
			Code:       "plan_required",
			Message:    "Seu período gratuito ou assinatura encerrou. Escolha um plano para continuar.",
			Feature:    "subscription",
			Resource:   resource,
			UpgradeURL: "/assinatura",
		}
	}
	return &PlanDeniedError{
		StatusCode: http.StatusForbidden,
		Code:       "plan_limit_reached",
		Message:    fmt.Sprintf("Limite de %s do seu plano (%d/%d) atingido. Faça upgrade para ampliar sua capacidade.", resource, check.Used, check.Limit),
		Resource:   resource,
		Used:       check.Used,
		Limit:      check.Limit,
		PlanTier:   check.PlanTier,
		UpgradeURL: "/assinatura",
	}
}
