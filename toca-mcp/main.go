package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/mark3labs/mcp-go/mcp"
	"github.com/mark3labs/mcp-go/server"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/tracing"
)

type contextKey string

const (
	tenantIDKey contextKey = "tenant_id"
	authKey     contextKey = "authorization"
	userRoleKey contextKey = "user_role"
	userPermKey contextKey = "user_permission"
)

func makeGatewayRequest(ctx context.Context, gatewayURL, method, endpoint string, body []byte) (*mcp.CallToolResult, error) {
	var reqBody io.Reader
	if body != nil {
		reqBody = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, gatewayURL+endpoint, reqBody)
	if err != nil {
		logger.Error("Failed to create request", "error", err)
		return mcp.NewToolResultError(fmt.Sprintf("failed to create request: %v", err)), nil
	}

	// Propaga credenciais da sessão MCP para o Backend Gateway
	if tenantID, ok := ctx.Value(tenantIDKey).(string); ok && tenantID != "" {
		req.Header.Set("X-Tenant-Id", tenantID)
	}
	if auth, ok := ctx.Value(authKey).(string); ok && auth != "" {
		req.Header.Set("Authorization", auth)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		logger.Error("Failed to execute request", "error", err)
		return mcp.NewToolResultError(fmt.Sprintf("failed to execute request: %v", err)), nil
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)

	if resp.StatusCode >= 400 {
		logger.Warn("API returned error", "status", resp.StatusCode, "body", string(respBody))
		return mcp.NewToolResultError(fmt.Sprintf("API Error (%d): %s", resp.StatusCode, string(respBody))), nil
	}

	var prettyJSON bytes.Buffer
	if err := json.Indent(&prettyJSON, respBody, "", "  "); err == nil {
		return mcp.NewToolResultText(prettyJSON.String()), nil
	}
	
	return mcp.NewToolResultText(string(respBody)), nil
}

func applyDryRun(endpoint string, dryRun bool) string {
	if !dryRun {
		return endpoint
	}
	if strings.Contains(endpoint, "?") {
		return endpoint + "&dry_run=true"
	}
	return endpoint + "?dry_run=true"
}

func roleRank(role string) int {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case "authenticated":
		return 1
	case "user":
		return 1
	case "broker":
		return 2
	case "owner":
		return 3
	case "service_role":
		return 4
	case "admin":
		return 4
	default:
		return 0
	}
}

func requireMinRole(ctx context.Context, minRole string) error {
	role, _ := ctx.Value(userRoleKey).(string)
	if roleRank(role) < roleRank(minRole) {
		return fmt.Errorf("insufficient role")
	}
	return nil
}

func decodeJWTClaims(authHeader string) (string, string) {
	authHeader = strings.TrimSpace(authHeader)
	if authHeader == "" {
		return "", ""
	}
	parts := strings.SplitN(authHeader, " ", 2)
	token := authHeader
	if len(parts) == 2 && strings.EqualFold(parts[0], "bearer") {
		token = parts[1]
	}
	jwtParts := strings.Split(token, ".")
	if len(jwtParts) < 2 {
		return "", ""
	}
	b, err := base64.RawURLEncoding.DecodeString(jwtParts[1])
	if err != nil {
		return "", ""
	}

	var claims map[string]any
	if err := json.Unmarshal(b, &claims); err != nil {
		return "", ""
	}

	role := ""
	perm := ""
	if v, ok := claims["role"].(string); ok {
		role = v
	}
	if am, ok := claims["app_metadata"].(map[string]any); ok {
		if v, ok := am["user_role"].(string); ok && v != "" {
			role = v
		}
		if v, ok := am["permission"].(string); ok {
			perm = v
		}
	}
	return role, perm
}

func toolWithMeta(t mcp.Tool, domain, minRole string, readOnly bool, destructive bool) mcp.Tool {
	if t.Annotations.ReadOnlyHint == nil || *t.Annotations.ReadOnlyHint != readOnly {
		t.Annotations.ReadOnlyHint = mcp.ToBoolPtr(readOnly)
	}
	if t.Annotations.DestructiveHint == nil || *t.Annotations.DestructiveHint != destructive {
		t.Annotations.DestructiveHint = mcp.ToBoolPtr(destructive)
	}
	t.Meta = mcp.NewMetaFromMap(map[string]any{
		"x-domain":   domain,
		"x-min-role": minRole,
	})
	return t
}

func main() {
	gatewayURL := os.Getenv("GATEWAY_URL")
	if gatewayURL == "" {
		gatewayURL = "http://toca-gateway:8080"
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "8090"
	}

	logger.Setup(logger.Config{
		Level:  "info",
		Format: "json",
	})
	logger.Info("Starting toca-mcp service...")

	shutdown, err := tracing.InitProvider("toca-mcp")
	if err == nil {
		defer shutdown(context.Background())
	} else {
		logger.Error("Failed to initialize OpenTelemetry", "error", err)
	}

	s := server.NewMCPServer(
		"toca-mcp",
		"1.0.0",
		server.WithToolCapabilities(false),
		server.WithHooks(&server.Hooks{
			OnAfterListTools: []server.OnAfterListToolsFunc{
				func(ctx context.Context, id any, message *mcp.ListToolsRequest, result *mcp.ListToolsResult) {
					auth := ""
					if message != nil && message.Header != nil {
						if vals, ok := message.Header["Authorization"]; ok && len(vals) > 0 {
							auth = vals[0]
						}
						if auth == "" {
							if vals, ok := message.Header["authorization"]; ok && len(vals) > 0 {
								auth = vals[0]
							}
						}
					}
					role, _ := decodeJWTClaims(auth)
					if role == "" || roleRank(role) == 0 {
						return
					}
					filtered := make([]mcp.Tool, 0, len(result.Tools))
					for _, t := range result.Tools {
						minRole := ""
						if t.Meta != nil && t.Meta.AdditionalFields != nil {
							if v, ok := t.Meta.AdditionalFields["x-min-role"].(string); ok {
								minRole = v
							}
						}
						if minRole != "" && roleRank(role) < roleRank(minRole) {
							continue
						}
						filtered = append(filtered, t)
					}
					result.Tools = filtered
				},
			},
		}),
		server.WithLogging(),
	)

	// ==========================================
	// READ TOOLS (Consultas)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("get_company_settings",
		mcp.WithDescription("Fetch the active company settings and white-label preferences (Theme, Appearance) for the current tenant."),
	), "settings", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		return makeGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/company-settings/appearance", nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_leads",
		mcp.WithDescription("Search for leads in the CRM based on specific criteria. Respects tenant RBAC policies."),
		mcp.WithString("status", mcp.Description("Filter by lead status (e.g. novo, contato, agendado)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of leads to return")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		status, _ := args["status"].(string)
		limit, ok := args["limit"].(float64)
		if !ok {
			limit = 10
		}
		endpoint := fmt.Sprintf("/api/v1/leads?status=%s&limit=%v", status, limit)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_properties",
		mcp.WithDescription("Search for properties in the inventory. Returns available real estate units based on filters."),
		mcp.WithString("status", mcp.Description("Filter by status (e.g. available, sold, rented)")),
		mcp.WithString("type", mcp.Description("Filter by property type (e.g. apartment, house, commercial)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of properties to return")),
	), "inventory", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		status, _ := args["status"].(string)
		pType, _ := args["type"].(string)
		limit, ok := args["limit"].(float64)
		if !ok {
			limit = 10
		}
		endpoint := fmt.Sprintf("/api/v1/properties?status=%s&type=%s&limit=%v", status, pType, limit)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_calendar_events",
		mcp.WithDescription("Fetch upcoming appointments, visits, and meetings from the calendar."),
		mcp.WithNumber("limit", mcp.Description("Maximum number of events to return")),
	), "calendar", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		limit, ok := args["limit"].(float64)
		if !ok {
			limit = 10
		}
		endpoint := fmt.Sprintf("/api/v1/appointments?limit=%v", limit)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_deals_pipeline",
		mcp.WithDescription("Fetch the active deals (Esteira Digital) in the negotiation pipeline."),
		mcp.WithString("status", mcp.Description("Filter by deal stage (e.g. proposal, due_diligence, contract)")),
	), "deals", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		status, _ := args["status"].(string)
		endpoint := fmt.Sprintf("/api/v1/deals?status=%s", status)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	// ==========================================
	// READ TOOLS (Financeiro)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("get_financial_transactions",
		mcp.WithDescription("Fetch financial transactions (cash flow, income, expenses) for the active tenant."),
		mcp.WithString("contract_id", mcp.Description("Filter by a specific contract ID")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of transactions to return (default 50)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		limit, ok := args["limit"].(float64)
		if !ok {
			limit = 50
		}
		
		endpoint := fmt.Sprintf("/api/v1/transactions?limit=%v", limit)
		if contractID, ok := args["contract_id"].(string); ok && contractID != "" {
			endpoint += fmt.Sprintf("&contract_id=%s", contractID)
		}
		
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_financial_charges",
		mcp.WithDescription("Fetch accounts receivable (charges) such as rent, installments, or fees."),
		mcp.WithString("status", mcp.Description("Filter by status (e.g. PENDING, PAID, OVERDUE)")),
		mcp.WithString("contract_id", mcp.Description("Filter by contract ID")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of charges to return (default 50)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		limit, ok := args["limit"].(float64)
		if !ok {
			limit = 50
		}
		
		endpoint := fmt.Sprintf("/api/v1/charges?limit=%v", limit)
		if status, ok := args["status"].(string); ok && status != "" {
			endpoint += fmt.Sprintf("&status=%s", status)
		}
		if contractID, ok := args["contract_id"].(string); ok && contractID != "" {
			endpoint += fmt.Sprintf("&contract_id=%s", contractID)
		}
		
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_financial_transfers",
		mcp.WithDescription("Fetch accounts payable (transfers/repasses) to property owners or broker commissions."),
		mcp.WithString("status", mcp.Description("Filter by status (e.g. PENDING, TRANSFERRED, FAILED)")),
		mcp.WithString("owner_id", mcp.Description("Filter by property owner ID")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of transfers to return (default 50)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		limit, ok := args["limit"].(float64)
		if !ok {
			limit = 50
		}
		
		endpoint := fmt.Sprintf("/api/v1/transfers?limit=%v", limit)
		if status, ok := args["status"].(string); ok && status != "" {
			endpoint += fmt.Sprintf("&status=%s", status)
		}
		if ownerID, ok := args["owner_id"].(string); ok && ownerID != "" {
			endpoint += fmt.Sprintf("&owner_id=%s", ownerID)
		}
		
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_financial_dashboard",
		mcp.WithDescription("Fetch the financial dashboard containing high-level cash flow metrics and delinquency (inadimplência) indicators."),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		return makeGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/delinquency/dashboard", nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_financial_invoices",
		mcp.WithDescription("Fetch financial invoices (faturas)."),
		mcp.WithString("status", mcp.Description("Filter by invoice status")),
		mcp.WithString("reference_id", mcp.Description("Filter by a specific reference ID")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		endpoint := "/api/v1/invoices?"
		if status, ok := args["status"].(string); ok && status != "" {
			endpoint += fmt.Sprintf("status=%s&", status)
		}
		if refID, ok := args["reference_id"].(string); ok && refID != "" {
			endpoint += fmt.Sprintf("reference_id=%s", refID)
		}
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_fiscal_reports",
		mcp.WithDescription("Fetch the consolidated fiscal and tax reports history."),
		mcp.WithNumber("limit", mcp.Description("Maximum number of reports to return (default 20)")),
	), "fiscal", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		limit, ok := args["limit"].(float64)
		if !ok {
			limit = 20
		}
		endpoint := fmt.Sprintf("/api/v1/fiscal/reports?limit=%v", limit)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_delinquency_aging",
		mcp.WithDescription("Fetch the detailed aging report of overdue debts (inadimplência por período)."),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		return makeGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/delinquency/aging", nil)
	})

	// ==========================================
	// READ TOOLS (Contratos e Documentos - Esteira Digital)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("get_contracts",
		mcp.WithDescription("Fetch the list of contracts, optionally filtering by deal ID."),
		mcp.WithString("deal_id", mcp.Description("Filter contracts by a specific deal/negotiation ID")),
	), "contracts", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		endpoint := "/api/v1/contracts"
		if dealID, ok := args["deal_id"].(string); ok && dealID != "" {
			endpoint = fmt.Sprintf("/api/v1/deals/%s/contracts", dealID)
		}
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_documents",
		mcp.WithDescription("Fetch the central document repository files, optionally filtering by entity."),
		mcp.WithString("entity_type", mcp.Description("Filter by entity type (e.g. property, lead, deal)")),
		mcp.WithString("entity_id", mcp.Description("Filter by specific entity ID")),
	), "documents", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		endpoint := "/api/v1/documents"
		eType, typeOk := args["entity_type"].(string)
		eID, idOk := args["entity_id"].(string)
		
		if typeOk && idOk && eType != "" && eID != "" {
			endpoint = fmt.Sprintf("/api/v1/documents/entity/%s/%s", eType, eID)
		}
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	// ==========================================
	// READ TOOLS (CRM - Corretores)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("get_brokers",
		mcp.WithDescription("Fetch the list of brokers (corretores) registered in the real estate agency."),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		return makeGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/brokers", nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_broker_performance",
		mcp.WithDescription("Fetch performance metrics and statistics for a specific broker."),
		mcp.WithString("broker_id", mcp.Required(), mcp.Description("The ID of the broker")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := request.Params.Arguments.(map[string]interface{})
		brokerID := args["broker_id"].(string)
		endpoint := fmt.Sprintf("/api/v1/brokers/%s/performance", brokerID)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	// ==========================================
	// WRITE TOOLS (Ações de Negócios e Documentos)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("create_property",
		mcp.WithDescription("Add a new property to the real estate inventory."),
		mcp.WithString("title", mcp.Required(), mcp.Description("Property title or short description")),
		mcp.WithString("type", mcp.Required(), mcp.Description("Property type (apartment, house, commercial, land)")),
		mcp.WithString("status", mcp.Required(), mcp.Description("Current status (available, sold, rented)")),
		mcp.WithNumber("price", mcp.Required(), mcp.Description("Listing price")),
		mcp.WithNumber("bedrooms", mcp.Description("Number of bedrooms")),
		mcp.WithNumber("area", mcp.Description("Total area in square meters")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "inventory", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		dryRun, _ := args["dry_run"].(bool)
		delete(args, "dry_run")
		body, _ := json.Marshal(args)
		endpoint := applyDryRun("/api/v1/properties", dryRun)
		return makeGatewayRequest(ctx, gatewayURL, "POST", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("add_property_owner",
		mcp.WithDescription("Link an existing lead/contact as the owner of a specific property."),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("The ID of the property")),
		mcp.WithString("owner_id", mcp.Required(), mcp.Description("The ID of the lead who owns the property")),
		mcp.WithNumber("percentage", mcp.Description("Ownership percentage (default 100)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "inventory", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		propertyID := args["property_id"].(string)
		dryRun, _ := args["dry_run"].(bool)
		payload := map[string]interface{}{
			"owner_id": args["owner_id"],
		}
		if pct, ok := args["percentage"]; ok {
			payload["percentage"] = pct
		} else {
			payload["percentage"] = 100
		}
		body, _ := json.Marshal(payload)
		endpoint := fmt.Sprintf("/api/v1/properties/%s/owners", propertyID)
		return makeGatewayRequest(ctx, gatewayURL, "POST", applyDryRun(endpoint, dryRun), body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_deal",
		mcp.WithDescription("Start a new deal/negotiation in the Esteira Digital pipeline."),
		mcp.WithString("title", mcp.Required(), mcp.Description("Title for the deal (e.g. Sale of Apt 101)")),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("The ID of the property being negotiated")),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("The ID of the buyer/tenant lead")),
		mcp.WithNumber("value", mcp.Required(), mcp.Description("Negotiated value")),
		mcp.WithString("type", mcp.Required(), mcp.Description("Deal type (sale, rent)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		dryRun, _ := args["dry_run"].(bool)
		delete(args, "dry_run")
		body, _ := json.Marshal(args)
		return makeGatewayRequest(ctx, gatewayURL, "POST", applyDryRun("/api/v1/deals", dryRun), body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("add_deal_checklist_item",
		mcp.WithDescription("Add a required document to the deal's due diligence checklist."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("The ID of the deal")),
		mcp.WithString("document_name", mcp.Required(), mcp.Description("Name of the required document (e.g. ID, Proof of Income)")),
		mcp.WithString("responsible_party", mcp.Required(), mcp.Description("Who must provide it (buyer, seller, broker)")),
		mcp.WithBoolean("is_required", mcp.Description("Whether the document is strictly required to close the deal")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		dealID := args["deal_id"].(string)
		dryRun, _ := args["dry_run"].(bool)
		delete(args, "dry_run")
		body, _ := json.Marshal(args)
		endpoint := fmt.Sprintf("/api/v1/deals/%s/checklist", dealID)
		return makeGatewayRequest(ctx, gatewayURL, "POST", applyDryRun(endpoint, dryRun), body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_contract",
		mcp.WithDescription("Create a new contract for a deal/negotiation."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("The ID of the deal")),
		mcp.WithString("template_id", mcp.Required(), mcp.Description("The ID of the contract template to use")),
		mcp.WithString("title", mcp.Required(), mcp.Description("Contract title")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "contracts", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		dryRun, _ := args["dry_run"].(bool)
		delete(args, "dry_run")
		body, _ := json.Marshal(args)
		return makeGatewayRequest(ctx, gatewayURL, "POST", applyDryRun("/api/v1/contracts", dryRun), body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_lead",
		mcp.WithDescription("Create a new lead/client in the CRM."),
		mcp.WithString("name", mcp.Required(), mcp.Description("Lead's full name")),
		mcp.WithString("email", mcp.Description("Lead's email address")),
		mcp.WithString("phone", mcp.Description("Lead's phone number")),
		mcp.WithString("type", mcp.Description("Lead type (buyer, seller, tenant, landlord)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "crm", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		dryRun, _ := args["dry_run"].(bool)
		delete(args, "dry_run")
		body, _ := json.Marshal(args)
		return makeGatewayRequest(ctx, gatewayURL, "POST", applyDryRun("/api/v1/leads", dryRun), body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("add_lead_note",
		mcp.WithDescription("Add a history note or comment to a specific lead."),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("The ID of the lead")),
		mcp.WithString("content", mcp.Required(), mcp.Description("The content of the note")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "crm", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		leadID := args["lead_id"].(string)
		dryRun, _ := args["dry_run"].(bool)
		body, _ := json.Marshal(map[string]string{"content": args["content"].(string)})
		endpoint := fmt.Sprintf("/api/v1/leads/%s/notes", leadID)
		return makeGatewayRequest(ctx, gatewayURL, "POST", applyDryRun(endpoint, dryRun), body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_appointment",
		mcp.WithDescription("Schedule a new appointment, meeting, or visit in the calendar."),
		mcp.WithString("title", mcp.Required(), mcp.Description("Title of the event")),
		mcp.WithString("date", mcp.Required(), mcp.Description("Date and time of the event in ISO format (e.g. 2026-04-10T14:00:00Z)")),
		mcp.WithString("type", mcp.Required(), mcp.Description("Type of event (visit, meeting, call)")),
		mcp.WithString("lead_id", mcp.Description("Associated lead ID (optional)")),
		mcp.WithString("property_id", mcp.Description("Associated property ID (optional)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "calendar", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		dryRun, _ := args["dry_run"].(bool)
		delete(args, "dry_run")
		body, _ := json.Marshal(args)
		return makeGatewayRequest(ctx, gatewayURL, "POST", applyDryRun("/api/v1/appointments", dryRun), body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("update_deal_status",
		mcp.WithDescription("Move a deal to a new stage in the negotiation pipeline (Esteira Digital)."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("The ID of the deal")),
		mcp.WithString("status", mcp.Required(), mcp.Description("New status (e.g. proposal, due_diligence, contract, won, lost)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		dealID := args["deal_id"].(string)
		dryRun, _ := args["dry_run"].(bool)
		body, _ := json.Marshal(map[string]string{"status": args["status"].(string)})
		endpoint := fmt.Sprintf("/api/v1/deals/%s/status", dealID)
		return makeGatewayRequest(ctx, gatewayURL, "PATCH", applyDryRun(endpoint, dryRun), body)
	})

	// ==========================================
	// WRITE TOOLS (Agenda e Vistorias)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("update_appointment",
		mcp.WithDescription("Update an existing appointment/event in the calendar (e.g. reschedule, change status to Cancelled or Confirmed)."),
		mcp.WithString("appointment_id", mcp.Required(), mcp.Description("The ID of the appointment to update")),
		mcp.WithString("title", mcp.Description("New title of the event")),
		mcp.WithString("date", mcp.Description("New date of the event (YYYY-MM-DD)")),
		mcp.WithString("time", mcp.Description("New start time (HH:MM)")),
		mcp.WithString("status", mcp.Description("New status (e.g. Agendado, Confirmado, Cancelado, Concluido)")),
		mcp.WithString("description", mcp.Description("New description or notes for the event")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "calendar", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		appointmentID := args["appointment_id"].(string)
		dryRun, _ := args["dry_run"].(bool)
		
		// Remove the ID from the payload so we only send the fields to update
		delete(args, "appointment_id")
		delete(args, "dry_run")
		body, _ := json.Marshal(args)
		endpoint := fmt.Sprintf("/api/v1/appointments/%s", appointmentID)
		return makeGatewayRequest(ctx, gatewayURL, "PUT", applyDryRun(endpoint, dryRun), body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_inspection",
		mcp.WithDescription("Schedule a new property inspection (vistoria) in the operations module."),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("The ID of the property to be inspected")),
		mcp.WithString("type", mcp.Required(), mcp.Description("Type of inspection (e.g. Entrada, Saida, Manutencao)")),
		mcp.WithString("scheduled_date", mcp.Required(), mcp.Description("Scheduled date and time in ISO format (RFC3339)")),
		mcp.WithString("inspector_id", mcp.Required(), mcp.Description("The ID of the user/broker conducting the inspection")),
		mcp.WithString("inspector_name", mcp.Required(), mcp.Description("The name of the inspector")),
		mcp.WithString("contract_id", mcp.Description("Associated contract ID (optional)")),
		mcp.WithString("notes", mcp.Description("Initial notes or instructions for the inspection (optional)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "operations", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		dryRun, _ := args["dry_run"].(bool)
		delete(args, "dry_run")
		body, _ := json.Marshal(args)
		return makeGatewayRequest(ctx, gatewayURL, "POST", applyDryRun("/api/v1/inspections", dryRun), body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("update_inspection",
		mcp.WithDescription("Update an existing property inspection (vistoria), like changing its status, date, or adding findings."),
		mcp.WithString("inspection_id", mcp.Required(), mcp.Description("The ID of the inspection to update")),
		mcp.WithString("status", mcp.Description("New status (e.g. Agendada, Em Andamento, Concluida, Cancelada)")),
		mcp.WithString("scheduled_date", mcp.Description("Rescheduled date and time (ISO format)")),
		mcp.WithString("completed_date", mcp.Description("Date and time when the inspection was completed (ISO format)")),
		mcp.WithString("notes", mcp.Description("Updated notes or final remarks")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "operations", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := request.Params.Arguments.(map[string]interface{})
		inspectionID := args["inspection_id"].(string)
		dryRun, _ := args["dry_run"].(bool)
		
		delete(args, "inspection_id")
		delete(args, "dry_run")
		body, _ := json.Marshal(args)
		endpoint := fmt.Sprintf("/api/v1/inspections/%s", inspectionID)
		return makeGatewayRequest(ctx, gatewayURL, "PUT", applyDryRun(endpoint, dryRun), body)
	})

	// ==========================================
	// RESOURCES
	// ==========================================

	s.AddResource(
		mcp.NewResource("toca://crm/dashboard", "CRM Dashboard Summary", mcp.WithMIMEType("application/json"), mcp.WithResourceDescription("High-level dashboard metrics for the active tenant")),
		func(ctx context.Context, request mcp.ReadResourceRequest) ([]mcp.ResourceContents, error) {
			req, err := http.NewRequestWithContext(ctx, "GET", gatewayURL+"/api/v1/dashboard", nil)
			if err != nil {
				return nil, err
			}

			if tenantID, ok := ctx.Value(tenantIDKey).(string); ok && tenantID != "" {
				req.Header.Set("X-Tenant-Id", tenantID)
			}
			if auth, ok := ctx.Value(authKey).(string); ok && auth != "" {
				req.Header.Set("Authorization", auth)
			}

			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				return nil, err
			}
			defer resp.Body.Close()

			body, _ := io.ReadAll(resp.Body)

			return []mcp.ResourceContents{
				mcp.TextResourceContents{
					URI:      request.Params.URI,
					MIMEType: "application/json",
					Text:     string(body),
				},
			}, nil
		},
	)

	// Create the SSE server using Context Interception for headers
	sse := server.NewSSEServer(
		s,
		server.WithMessageEndpoint("/mcp/messages"),
		server.WithSSEContextFunc(func(ctx context.Context, r *http.Request) context.Context {
			ctx = context.WithValue(ctx, tenantIDKey, r.Header.Get("X-Tenant-Id"))
			auth := r.Header.Get("Authorization")
			ctx = context.WithValue(ctx, authKey, auth)
			role, perm := decodeJWTClaims(auth)
			ctx = context.WithValue(ctx, userRoleKey, role)
			ctx = context.WithValue(ctx, userPermKey, perm)
			return ctx
		}),
	)

	// Set up Gin Router
	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	router.Use(gin.Recovery())
	router.Use(tracing.Middleware("toca-mcp"))
	health.RegisterGin(router, "toca-mcp", nil)

	appEnv := os.Getenv("APP_ENV")
	appMode := os.Getenv("APP_MODE")
	isRelease := appMode == "release" || appEnv == "production" || appEnv == "prod"
	allowedOrigins := os.Getenv("MCP_ALLOWED_ORIGINS")
	if allowedOrigins == "" {
		allowedOrigins = os.Getenv("CORS_ALLOWED_ORIGINS")
	}
	if allowedOrigins == "" {
		allowedOrigins = os.Getenv("ALLOWED_ORIGINS")
	}

	parsedOrigins := make([]string, 0)
	for _, o := range strings.Split(allowedOrigins, ",") {
		o = strings.TrimSpace(o)
		if o != "" {
			parsedOrigins = append(parsedOrigins, o)
		}
	}
	if isRelease {
		if len(parsedOrigins) == 0 {
			logger.Error("CORS origins must be configured via MCP_ALLOWED_ORIGINS/CORS_ALLOWED_ORIGINS/ALLOWED_ORIGINS in release mode")
			os.Exit(1)
		}
		for _, o := range parsedOrigins {
			if o == "*" {
				logger.Error("CORS wildcard origin is not allowed in release mode")
				os.Exit(1)
			}
		}
	}

	corsConfig := cors.DefaultConfig()
	if len(parsedOrigins) > 0 {
		corsConfig.AllowOrigins = parsedOrigins
	} else {
		corsConfig.AllowAllOrigins = true
	}
	corsConfig.AllowMethods = []string{"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}
	corsConfig.AllowHeaders = []string{"Origin", "Content-Length", "Content-Type", "Authorization", "X-Tenant-Id"}
	router.Use(cors.New(corsConfig))

	router.Use(func(c *gin.Context) {
		tenantId := c.GetHeader("X-Tenant-Id")
		if tenantId != "" {
			logger.Info("Incoming MCP request", "tenantId", tenantId, "path", c.Request.URL.Path)
		}
		c.Next()
	})

	router.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-mcp"})
	})

	router.GET("/mcp/sse", gin.WrapH(sse.SSEHandler()))
	router.POST("/mcp/messages", gin.WrapH(sse.MessageHandler()))

	srv := &http.Server{
		Addr:    ":" + port,
		Handler: router,
	}

	go func() {
		logger.Info("Server started", "port", port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			logger.Error("Failed to start server", "error", err)
			os.Exit(1)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	logger.Info("Shutting down toca-mcp server...")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		logger.Error("Server forced to shutdown", "error", err)
	}

	logger.Info("toca-mcp server exiting")
}
