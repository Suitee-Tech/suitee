package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"math"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/mark3labs/mcp-go/mcp"
	"github.com/mark3labs/mcp-go/server"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
	pkgpii "github.com/oginoino/toca/pkg/pii"
	"github.com/oginoino/toca/pkg/tracing"
	"toca-mcp/internal/helpcorpus"
)

type contextKey string

const (
	tenantIDKey contextKey = "tenant_id"
	authKey     contextKey = "authorization"
	userRoleKey contextKey = "user_role"
	userPermKey contextKey = "user_permission"
	// userRankKey guarda o rank derivado das claims VERIFICADAS. É gravado
	// exclusivamente por verifiedSessionContext — nada mais no serviço pode
	// escrever nele, e é ele que requireMinRole consulta (achado C7).
	userRankKey contextKey = "user_rank"
)

// gatewayHTTPClient is the HTTP client used by every MCP tool to reach the
// gateway. It has an explicit timeout so a slow/unresponsive backend cannot
// hang a tool call forever — which previously blocked the parent SSE stream
// in toca-ai (`wg.Wait()` would never return when N parallel calls fan out).
var gatewayHTTPClient = &http.Client{
	Timeout: 30 * time.Second,
}

const (
	maxGatewayRespBytes    int64 = 10 << 20 // 10 MiB upstream response cap
	maxMCPRequestBodyBytes int64 = 4 << 20  // 4 MiB incoming MCP JSON-RPC cap
)

var errBodyTooLarge = errors.New("body exceeds maximum allowed size")

func readBoundedBody(r io.Reader, limit int64) ([]byte, error) {
	if r == nil {
		return nil, nil
	}
	b, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(b)) > limit {
		return nil, errBodyTooLarge
	}
	return b, nil
}

func makeGatewayRequest(ctx context.Context, gatewayURL, method, endpoint string, body []byte) (*mcp.CallToolResult, error) {
	statusCode, respBody, err := doGatewayRequest(ctx, gatewayURL, method, endpoint, body)
	if err != nil {
		logger.Error("Failed to execute gateway request", "error", err)
		return mcp.NewToolResultError(fmt.Sprintf("failed to execute request: %v", err)), nil
	}

	if statusCode >= 400 {
		safeErr := sanitizarErroParaModelo(respBody)
		logger.Warn("API returned error", "status", statusCode, "body", safeErr)
		return mcp.NewToolResultError(fmt.Sprintf("API Error (%d): %s", statusCode, safeErr)), nil
	}

	// Sanitiza ANTES de formatar: o que o modelo recebe define quanto ele demora
	// para responder.
	respBody = sanitizarRespostaParaModelo(respBody)

	var prettyJSON bytes.Buffer
	if err := json.Indent(&prettyJSON, respBody, "", "  "); err == nil {
		return mcp.NewToolResultText(prettyJSON.String()), nil
	}

	return mcp.NewToolResultText(string(respBody)), nil
}

// camposDeDocumento são os campos que carregam o ARQUIVO em si (base64), e não
// dados sobre ele. Medido: `get_contracts` devolvia 40.053 caracteres quase
// inteiramente de base64 do DOCX de cada contrato — o documento completo dentro
// da resposta da lista.
//
// O modelo não lê DOCX: para raciocinar sobre contratos ele precisa de id,
// status, datas, valores e partes. Carregar o arquivo só infla o prompt e faz a
// inferência demorar — era essa a causa das respostas de 10 a 36 segundos, que
// estouravam o watchdog do cliente e faziam a resposta nunca ser persistida.
//
// A troca preserva o campo como marcador legível, para o modelo saber que o
// documento existe e cujo tamanho, sem carregar o conteúdo.
var camposDeDocumento = map[string]bool{
	"content":      true, // contrato/documento renderizado
	"file_content": true,
	"base64":       true,
	"signed_file":  true,
	"pdf_base64":   true,
}

// limiarDeDocumento evita mexer em campos pequenos que por acaso tenham esses
// nomes: só trata como arquivo o que é grande o bastante para ser um.
const limiarDeDocumento = 2000

// URL pré-assinada de storage (S3 e afins) carrega credenciais TEMPORÁRIAS na
// query string (`X-Amz-Security-Token`, `X-Amz-Signature`, `sig=`, `token=`).
// Enviar isso ao modelo gasta contexto e grava segredo no histórico/logs.
//
// parametrosDeAssinatura identificam URL pré-assinada. Só removemos a query
// quando ela tem cara de credencial — URL comum com filtros continua inteira.
var parametrosDeAssinatura = []string{
	"X-Amz-Signature", "X-Amz-Credential", "X-Amz-Security-Token",
	"X-Goog-Signature", "X-Goog-Credential", "sig=",
	"?se=", "&se=", "?sp=", "&sp=", "?sv=", "&sv=",
	"token=", "access_token=",
}

func ehURLAssinada(s string) bool {
	if !strings.Contains(s, "://") || !strings.Contains(s, "?") {
		return false
	}
	for _, p := range parametrosDeAssinatura {
		if strings.Contains(s, p) {
			return true
		}
	}
	return false
}

func sanitizarErroParaModelo(raw []byte) string {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		return ""
	}
	masked := strings.TrimSpace(string(pkgpii.MaskJSONBytes([]byte(trimmed))))
	return pkgpii.TruncateSafe(masked, 500)
}

func podarURLCredenciada(s string) (string, bool) {
	if !ehURLAssinada(s) {
		return s, false
	}
	if i := strings.IndexByte(s, '?'); i > 0 {
		return s[:i] + "?[credenciais da URL removidas do contexto]", true
	}
	return s, false
}

func sanitizarRespostaParaModelo(raw []byte) []byte {
	var doc any
	if err := json.Unmarshal(raw, &doc); err != nil {
		return raw // não é JSON: devolve como veio
	}
	limpo, mudou := podarCamposDeDocumento(doc)
	if !mudou {
		return raw
	}
	out, err := json.Marshal(limpo)
	if err != nil {
		return raw
	}
	logger.Info("resposta sanitizada para o modelo",
		"antes_bytes", len(raw), "depois_bytes", len(out))
	return out
}

func podarCamposDeDocumento(v any) (any, bool) {
	changed := false
	switch t := v.(type) {
	case map[string]any:
		for k, val := range t {
			if s, ok := val.(string); ok {
				if camposDeDocumento[k] && len(s) >= limiarDeDocumento {
					t[k] = fmt.Sprintf("[documento omitido do contexto: %d caracteres]", len(s))
					changed = true
					continue
				}
				// URL com credencial é podada em QUALQUER campo: o segredo não
				// pode ir para o prompt nem para o histórico da conversa.
				if podada, mudou := podarURLCredenciada(s); mudou {
					t[k] = podada
					changed = true
					continue
				}
			}
			child, cChanged := podarCamposDeDocumento(val)
			if cChanged {
				changed = true
			}
			t[k] = child
		}
		return t, changed
	case []any:
		for i := range t {
			child, cChanged := podarCamposDeDocumento(t[i])
			if cChanged {
				changed = true
			}
			t[i] = child
		}
		return t, changed
	default:
		return v, false
	}
}

func doGatewayRequest(ctx context.Context, gatewayURL, method, endpoint string, body []byte) (int, []byte, error) {
	var reqBody io.Reader
	if body != nil {
		reqBody = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, gatewayURL+endpoint, reqBody)
	if err != nil {
		return 0, nil, err
	}
	if tenantID, ok := ctx.Value(tenantIDKey).(string); ok && tenantID != "" {
		req.Header.Set("X-Tenant-Id", tenantID)
	}
	if auth, ok := ctx.Value(authKey).(string); ok && auth != "" {
		req.Header.Set("Authorization", auth)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := gatewayHTTPClient.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	b, err := readBoundedBody(resp.Body, maxGatewayRespBytes)
	if err != nil {
		return resp.StatusCode, nil, err
	}
	return resp.StatusCode, b, nil
}

func isMaskedPlaceholderString(v string) bool {
	trimmed := strings.TrimSpace(v)
	if trimmed == "" {
		return false
	}
	return strings.Contains(trimmed, "*") || strings.Contains(trimmed, "•") ||
		strings.Contains(trimmed, "«PII:") ||
		trimmed == "<dado-protegido>" || trimmed == "<redacted>"
}

func containsMaskedPlaceholderRecursive(node any) bool {
	switch val := node.(type) {
	case string:
		return isMaskedPlaceholderString(val)
	case map[string]any:
		for _, child := range val {
			if containsMaskedPlaceholderRecursive(child) {
				return true
			}
		}
	case []any:
		for _, child := range val {
			if containsMaskedPlaceholderRecursive(child) {
				return true
			}
		}
	}
	return false
}

func rejectMaskedLeadArgs(args map[string]interface{}, keys ...string) string {
	for _, k := range keys {
		if containsMaskedPlaceholderRecursive(args[k]) {
			return fmt.Sprintf("invalid %s: masked placeholder cannot be persisted; provide the complete value", k)
		}
	}
	return ""
}

func pickAllowedArgs(args map[string]interface{}, allowedKeys ...string) map[string]interface{} {
	out := make(map[string]interface{}, len(allowedKeys))
	if args == nil {
		return out
	}
	for _, k := range allowedKeys {
		if v, ok := args[k]; ok && v != nil {
			out[k] = v
		}
	}
	return out
}

func normalizeCreateLeadArgs(args map[string]interface{}) {
	if args == nil {
		return
	}
	src := strings.ToLower(strings.TrimSpace(getStringArg(args, "source")))
	switch src {
	case "", "manual", "cadastro manual":
		args["source"] = "MANUAL"
	case "website", "site":
		args["source"] = "WEBSITE"
	case "referral", "indicacao", "indicação":
		args["source"] = "REFERRAL"
	case "social", "redes sociais", "instagram", "facebook", "whatsapp":
		args["source"] = "SOCIAL"
	case "campaign", "campanha", "ads":
		args["source"] = "CAMPAIGN"
	case "zap", "zap_imoveis", "zap imoveis":
		args["source"] = "ZAP_IMOVEIS"
	case "olx", "olx_grupo_zap":
		args["source"] = "OLX_GRUPO_ZAP"
	case "vivareal", "viva real":
		args["source"] = "VIVAREAL"
	case "other", "outro":
		args["source"] = "OTHER"
	default:
		args["source"] = strings.ToUpper(strings.TrimSpace(getStringArg(args, "source")))
	}

	if strings.TrimSpace(getStringArg(args, "role")) == "" {
		t := strings.ToLower(strings.TrimSpace(getStringArg(args, "type")))
		switch t {
		case "buyer", "comprador":
			args["role"] = "buyer"
		case "tenant", "inquilino", "locatario", "locatário":
			args["role"] = "tenant"
		case "owner", "landlord", "seller", "proprietario", "proprietário", "vendedor":
			args["role"] = "owner"
		case "guarantor", "fiador":
			args["role"] = "guarantor"
		}
	}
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

// dryRunResult returns a non-mutating preview payload for write tools when
// dry_run=true. Backends do not honor ?dry_run=true natively, so toca-mcp stops
// before issuing any mutating HTTP call.
func dryRunResult(toolName, method, endpoint string, payload any) *mcp.CallToolResult {
	out, _ := json.MarshalIndent(map[string]any{
		"dry_run":  true,
		"tool":     toolName,
		"method":   method,
		"endpoint": endpoint,
		"payload":  payload,
		"message":  "Prévia validada sem persistir alterações (dry_run=true).",
	}, "", "  ")
	return mcp.NewToolResultText(string(sanitizarRespostaParaModelo(out)))
}

func normalizeChecklistStatus(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "pending", "pendente":
		return "PENDING"
	case "uploaded", "enviado", "enviada":
		return "UPLOADED"
	case "approved", "aprovado", "aprovada":
		return "APPROVED"
	case "rejected", "rejeitado", "rejeitada":
		return "REJECTED"
	default:
		return strings.ToUpper(strings.TrimSpace(raw))
	}
}

func normalizeAppointmentArgs(args map[string]interface{}, isUpdate bool) {
	if args == nil {
		return
	}
	rawDate := strings.TrimSpace(getStringArg(args, "date"))
	if len(rawDate) > 10 && strings.Contains(rawDate, "T") {
		if t, err := time.Parse(time.RFC3339, rawDate); err == nil {
			loc, errLoc := time.LoadLocation("America/Sao_Paulo")
			if errLoc == nil {
				t = t.In(loc)
			}
			args["date"] = t.Format("2006-01-02")
			if strings.TrimSpace(getStringArg(args, "time")) == "" {
				args["time"] = t.Format("15:04")
			}
		} else {
			args["date"] = rawDate[:10]
			if len(rawDate) >= 16 && strings.TrimSpace(getStringArg(args, "time")) == "" {
				args["time"] = rawDate[11:16]
			}
		}
	}
	startTime := strings.TrimSpace(getStringArg(args, "time"))
	if !isUpdate && startTime == "" {
		startTime = "09:00"
		args["time"] = startTime
	}
	if startTime != "" && strings.TrimSpace(getStringArg(args, "end_time")) == "" {
		if st, err := time.Parse("15:04", startTime); err == nil {
			et := st.Add(time.Hour)
			if et.Day() != st.Day() || !et.After(st) {
				args["end_time"] = "23:59"
			} else {
				args["end_time"] = et.Format("15:04")
			}
		}
	}
	switch strings.ToLower(strings.TrimSpace(getStringArg(args, "type"))) {
	case "visit", "visita":
		args["type"] = "Visita"
	case "meeting", "reuniao", "reunião":
		args["type"] = "Reuniao"
	case "inspection", "vistoria":
		args["type"] = "Vistoria"
	case "signature", "signing", "assinatura":
		args["type"] = "Assinatura"
	case "handover", "delivery", "entrega":
		args["type"] = "Entrega"
	case "call", "ligacao", "ligação":
		args["type"] = "Ligacao"
	case "reminder", "lembrete":
		args["type"] = "Lembrete"
	case "other", "outro":
		args["type"] = "Outro"
	}
	switch strings.ToLower(strings.TrimSpace(getStringArg(args, "status"))) {
	case "pending", "pendente":
		args["status"] = "Pendente"
	case "rescheduled", "reagendado":
		args["status"] = "Reagendado"
	case "scheduled", "agendado":
		args["status"] = "Agendado"
	case "confirmed", "confirmado":
		args["status"] = "Confirmado"
	case "in_progress", "em andamento":
		args["status"] = "Em Andamento"
	case "completed", "done", "concluido", "concluído":
		args["status"] = "Concluido"
	case "cancelled", "canceled", "cancelado":
		args["status"] = "Cancelado"
	}
	switch strings.ToLower(strings.TrimSpace(getStringArg(args, "priority"))) {
	case "high", "alta":
		args["priority"] = "Alta"
	case "medium", "media", "média":
		args["priority"] = "Media"
	case "low", "baixa":
		args["priority"] = "Baixa"
	}
}

func normalizeInspectionArgs(args map[string]interface{}, isUpdate bool) {
	if args == nil {
		return
	}
	switch strings.ToLower(strings.TrimSpace(getStringArg(args, "type"))) {
	case "entry", "entrada":
		args["type"] = "ENTRY"
	case "exit", "saida", "saída":
		args["type"] = "EXIT"
	case "periodic", "periodica", "periódica", "manutencao", "manutenção", "maintenance":
		args["type"] = "PERIODIC"
	}
	switch strings.ToLower(strings.TrimSpace(getStringArg(args, "status"))) {
	case "scheduled", "agendada":
		args["status"] = "Agendada"
	case "in_progress", "em andamento":
		args["status"] = "Em Andamento"
	case "completed", "done", "concluida", "concluída":
		args["status"] = "Concluída"
	case "cancelled", "canceled", "cancelada":
		args["status"] = "Cancelada"
	}
	if !isUpdate && strings.TrimSpace(getStringArg(args, "time_zone")) == "" {
		args["time_zone"] = "America/Sao_Paulo"
	}
}

func buildCreatePropertyPayload(args map[string]interface{}) map[string]interface{} {
	listingType := strings.ToLower(strings.TrimSpace(getStringArg(args, "listing_type")))
	if listingType == "" {
		listingType = "sale"
	}
	condition := strings.ToLower(strings.TrimSpace(getStringArg(args, "condition")))
	if condition == "" {
		condition = "used"
	}
	pubStatus := strings.ToLower(strings.TrimSpace(getStringArg(args, "publication_status")))
	if pubStatus == "" {
		pubStatus = "published"
	}
	propType := strings.ToLower(strings.TrimSpace(getStringArg(args, "property_type")))
	if propType == "" {
		propType = strings.ToLower(strings.TrimSpace(getStringArg(args, "type")))
	}
	status := strings.ToLower(strings.TrimSpace(getStringArg(args, "status")))
	if status == "" {
		status = "available"
	}

	payload := map[string]interface{}{
		"title":              strings.TrimSpace(getStringArg(args, "title")),
		"property_type":      propType,
		"status":             status,
		"listing_type":       listingType,
		"condition":          condition,
		"publication_status": pubStatus,
	}
	if desc := strings.TrimSpace(getStringArg(args, "description")); desc != "" {
		payload["description"] = desc
	}

	price, _ := args["price"].(float64)
	if price > 0 {
		priceObj := map[string]interface{}{
			"current_amount": price,
			"currency":       "BRL",
		}
		if listingType == "rent" {
			payload["pricing"] = map[string]interface{}{"rent_price": priceObj}
		} else {
			payload["pricing"] = map[string]interface{}{"sale_price": priceObj}
		}
	}

	if bedrooms, ok := args["bedrooms"].(float64); ok && bedrooms >= 0 {
		payload["features"] = map[string]interface{}{"bedrooms": int(bedrooms)}
	}
	if area, ok := args["area"].(float64); ok && area > 0 {
		payload["areas"] = map[string]interface{}{"total": area}
	}

	addr := map[string]interface{}{}
	for _, k := range []string{"neighborhood", "city", "state", "street"} {
		if v := strings.TrimSpace(getStringArg(args, k)); v != "" {
			addr[k] = v
		}
	}
	if len(addr) > 0 {
		payload["address"] = addr
	}

	return payload
}

type propertySummary struct {
	ListingType string
	OwnerID     string
	SalePrice   float64
	RentPrice   float64
}

func fetchCurrentBrokerID(ctx context.Context, gatewayURL string) (string, *mcp.CallToolResult) {
	status, b, err := doGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/auth/me", nil)
	if err != nil {
		return "", mcp.NewToolResultError("failed to fetch broker identity")
	}
	if status >= 400 {
		return "", mcp.NewToolResultError(fmt.Sprintf("API Error (%d): %s", status, sanitizarErroParaModelo(b)))
	}
	var meWrap struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(b, &meWrap); err != nil {
		return "", mcp.NewToolResultError("invalid broker response payload")
	}
	brokerID := strings.TrimSpace(meWrap.Data.ID)
	if brokerID == "" {
		return "", mcp.NewToolResultError("broker id missing")
	}
	return brokerID, nil
}

func fetchPropertySummary(ctx context.Context, gatewayURL, propertyID string) (propertySummary, *mcp.CallToolResult) {
	status, pb, err := doGatewayRequest(ctx, gatewayURL, "GET", fmt.Sprintf("/api/v1/properties/%s", url.PathEscape(propertyID)), nil)
	if err != nil {
		return propertySummary{}, mcp.NewToolResultError("failed to fetch property")
	}
	if status >= 400 {
		return propertySummary{}, mcp.NewToolResultError(fmt.Sprintf("API Error (%d): %s", status, sanitizarErroParaModelo(pb)))
	}
	var propWrap struct {
		Data struct {
			ListingType string `json:"listing_type"`
			Owner       struct {
				ID string `json:"id"`
			} `json:"owner"`
			Owners []struct {
				ID string `json:"id"`
			} `json:"owners"`
			Pricing struct {
				SalePrice *struct {
					CurrentAmount float64 `json:"current_amount"`
				} `json:"sale_price"`
				RentPrice *struct {
					CurrentAmount float64 `json:"current_amount"`
				} `json:"rent_price"`
			} `json:"pricing"`
		} `json:"data"`
	}
	if err := json.Unmarshal(pb, &propWrap); err != nil {
		return propertySummary{}, mcp.NewToolResultError("invalid property response payload")
	}
	ownerID := strings.TrimSpace(propWrap.Data.Owner.ID)
	if ownerID == "" && len(propWrap.Data.Owners) > 0 {
		ownerID = strings.TrimSpace(propWrap.Data.Owners[0].ID)
	}
	var salePrice, rentPrice float64
	if propWrap.Data.Pricing.SalePrice != nil {
		salePrice = propWrap.Data.Pricing.SalePrice.CurrentAmount
	}
	if propWrap.Data.Pricing.RentPrice != nil {
		rentPrice = propWrap.Data.Pricing.RentPrice.CurrentAmount
	}
	return propertySummary{
		ListingType: propWrap.Data.ListingType,
		OwnerID:     ownerID,
		SalePrice:   salePrice,
		RentPrice:   rentPrice,
	}, nil
}

func getStringArg(args map[string]interface{}, key string) string {
	if args == nil {
		return ""
	}
	if v, ok := args[key].(string); ok {
		return v
	}
	return ""
}

func requestArgs(request mcp.CallToolRequest) map[string]interface{} {
	raw, ok := request.Params.Arguments.(map[string]interface{})
	if !ok || raw == nil {
		return map[string]interface{}{}
	}
	return maps.Clone(raw)
}

func requireStringArg(args map[string]interface{}, key string) (string, *mcp.CallToolResult) {
	v := strings.TrimSpace(getStringArg(args, key))
	if v == "" {
		return "", mcp.NewToolResultError(key + " is required")
	}
	return v, nil
}

func validateSafePathSegment(val, fieldName string) *mcp.CallToolResult {
	low := strings.ToLower(val)
	if val == "" || val == "." || val == ".." ||
		strings.ContainsAny(val, `/\`) ||
		strings.Contains(low, "%2f") || strings.Contains(low, "%5c") {
		return mcp.NewToolResultError("invalid " + fieldName)
	}
	for _, r := range val {
		if r < 0x20 || r == 0x7f {
			return mcp.NewToolResultError("invalid " + fieldName)
		}
	}
	return nil
}

func validateReportURL(raw string) *mcp.CallToolResult {
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil
	}
	for _, r := range s {
		if r <= 0x20 || r == 0x7f {
			return mcp.NewToolResultError("invalid report_url")
		}
	}
	u, err := url.Parse(s)
	if err != nil || u.Host == "" {
		return mcp.NewToolResultError("invalid report_url")
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "https" && scheme != "http" {
		return mcp.NewToolResultError("invalid report_url scheme")
	}
	return nil
}

func boundedPagination(args map[string]interface{}, defaultLimit, maxLimit float64) (float64, float64) {
	limit, ok := args["limit"].(float64)
	if !ok || limit <= 0 {
		limit = defaultLimit
	}
	if limit > maxLimit {
		limit = maxLimit
	}
	offset, ok := args["offset"].(float64)
	if !ok || offset < 0 {
		offset = 0
	}
	return limit, offset
}

func appendQueryParams(endpoint string, args map[string]interface{}, strKeys, numKeys, boolKeys []string) string {
	for _, k := range strKeys {
		if v := strings.TrimSpace(getStringArg(args, k)); v != "" {
			endpoint += "&" + k + "=" + url.QueryEscape(v)
		}
	}
	for _, k := range numKeys {
		if v, ok := args[k].(float64); ok {
			endpoint += "&" + k + "=" + url.QueryEscape(strconv.FormatFloat(v, 'f', -1, 64))
		}
	}
	for _, k := range boolKeys {
		if v, ok := args[k].(bool); ok {
			if v {
				endpoint += "&" + k + "=true"
			} else {
				endpoint += "&" + k + "=false"
			}
		}
	}
	return endpoint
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

// requireMinRole compara o rank VERIFICADO da sessão com o mínimo da tool.
//
// Antes da correção (achado C7) o rank vinha do papel lido de um JWT decodificado
// SEM verificação de assinatura — bastava forjar `app_metadata.user_role` para
// alcançar os tools de escrita. Agora o único rank considerado é o gravado por
// verifiedSessionContext a partir das claims verificadas pelo pkg/auth.
func requireMinRole(ctx context.Context, minRole string) error {
	rank := sessionRank(ctx)
	if rank <= 0 || rank < roleRank(minRole) {
		return fmt.Errorf("insufficient role")
	}
	return nil
}

// sessionRank devolve o rank verificado da sessão (0 quando não há).
func sessionRank(ctx context.Context) int {
	rank, _ := ctx.Value(userRankKey).(int)
	return rank
}

// rankFunctionalRole mapeia o papel funcional VERIFICADO
// (app_metadata.functional_role) para o mesmo rank de roleRank.
//
// Sem esta tradução o rank de escrita era inalcançável: o papel vinha do
// payload não verificado e o toca-auth grava `functional_role`, nunca
// `app_metadata.user_role` — então o único valor real era
// role:"authenticated" (rank 1) e os 22 tools de escrita (x-min-role "broker")
// ficavam negados para todo mundo, inclusive admin.
//
// Só os papéis que docs/features/ROLES-MATRIX.md descreve com escrita em
// CRM/operações alcançam o rank de escrita. financeiro, marketing, auditor,
// parceiro e cliente ficam em rank 1 (somente leitura): o MCP não tem
// granularidade para representar os writes parciais desses perfis, e negar é a
// falha segura.
func rankFunctionalRole(role string) int {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case "admin":
		return 4
	case "gestor":
		return 3
	case "corretor", "operacoes":
		return 2
	case "financeiro", "marketing", "auditor", "parceiro", "cliente":
		return 1
	default:
		return 0
	}
}

// rankFromVerifiedClaims é a ÚNICA derivação de papel do serviço. Recebe apenas
// valores extraídos de um token cuja assinatura foi verificada contra o JWKS do
// Supabase por pkg/auth.
func rankFromVerifiedClaims(userRole, permission, functionalRole string) int {
	return rankFromVerifiedClaimsWithBase(userRole, permission, functionalRole, "")
}

func rankFromVerifiedClaimsWithBase(userRole, permission, functionalRole, baseRole string) int {
	// Perfil root (owner/admin): mesma decisão de pkg/auth.IsRootProfile, que
	// libera tudo nos demais serviços do monorepo.
	if pkgAuth.IsRootProfile(permission) {
		return roleRank("admin")
	}
	if r := rankFunctionalRole(functionalRole); r > 0 {
		return r
	}
	if r := rankFunctionalRole(baseRole); r > 0 {
		return r
	}
	return roleRank(userRole)
}

// verifiedSessionContext monta o contexto que as tools recebem a partir das
// claims VERIFICADAS pelo middleware (pkg/auth), e não de headers.
//
// O tenant sai de appCtx.GetTenantID — valor que o middleware gravou a partir de
// `app_metadata.tenant_id` (com o fallback da claim legada `tenant_id`). O header
// X-Tenant-Id NÃO é lido aqui: era exatamente o vetor do achado C7.
func verifiedSessionContext(ctx context.Context, r *http.Request) context.Context {
	tenantID, _ := pkgcontext.GetTenantID(r.Context())
	functionalRole, _ := pkgcontext.GetFunctionalRole(r.Context())
	baseRole, _ := pkgcontext.GetBaseRole(r.Context())
	permission, _ := pkgcontext.GetUserPermission(r.Context())
	userRole, _ := pkgcontext.GetUserRole(r.Context())

	rank := rankFromVerifiedClaimsWithBase(userRole, permission, functionalRole, baseRole)
	effectiveRole := strings.ToLower(strings.TrimSpace(functionalRole))
	if rankFunctionalRole(effectiveRole) == 0 && rankFunctionalRole(baseRole) > 0 {
		effectiveRole = strings.ToLower(strings.TrimSpace(baseRole))
	}

	ctx = context.WithValue(ctx, tenantIDKey, tenantID)
	ctx = context.WithValue(ctx, userRoleKey, effectiveRole)
	ctx = context.WithValue(ctx, userPermKey, permission)
	ctx = context.WithValue(ctx, userRankKey, rank)
	if token, err := pkgcontext.GetAuthToken(r.Context()); err == nil && token != "" {
		ctx = context.WithValue(ctx, authKey, "Bearer "+token)
	}
	return ctx
}

// requireVerifiedTenant devolve 401 quando o token é válido mas não carrega
// tenant: sem tenant não há escopo para nenhuma tool.
func requireVerifiedTenant() gin.HandlerFunc {
	return func(c *gin.Context) {
		tenantID, _ := pkgcontext.GetTenantID(c.Request.Context())
		if strings.TrimSpace(tenantID) == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "token sem tenant"})
			return
		}
		c.Next()
	}
}

// filtrarToolsPorRank remove da listagem as tools que o rank VERIFICADO da
// sessão não alcança (o hook OnAfterListTools não tem acesso ao request, então
// usa o rank gravado no contexto da mensagem).
//
// Além do filtro por rank, aplica o RBAC por ferramenta (toolPermissions):
// tools com restrição de papel funcional são ocultadas para sessões que não
// satisfazem os requisitos — evitando que o modelo sugira ações impossíveis.
func filtrarToolsPorRank(ctx context.Context, result *mcp.ListToolsResult) {
	rank := sessionRank(ctx)
	if rank <= 0 || result == nil {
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
		if minRole != "" && rank < roleRank(minRole) {
			continue
		}
		// Filtro RBAC por ferramenta: oculta tools que a sessão não alcança.
		if req, hasReq := toolPermissions[t.Name]; hasReq {
			if err := checkToolPermission(ctx, t.Name, req); err != nil {
				continue
			}
		}
		filtered = append(filtered, t)
	}
	result.Tools = filtered
}

// ==========================================
// RBAC POR FERRAMENTA (P3-AI-RBAC-TOOL)
// ==========================================
//
// toolPermReq descreve o requisito de permissão de uma ferramenta específica.
// minRank é o rank mínimo (0 = sem restrição extra além de ai:use).
// allowedFunctionalRoles, quando não-vazio, lista os papéis funcionais que
// também têm acesso independentemente do rank (ex: "financeiro" para reads
// financeiros). Root profiles (IsRootProfile) sempre passam.
type toolPermReq struct {
	minRank               int
	allowedFunctionalRoles []string
}

// toolPermissions mapeia nome da ferramenta → requisito de permissão.
// Ferramentas ausentes do mapa requerem apenas rank ≥ 1 (ai:use — padrão).
//
// Categorias:
//   - Financeiro (leitura): minRank=1 mas somente roles financeiro/gestor/admin
//   - Financeiro (escrita futura): minRank=3 (gestor)
//   - CRM escrita avançada (gestor): minRank=3
//   - Admin: minRank=4
var toolPermissions = map[string]toolPermReq{
	// ── Financeiro leitura ─────────────────────────────────────────────────
	// Requerem papel funcional "financeiro" OU "auditor" (alinhado a
	// PermissionCatalog finance:read) OU rank ≥ 3 (gestor/admin).
	// Um corretor (rank=2) não deve ver dados financeiros brutos da imobiliária.
	"search_charges":            {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"search_transactions":       {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"search_transfers":          {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"search_invoices":           {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"get_financial_transactions":{minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"get_financial_charges":     {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"get_financial_transfers":   {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"get_financial_dashboard":   {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"get_financial_invoices":    {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"get_fiscal_reports":        {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"get_delinquency_aging":     {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},
	"get_financial_summary":     {minRank: 1, allowedFunctionalRoles: []string{"financeiro", "auditor", "gestor", "admin"}},

	// ── CRM operações sensíveis (gestor ou superior) ───────────────────────
	// create_contract e create_deal geram compromissos financeiros/jurídicos.
	"create_contract":                    {minRank: 3, allowedFunctionalRoles: nil},
	"create_deal":                        {minRank: 3, allowedFunctionalRoles: nil},
	"create_deal_from_lead_and_property": {minRank: 3, allowedFunctionalRoles: nil},

	// ── Operações destrutivas (gestor ou superior) ─────────────────────────
	"remove_deal_checklist_item": {minRank: 3, allowedFunctionalRoles: nil},
	"unlink_lead_from_property":  {minRank: 3, allowedFunctionalRoles: nil},

	// ── Configurações e dados de desempenho de corretores ──────────────────
	// Alinhado a PermissionCatalog brokers:read (admin, gestor, operacoes).
	"get_broker_performance": {minRank: 2, allowedFunctionalRoles: []string{"operacoes", "gestor", "admin"}},
	"get_company_settings":   {minRank: 3, allowedFunctionalRoles: nil},
}

// resourcePermissions enforces the same RBAC matrix on MCP resources as toolPermissions
// (stored separately so tool metadata alignment tests remain focused on registered tools).
var resourcePermissions = map[string]toolPermReq{
	"toca://crm/dashboard": {minRank: 1, allowedFunctionalRoles: []string{"corretor", "operacoes", "financeiro", "marketing", "auditor", "gestor", "admin"}},
}

// sessionFunctionalRole devolve o papel funcional VERIFICADO da sessão
// (gravado por verifiedSessionContext a partir de app_metadata.functional_role).
func sessionFunctionalRole(ctx context.Context) string {
	role, _ := ctx.Value(userRoleKey).(string)
	return strings.ToLower(strings.TrimSpace(role))
}

// sessionPermission devolve o campo permission VERIFICADO da sessão
// (usado para detectar root profiles via pkgAuth.IsRootProfile).
func sessionPermission(ctx context.Context) string {
	perm, _ := ctx.Value(userPermKey).(string)
	return perm
}

// checkToolPermission verifica se a sessão atual satisfaz o requisito da
// ferramenta. Devolve nil quando o acesso é permitido, ou um erro descritivo
// quando negado.
//
// Lógica:
//  1. Root profiles (IsRootProfile) sempre passam.
//  2. Se o rank da sessão ≥ req.minRank E não há allowedFunctionalRoles →
//     acesso permitido (rank sozinho é suficiente, como nas write tools).
//  3. Se há allowedFunctionalRoles: o papel funcional deve estar na lista OU
//     o rank deve ser ≥ 3 (gestor/admin supera qualquer restrição funcional).
func checkToolPermission(ctx context.Context, toolName string, req toolPermReq) error {
	// Root profiles passam sem restrição.
	if pkgAuth.IsRootProfile(sessionPermission(ctx)) {
		return nil
	}

	rank := sessionRank(ctx)

	// Rank mínimo não alcançado → negar independentemente do papel funcional.
	if rank < req.minRank {
		return fmt.Errorf("rank insuficiente para a ferramenta %q", toolName)
	}

	// Sem restrição de papel funcional: rank é suficiente.
	if len(req.allowedFunctionalRoles) == 0 {
		return nil
	}

	// Rank alto (gestor/admin = ≥ 3) supera restrições de papel funcional.
	if rank >= 3 {
		return nil
	}

	// Verifica se o papel funcional está na lista de permitidos.
	funcRole := sessionFunctionalRole(ctx)
	for _, allowed := range req.allowedFunctionalRoles {
		if funcRole == allowed {
			return nil
		}
	}

	return fmt.Errorf("papel funcional %q não autorizado para a ferramenta %q", funcRole, toolName)
}

// wrapWithRBAC envolve um handler com verificação RBAC por ferramenta.
// Deve ser aplicado ANTES de instrumentarFerramenta para que o log de timing
// não seja emitido quando o acesso for negado antes mesmo de chamar o backend.
func wrapWithRBAC(toolName string, h server.ToolHandlerFunc) server.ToolHandlerFunc {
	req, hasReq := toolPermissions[toolName]
	if !hasReq {
		// Sem requisito específico: handler passa direto.
		return h
	}
	return func(ctx context.Context, mcpReq mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := checkToolPermission(ctx, toolName, req); err != nil {
			logger.Warn("RBAC negou ferramenta", "tool", toolName, "motivo", err.Error())
			return mcp.NewToolResultError(fmt.Sprintf("acesso negado: %s", err.Error())), nil
		}
		return h(ctx, mcpReq)
	}
}

// instrumentarFerramenta registra o ciclo de cada chamada de ferramenta.
//
// Quando o cliente reporta "timeout waiting for SSE response", há duas causas
// possíveis e indistinguíveis sem log: a ferramenta não rodou, ou rodou e a
// resposta não chegou ao stream SSE. Este log separa as duas.
func instrumentarFerramenta(nome string, h server.ToolHandlerFunc) server.ToolHandlerFunc {
	return func(ctx context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		inicio := time.Now()
		logger.Info("ferramenta iniciando", "tool", nome)
		res, err := h(ctx, req)
		duracao := time.Since(inicio)
		if err != nil {
			logger.Error("ferramenta falhou", "tool", nome, "ms", duracao.Milliseconds(), "erro", err.Error())
			return res, err
		}
		logger.Info("ferramenta concluiu", "tool", nome, "ms", duracao.Milliseconds())
		return res, nil
	}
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

func newMCPCorePermissionClient(gatewayURL string) *clients.CoreClient {
	coreBaseURL := strings.TrimRight(os.Getenv("CORE_SERVICE_URL"), "/")
	if coreBaseURL == "" {
		coreBaseURL = strings.TrimRight(gatewayURL, "/")
	}
	return &clients.CoreClient{
		BaseURL:    coreBaseURL,
		HTTPClient: &http.Client{Timeout: 5 * time.Second},
	}
}

func main() {
	gatewayURL := os.Getenv("GATEWAY_URL")
	if gatewayURL == "" {
		gatewayURL = "http://gateway:8080"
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
		defer func() { _ = shutdown(context.Background()) }()
	} else {
		logger.Error("Failed to initialize OpenTelemetry", "error", err)
	}

	// P0/C7: o MESMO middleware de JWT dos outros serviços valida as rotas MCP,
	// então o JWKS é inicializado no boot. Reusa a precedência de pkg/config:
	// SUPABASE_JWKS_URL e, na ausência, SUPABASE_URL + o caminho padrão do
	// Supabase — que é o que o compose já injeta neste serviço.
	if err := pkgAuth.InitJWKS(jwksURLFromEnv()); err != nil {
		logger.Error("Failed to initialize JWKS — rotas MCP vão negar todo acesso", "error", err)
	}

	// P1/A2: registra no boot se o serviço está no modelo antigo (chave
	// compartilhada, sem allowlist de tenant) — em produção isso é alarme.
	pkgAuth.LogServiceKeyRollout()

	s := server.NewMCPServer(
		"toca-mcp",
		"1.0.0",
		server.WithToolCapabilities(false),
		server.WithHooks(mcpServerHooks()),
		server.WithLogging(),
	)

	registerCoreToolsAndResources(s, gatewayURL)

	if corpus, err := helpcorpus.Load(helpCorpusDir()); err != nil {
		logger.Error("Central de Ajuda indisponível — search_help/get_help_topic vão falhar", "error", err)
	} else {
		registerHelpTools(s, corpus)
		logger.Info("Central de Ajuda carregada", "topicos", len(corpus.Topics))
	}

	// Instrumenta TODAS as ferramentas registradas de uma vez.
	//
	// Feito aqui, e não em cada um dos 56 registros, para não poluir o código e
	// para que ferramentas adicionadas depois também sejam cobertas. Quando o
	// cliente reporta "timeout waiting for SSE response", há duas causas
	// possíveis e indistinguíveis sem log: a ferramenta não rodou, ou rodou e a
	// resposta não voltou pelo stream SSE.
	ferramentasRegistradas := s.ListTools()
	logger.Info("instrumentando ferramentas", "total", len(ferramentasRegistradas))
	for nome, st := range ferramentasRegistradas {
		handlerOriginal := st.Handler
		nome := nome
		s.AddTools(server.ServerTool{
			Tool:    st.Tool,
			Handler: instrumentarFerramenta(nome, wrapWithRBAC(nome, handlerOriginal)),
		})
	}

	// Set up Gin Router
	permissionProvider := pkgAuth.NewCorePermissionProvider(newMCPCorePermissionClient(gatewayURL))
	router := newRouter(newMCPSSEServer(s), permissionProvider)

	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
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

func registerCoreToolsAndResources(s *server.MCPServer, gatewayURL string) {

	s.AddTool(toolWithMeta(mcp.NewTool("get_company_settings",
		mcp.WithDescription("Fetch the active company settings and white-label preferences (Theme, Appearance) for the current tenant."),
	), "settings", "owner", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "owner"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		return makeGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/company-settings/appearance", nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_leads",
		mcp.WithDescription("Search for leads in the CRM based on specific criteria. Respects tenant RBAC policies."),
		mcp.WithString("status", mcp.Description("Filter by lead status (e.g. NEW, CONTACTED, QUALIFIED)")),
		mcp.WithString("status_in", mcp.Description("CSV list of lead statuses (e.g. NEW,CONTACTED,QUALIFIED)")),
		mcp.WithString("search", mcp.Description("Free-text search (name, email, phone, display_id, preferred_location)")),
		mcp.WithString("role", mcp.Description("Filter by lead role/type (buyer, seller, tenant, landlord)")),
		mcp.WithBoolean("is_client", mcp.Description("Filter by whether the lead is already a client")),
		mcp.WithString("display_id", mcp.Description("Exact match by DisplayID")),
		mcp.WithString("email", mcp.Description("Exact match by email")),
		mcp.WithString("phone", mcp.Description("Exact match by phone")),
		mcp.WithString("account_id", mcp.Description("Filter by AccountID")),
		mcp.WithString("contract_id", mcp.Description("Filter by ContractID")),
		mcp.WithString("source", mcp.Description("Filter by Source")),
		mcp.WithString("source_in", mcp.Description("CSV list of sources")),
		mcp.WithString("tag", mcp.Description("Filter by derived tag")),
		mcp.WithBoolean("qualified", mcp.Description("Shortcut for qualified statuses")),
		mcp.WithString("assigned_broker_id", mcp.Description("Filter by assigned broker ID")),
		mcp.WithBoolean("unassigned", mcp.Description("Filter for unassigned leads")),
		mcp.WithString("assigned_from", mcp.Description("AssignedAt >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("assigned_to", mcp.Description("AssignedAt <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("expires_before", mcp.Description("ExpiresAt <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("expires_after", mcp.Description("ExpiresAt >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithNumber("escalation_level_min", mcp.Description("EscalationLevel >= N")),
		mcp.WithNumber("roulette_retries_min", mcp.Description("RouletteRetries >= N")),
		mcp.WithString("tier_id", mcp.Description("Filter by SLARetries tier key")),
		mcp.WithString("created_from", mcp.Description("CreatedAt >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("created_to", mcp.Description("CreatedAt <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("updated_from", mcp.Description("UpdatedAt >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("updated_to", mcp.Description("UpdatedAt <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("last_interaction_from", mcp.Description("LastInteraction >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("last_interaction_to", mcp.Description("LastInteraction <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithNumber("stale_days", mcp.Description("LastInteraction < NOW() - N days")),
		mcp.WithString("property_id", mcp.Description("Filter by PropertyID in PropertyIDs array")),
		mcp.WithString("captacao_property_id", mcp.Description("Filter by CaptacaoPropertyID")),
		mcp.WithString("owner_lead_id", mcp.Description("Filter by OwnerLeadID")),
		mcp.WithBoolean("is_captacao", mcp.Description("CaptacaoPropertyID != ''")),
		mcp.WithString("interest_type", mcp.Description("Filter by property interest type")),
		mcp.WithString("interest_location", mcp.Description("ILIKE match on preferred location")),
		mcp.WithNumber("interest_min_price", mcp.Description("Min interest price")),
		mcp.WithNumber("interest_max_price", mcp.Description("Max interest price")),
		mcp.WithNumber("interest_bedrooms_min", mcp.Description("Min bedrooms")),
		mcp.WithNumber("interest_bathrooms_min", mcp.Description("Min bathrooms")),
		mcp.WithNumber("interest_parking_min", mcp.Description("Min parking")),
		mcp.WithNumber("interest_area_min", mcp.Description("Min area")),
		mcp.WithNumber("interest_area_max", mcp.Description("Max area")),
		mcp.WithString("note_search", mcp.Description("ILIKE match on history/details")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of leads to return")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 10, 50)
		endpoint := fmt.Sprintf("/api/v1/leads?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args,
			[]string{
				"status", "status_in", "search", "role",
				"display_id", "email", "phone", "account_id", "contract_id",
				"source", "source_in", "tag", "assigned_broker_id",
				"assigned_from", "assigned_to", "expires_before", "expires_after",
				"tier_id", "created_from", "created_to", "updated_from", "updated_to",
				"last_interaction_from", "last_interaction_to",
				"property_id", "captacao_property_id", "owner_lead_id",
				"interest_type", "interest_location", "note_search",
			},
			[]string{
				"escalation_level_min", "roulette_retries_min", "stale_days",
				"interest_min_price", "interest_max_price",
				"interest_bedrooms_min", "interest_bathrooms_min", "interest_parking_min",
				"interest_area_min", "interest_area_max",
			},
			[]string{"is_client", "qualified", "unassigned", "is_captacao"},
		)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_properties",
		mcp.WithDescription("Search for properties in the inventory. Returns available real estate units based on filters."),
		mcp.WithString("q", mcp.Description("Free-text query (bairro, endereço, título, etc.)")),
		mcp.WithString("address", mcp.Description("ILIKE match on address/street")),
		mcp.WithString("neighborhood", mcp.Description("ILIKE match on neighborhood")),
		mcp.WithString("city", mcp.Description("ILIKE match on city")),
		mcp.WithString("state", mcp.Description("ILIKE match on state")),
		mcp.WithString("zip_code", mcp.Description("Exact match on zip code/postal code")),
		mcp.WithString("status", mcp.Description("Filter by status (e.g. available, sold, rented)")),
		mcp.WithString("type", mcp.Description("Filter by property type (e.g. apartment, house, commercial)")),
		mcp.WithString("listing_type", mcp.Description("Filter by listing type (rent, sale)")),
		mcp.WithNumber("min_price", mcp.Description("Minimum price")),
		mcp.WithNumber("max_price", mcp.Description("Maximum price")),
		mcp.WithNumber("min_bedrooms", mcp.Description("Minimum bedrooms")),
		mcp.WithNumber("min_bathrooms", mcp.Description("Minimum bathrooms")),
		mcp.WithNumber("min_area", mcp.Description("Minimum area (m²)")),
		mcp.WithNumber("max_area", mcp.Description("Maximum area (m²)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of properties to return")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "inventory", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 10, 50)
		endpoint := fmt.Sprintf("/api/v1/properties?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args,
			[]string{"q", "address", "neighborhood", "city", "state", "zip_code", "status", "type", "listing_type"},
			[]string{"min_price", "max_price", "min_area", "max_area"},
			nil,
		)
		if v, ok := args["min_bedrooms"].(float64); ok {
			if v < 0 || math.IsNaN(v) || math.IsInf(v, 0) || v != math.Trunc(v) {
				return mcp.NewToolResultError("invalid min_bedrooms: must be a non-negative whole integer"), nil
			}
			endpoint += fmt.Sprintf("&min_bedrooms=%d", int(v))
		}
		if v, ok := args["min_bathrooms"].(float64); ok {
			if v < 0 || math.IsNaN(v) || math.IsInf(v, 0) || v != math.Trunc(v) {
				return mcp.NewToolResultError("invalid min_bathrooms: must be a non-negative whole integer"), nil
			}
			endpoint += fmt.Sprintf("&min_bathrooms=%d", int(v))
		}
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_brokers",
		mcp.WithDescription("Search for brokers in the CRM based on specific criteria. Respects tenant RBAC policies."),
		mcp.WithString("search", mcp.Description("Free-text search (name, email)")),
		mcp.WithString("specialty", mcp.Description("CSV list of specialties (array contains)")),
		mcp.WithString("region", mcp.Description("CSV list of regions (array contains)")),
		mcp.WithBoolean("active", mcp.Description("Filter by Active")),
		mcp.WithBoolean("paused", mcp.Description("Filter by Paused")),
		mcp.WithString("role", mcp.Description("Filter by Role")),
		mcp.WithBoolean("is_priority", mcp.Description("Filter by IsPriority")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of brokers to return")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 10, 50)
		endpoint := fmt.Sprintf("/api/v1/brokers?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args,
			[]string{"search", "specialty", "region", "role"},
			nil,
			[]string{"active", "paused", "is_priority"},
		)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_broker_by_id",
		mcp.WithDescription("Fetch a single broker by its ID."),
		mcp.WithString("broker_id", mcp.Required(), mcp.Description("Broker ID")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		brokerID, errRes := requireStringArg(args, "broker_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/brokers/%s", url.PathEscape(brokerID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_lead_by_email",
		mcp.WithDescription("Fetch a single lead by its email (exact match)."),
		mcp.WithString("email", mcp.Required(), mcp.Description("Lead email")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		email, errRes := requireStringArg(args, "email")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/leads/by-email/%s", url.PathEscape(email))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_lead_by_phone",
		mcp.WithDescription("Fetch a single lead by its phone (exact match)."),
		mcp.WithString("phone", mcp.Required(), mcp.Description("Lead phone")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		phone, errRes := requireStringArg(args, "phone")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/leads/by-phone/%s", url.PathEscape(phone))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_lead_by_display_id",
		mcp.WithDescription("Fetch a single lead by its display_id (exact match)."),
		mcp.WithString("display_id", mcp.Required(), mcp.Description("Lead display ID")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		displayID, errRes := requireStringArg(args, "display_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/leads/by-display-id/%s", url.PathEscape(displayID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_lead_by_id",
		mcp.WithDescription("Fetch a single lead by its ID (includes full details and history when available)."),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("Lead ID")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		if maskedErr := rejectMaskedLeadArgs(args, "name", "email", "phone", "document", "address", "company_name"); maskedErr != "" {
			return mcp.NewToolResultError(maskedErr), nil
		}
		leadID, errRes := requireStringArg(args, "lead_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/leads/%s", url.PathEscape(leadID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_property_by_id",
		mcp.WithDescription("Fetch a single property by its ID (includes owners and related entities when available)."),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("Property ID")),
	), "inventory", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		propertyID, errRes := requireStringArg(args, "property_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/properties/%s", url.PathEscape(propertyID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_deals",
		mcp.WithDescription("Search for deals/negotiations based on specific criteria. Respects tenant RBAC policies."),
		mcp.WithString("status", mcp.Description("Filter by deal status (NEGOTIATION, PROPOSAL, ANALYSIS, CONTRACT, CONVERTED, CANCELLED)")),
		mcp.WithString("type", mcp.Description("Filter by deal type (SALE, RENT)")),
		mcp.WithNumber("min_value", mcp.Description("Minimum deal value")),
		mcp.WithNumber("max_value", mcp.Description("Maximum deal value")),
		mcp.WithString("property_id", mcp.Description("Filter by property_id")),
		mcp.WithString("property_address", mcp.Description("ILIKE match on property address")),
		mcp.WithString("party_name", mcp.Description("ILIKE match on party name")),
		mcp.WithString("party_email", mcp.Description("ILIKE match on party/signer email")),
		mcp.WithString("lead_id", mcp.Description("Filter by party lead_id")),
		mcp.WithString("customer_id", mcp.Description("Filter by customer lead ID")),
		mcp.WithString("broker_id", mcp.Description("Filter by broker_id")),
		mcp.WithString("created_from", mcp.Description("CreatedAt >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("created_to", mcp.Description("CreatedAt <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("search", mcp.Description("Free-text search (property address + party name)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of deals to return")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "deals", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 10, 50)
		endpoint := fmt.Sprintf("/api/v1/deals?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args,
			[]string{"status", "type", "property_id", "property_address", "party_name", "party_email", "lead_id", "customer_id", "broker_id", "created_from", "created_to", "search"},
			[]string{"min_value", "max_value"},
			nil,
		)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_deal_by_id",
		mcp.WithDescription("Fetch a deal/negotiation by its ID, including current stage and key fields."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("Deal ID")),
	), "deals", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		dealID, errRes := requireStringArg(args, "deal_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/deals/%s", url.PathEscape(dealID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_deal_guarantee",
		mcp.WithDescription("Fetch the active rental guarantee, pricing layers (base rent, package, tenant monthly total, move-in estimate), legal warnings, and accepted options for a rental deal. Internal credit-bureau/rejection details are automatically redacted."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("Rental deal ID")),
	), "deals", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		dealID, errRes := requireStringArg(args, "deal_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/deals/%s/guarantee", url.PathEscape(dealID))
		status, body, err := doGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
		if err != nil {
			return mcp.NewToolResultError(fmt.Sprintf("Failed to fetch deal guarantee: %v", err)), nil
		}
		if status < 200 || status >= 300 {
			msg := string(body)
			if len(msg) > 300 {
				msg = msg[:300]
			}
			return mcp.NewToolResultError(fmt.Sprintf("API returned %d: %s", status, msg)), nil
		}
		var parsed map[string]any
		if err := json.Unmarshal(body, &parsed); err != nil {
			return mcp.NewToolResultError(fmt.Sprintf("Failed to parse deal guarantee response: %v", err)), nil
		}
		stripSensitiveGuaranteeFields(parsed)
		clean, err := json.Marshal(parsed)
		if err != nil {
			return mcp.NewToolResultError(fmt.Sprintf("Failed to encode sanitized deal guarantee: %v", err)), nil
		}
		return mcp.NewToolResultText(string(clean)), nil
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_contract_by_id",
		mcp.WithDescription("Fetch a contract by its ID."),
		mcp.WithString("contract_id", mcp.Required(), mcp.Description("Contract ID")),
	), "contracts", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		contractID, errRes := requireStringArg(args, "contract_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/contracts/%s", url.PathEscape(contractID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("list_contract_templates",
		mcp.WithDescription("List all contract templates available for the current tenant."),
	), "contracts", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		return makeGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/contract-templates", nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_contract_template_by_id",
		mcp.WithDescription("Fetch a contract template by its ID, including template metadata and placeholders (binary DOCX content omitted from AI context)."),
		mcp.WithString("template_id", mcp.Required(), mcp.Description("Contract template ID")),
	), "contracts", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		templateID, errRes := requireStringArg(args, "template_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/contract-templates/%s", url.PathEscape(templateID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_calendar_events",
		mcp.WithDescription("Fetch upcoming appointments, visits, and meetings from the calendar."),
		mcp.WithNumber("limit", mcp.Description("Maximum number of events to return")),
	), "calendar", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, _ := boundedPagination(args, 10, 100)
		endpoint := fmt.Sprintf("/api/v1/appointments?limit=%v", limit)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_appointments",
		mcp.WithDescription("Search calendar appointments using filters and free-text search."),
		mcp.WithString("scope", mcp.Description("Visibility scope: own (default) or team (managers/admins only)")),
		mcp.WithString("agent_id", mcp.Description("Filter by agent_id (effective with scope=team)")),
		mcp.WithString("lead_id", mcp.Description("Filter by lead_id")),
		mcp.WithString("property_id", mcp.Description("Filter by property_id")),
		mcp.WithString("status", mcp.Description("Filter by status (Pendente, Reagendado, Agendado, Confirmado, Em Andamento, Concluido, Cancelado)")),
		mcp.WithString("type", mcp.Description("Filter by type (Visita, Reuniao, Vistoria, Assinatura, Entrega, Ligacao, Lembrete, Outro)")),
		mcp.WithString("priority", mcp.Description("Filter by priority (Alta, Media, Baixa)")),
		mcp.WithString("client_name", mcp.Description("ILIKE match on client")),
		mcp.WithString("agent_name", mcp.Description("ILIKE match on agent")),
		mcp.WithString("start_date", mcp.Description("Start date (YYYY-MM-DD)")),
		mcp.WithString("end_date", mcp.Description("End date (YYYY-MM-DD)")),
		mcp.WithString("search", mcp.Description("Free-text search (title, client, agent)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of appointments to return")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "calendar", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 10, 50)
		endpoint := fmt.Sprintf("/api/v1/appointments?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args,
			[]string{"scope", "agent_id", "lead_id", "property_id", "status", "type", "priority", "client_name", "agent_name", "start_date", "end_date", "search"},
			nil,
			nil,
		)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_appointment_by_id",
		mcp.WithDescription("Fetch a single appointment by its ID."),
		mcp.WithString("appointment_id", mcp.Required(), mcp.Description("Appointment ID")),
	), "calendar", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		appointmentID, errRes := requireStringArg(args, "appointment_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/appointments/%s", url.PathEscape(appointmentID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_deals_pipeline",
		mcp.WithDescription("Fetch the deals (Esteira Digital) in the negotiation pipeline."),
		mcp.WithString("status", mcp.Description("Filter by deal stage (NEGOTIATION, PROPOSAL, ANALYSIS, CONTRACT, CONVERTED, CANCELLED)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of deals to return (default 20, max 50)")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "deals", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 20, 50)
		endpoint := fmt.Sprintf("/api/v1/deals?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args, []string{"status"}, nil, nil)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	// ==========================================
	// READ TOOLS (Financeiro)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("search_charges",
		mcp.WithDescription("Search accounts receivable (charges) such as rent, installments, or fees."),
		mcp.WithString("contract_id", mcp.Description("Filter by contract ID")),
		mcp.WithString("deal_id", mcp.Description("Filter by deal ID")),
		mcp.WithString("customer_id", mcp.Description("Filter by customer ID")),
		mcp.WithString("party_id", mcp.Description("Filter by party ID")),
		mcp.WithString("customer_name", mcp.Description("ILIKE match on customer name")),
		mcp.WithString("reference_month", mcp.Description("Filter by billing reference month (YYYY-MM)")),
		mcp.WithString("status", mcp.Description("Filter by status (e.g. PENDING, PAID, OVERDUE)")),
		mcp.WithNumber("min_amount", mcp.Description("Minimum amount")),
		mcp.WithNumber("max_amount", mcp.Description("Maximum amount")),
		mcp.WithString("due_from", mcp.Description("Due date >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("due_to", mcp.Description("Due date <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("paid_from", mcp.Description("Paid at >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("paid_to", mcp.Description("Paid at <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("payment_method", mcp.Description("Filter by payment method")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of charges to return")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 10, 50)
		endpoint := fmt.Sprintf("/api/v1/charges?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args,
			[]string{"contract_id", "deal_id", "customer_id", "party_id", "customer_name", "reference_month", "status", "due_from", "due_to", "paid_from", "paid_to", "payment_method"},
			[]string{"min_amount", "max_amount"},
			nil,
		)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_transactions",
		mcp.WithDescription("Search financial transactions (cash flow, income, expenses) for the active tenant."),
		mcp.WithString("contract_id", mcp.Description("Filter by contract ID")),
		mcp.WithString("category", mcp.Description("Filter by category")),
		mcp.WithString("type", mcp.Description("Filter by type (income, expense)")),
		mcp.WithNumber("min_amount", mcp.Description("Minimum amount")),
		mcp.WithNumber("max_amount", mcp.Description("Maximum amount")),
		mcp.WithString("date_from", mcp.Description("Date >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("date_to", mcp.Description("Date <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("status", mcp.Description("Filter by status")),
		mcp.WithString("description", mcp.Description("ILIKE match on description")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of transactions to return")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 10, 50)
		endpoint := fmt.Sprintf("/api/v1/transactions?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args,
			[]string{"contract_id", "category", "type", "date_from", "date_to", "status", "description"},
			[]string{"min_amount", "max_amount"},
			nil,
		)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_transfers",
		mcp.WithDescription("Search transfers/repasses to property owners or broker payouts."),
		mcp.WithString("owner_id", mcp.Description("Filter by property owner ID")),
		mcp.WithString("broker_id", mcp.Description("Filter by broker ID")),
		mcp.WithString("contract_id", mcp.Description("Filter by contract ID")),
		mcp.WithString("reference_month", mcp.Description("Filter by reference month (YYYY-MM)")),
		mcp.WithString("status", mcp.Description("Filter by status (PENDING, TRANSFERRED, FAILED)")),
		mcp.WithNumber("min_amount", mcp.Description("Minimum amount")),
		mcp.WithNumber("max_amount", mcp.Description("Maximum amount")),
		mcp.WithString("date_from", mcp.Description("Created date >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("date_to", mcp.Description("Created date <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of transfers to return")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 10, 50)
		endpoint := fmt.Sprintf("/api/v1/transfers?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args,
			[]string{"owner_id", "broker_id", "contract_id", "reference_month", "status", "date_from", "date_to"},
			[]string{"min_amount", "max_amount"},
			nil,
		)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_invoices",
		mcp.WithDescription("Search financial invoices (faturas)."),
		mcp.WithString("customer_id", mcp.Description("Filter by customer/payer ID")),
		mcp.WithString("customer_name", mcp.Description("ILIKE match on customer name")),
		mcp.WithString("reference_id", mcp.Description("Filter by reference ID")),
		mcp.WithString("status", mcp.Description("Filter by invoice status (DRAFT, PENDING, PAID, OVERDUE, CANCELLED)")),
		mcp.WithNumber("min_amount", mcp.Description("Minimum amount")),
		mcp.WithNumber("max_amount", mcp.Description("Maximum amount")),
		mcp.WithString("issued_from", mcp.Description("Issued date >= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithString("issued_to", mcp.Description("Issued date <= (RFC3339 or YYYY-MM-DD)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of invoices to return")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 10, 50)
		endpoint := fmt.Sprintf("/api/v1/invoices?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args,
			[]string{"customer_id", "customer_name", "reference_id", "status", "issued_from", "issued_to"},
			[]string{"min_amount", "max_amount"},
			nil,
		)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_financial_transactions",
		mcp.WithDescription("Fetch financial transactions (cash flow, income, expenses) for the active tenant."),
		mcp.WithString("contract_id", mcp.Description("Filter by a specific contract ID")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of transactions to return (default 50)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, _ := boundedPagination(args, 50, 100)
		endpoint := fmt.Sprintf("/api/v1/transactions?limit=%v", limit)
		endpoint = appendQueryParams(endpoint, args, []string{"contract_id"}, nil, nil)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_financial_charges",
		mcp.WithDescription("Fetch accounts receivable (charges) such as rent, installments, or fees."),
		mcp.WithString("status", mcp.Description("Filter by status (e.g. PENDING, PAID, OVERDUE)")),
		mcp.WithString("contract_id", mcp.Description("Filter by contract ID")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of charges to return (default 50)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, _ := boundedPagination(args, 50, 100)
		endpoint := fmt.Sprintf("/api/v1/charges?limit=%v", limit)
		endpoint = appendQueryParams(endpoint, args, []string{"status", "contract_id"}, nil, nil)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_financial_transfers",
		mcp.WithDescription("Fetch accounts payable (transfers/repasses) to property owners or broker commissions."),
		mcp.WithString("status", mcp.Description("Filter by status (e.g. PENDING, TRANSFERRED, FAILED)")),
		mcp.WithString("owner_id", mcp.Description("Filter by property owner ID")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of transfers to return (default 50)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, _ := boundedPagination(args, 50, 100)
		endpoint := fmt.Sprintf("/api/v1/transfers?limit=%v", limit)
		endpoint = appendQueryParams(endpoint, args, []string{"status", "owner_id"}, nil, nil)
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
		args := requestArgs(request)
		q := url.Values{}
		if v := strings.TrimSpace(getStringArg(args, "status")); v != "" {
			q.Set("status", v)
		}
		if v := strings.TrimSpace(getStringArg(args, "reference_id")); v != "" {
			q.Set("reference_id", v)
		}
		endpoint := "/api/v1/invoices"
		if encoded := q.Encode(); encoded != "" {
			endpoint += "?" + encoded
		}
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_fiscal_reports",
		mcp.WithDescription("Fetch the consolidated fiscal and tax reports history (e.g. DIMOB, DRE)."),
		mcp.WithString("type", mcp.Description("Filter by fiscal report type (e.g. DIMOB, DRE, SPED)")),
		mcp.WithString("year", mcp.Description("Filter by fiscal reference year (YYYY)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of reports to return (default 20)")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "fiscal", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 20, 100)
		endpoint := fmt.Sprintf("/api/v1/fiscal/reports?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args, []string{"type", "year"}, nil, nil)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_delinquency_aging",
		mcp.WithDescription("Fetch the detailed aging report of overdue debts (inadimplência por período)."),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		return makeGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/delinquency/aging", nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_financial_summary",
		mcp.WithDescription("Fetch the consolidated financial report summary (receivables, withdrawals, distributions, and delinquency) for a date range."),
		mcp.WithString("from", mcp.Description("Optional period start date (YYYY-MM-DD or RFC3339)")),
		mcp.WithString("to", mcp.Description("Optional period end date (YYYY-MM-DD or RFC3339)")),
	), "finance", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		endpoint := appendQueryParams("/api/v1/reports/financial/summary?1=1", args, []string{"from", "to"}, nil, nil)
		endpoint = strings.Replace(endpoint, "?1=1&", "?", 1)
		endpoint = strings.TrimSuffix(endpoint, "?1=1")
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	// ==========================================
	// READ TOOLS (Contratos e Documentos - Esteira Digital)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("get_contracts",
		mcp.WithDescription("Fetch contracts, optionally filtering by deal ID, property ID, status, or contract type."),
		mcp.WithString("deal_id", mcp.Description("Filter contracts by a specific deal/negotiation ID")),
		mcp.WithString("property_id", mcp.Description("Filter contracts by property ID")),
		mcp.WithString("type", mcp.Description("Filter by contract type (venda, locacao)")),
		mcp.WithString("status", mcp.Description("Filter by contract status (draft, pending_signature, signed, active, terminated)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of contracts to return (default 20)")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "contracts", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		if dealID := strings.TrimSpace(getStringArg(args, "deal_id")); dealID != "" {
			return makeGatewayRequest(ctx, gatewayURL, "GET", fmt.Sprintf("/api/v1/deals/%s/contracts", url.PathEscape(dealID)), nil)
		}
		limit, offset := boundedPagination(args, 20, 100)
		endpoint := fmt.Sprintf("/api/v1/contracts?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args, []string{"property_id", "type", "status"}, nil, nil)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_documents",
		mcp.WithDescription("Fetch files from the central document repository, optionally filtering by entity or contract."),
		mcp.WithString("entity_type", mcp.Description("Filter by entity type (property, lead, deal, contract)")),
		mcp.WithString("entity_id", mcp.Description("Filter by specific entity ID")),
		mcp.WithString("contract_id", mcp.Description("Filter by contract ID")),
		mcp.WithString("category", mcp.Description("Filter by document category")),
		mcp.WithString("status", mcp.Description("Filter by status")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of documents to return (default 20)")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "documents", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		eType := strings.TrimSpace(getStringArg(args, "entity_type"))
		eID := strings.TrimSpace(getStringArg(args, "entity_id"))
		if eType != "" && eID != "" {
			if errRes := validateSafePathSegment(eType, "entity_type"); errRes != nil {
				return errRes, nil
			}
			if errRes := validateSafePathSegment(eID, "entity_id"); errRes != nil {
				return errRes, nil
			}
			endpoint := fmt.Sprintf("/api/v1/documents/entity/%s/%s", url.PathEscape(eType), url.PathEscape(eID))
			return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
		}
		limit, offset := boundedPagination(args, 20, 100)
		endpoint := fmt.Sprintf("/api/v1/documents?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args, []string{"entity_type", "contract_id", "category", "status"}, nil, nil)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	// ==========================================
	// READ TOOLS (CRM - Corretores, Match e Estatísticas)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("get_brokers",
		mcp.WithDescription("Fetch the list of brokers (corretores) registered in the real estate agency."),
		mcp.WithNumber("limit", mcp.Description("Maximum number of brokers to return (default 50, max 100)")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 50, 100)
		endpoint := fmt.Sprintf("/api/v1/brokers?limit=%v&offset=%v", limit, offset)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_broker_performance",
		mcp.WithDescription("Fetch performance metrics and statistics for a specific broker."),
		mcp.WithString("broker_id", mcp.Required(), mcp.Description("The ID of the broker")),
	), "crm", "broker", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		brokerID, errRes := requireStringArg(args, "broker_id")
		if errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/brokers/%s/performance", url.PathEscape(brokerID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_matched_properties",
		mcp.WithDescription("Find compatible properties in the inventory matching a lead's property_interest preferences (budget, type, location, bedrooms)."),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("Lead ID")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of matches to return (default 10, max 30)")),
	), "crm", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		leadID, errRes := requireStringArg(args, "lead_id")
		if errRes != nil {
			return errRes, nil
		}
		limit, _ := boundedPagination(args, 10, 30)
		endpoint := fmt.Sprintf("/api/v1/leads/%s/matched-properties?limit=%v", url.PathEscape(leadID), limit)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_deal_stats",
		mcp.WithDescription("Fetch active negotiation stats (proposal counts, monthly sales value) from the pipeline."),
	), "deals", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		return makeGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/deals/stats", nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("list_checklist_templates",
		mcp.WithDescription("List available deal checklist templates (buy/rent document requirements) for applying to deals."),
	), "deals", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		return makeGatewayRequest(ctx, gatewayURL, "GET", "/api/v1/checklist-templates", nil)
	})

	// ==========================================
	// READ TOOLS (Operações - Vistorias e Chamados)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("search_inspections",
		mcp.WithDescription("Search property inspections (vistorias) by property, contract, status, or type."),
		mcp.WithString("property_id", mcp.Description("Filter by property ID")),
		mcp.WithString("contract_id", mcp.Description("Filter by contract ID")),
		mcp.WithString("status", mcp.Description("Filter by status (Agendada, Em Andamento, Concluída, Cancelada)")),
		mcp.WithString("type", mcp.Description("Filter by type (ENTRY, EXIT, PERIODIC)")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of inspections to return (default 20, max 50)")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "operations", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 20, 50)
		endpoint := fmt.Sprintf("/api/v1/inspections?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args, []string{"property_id", "contract_id", "status", "type"}, nil, nil)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_inspection_by_id",
		mcp.WithDescription("Fetch a single property inspection (vistoria) by its ID, including findings and report status."),
		mcp.WithString("inspection_id", mcp.Required(), mcp.Description("Inspection ID")),
	), "operations", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		inspectionID, errRes := requireStringArg(args, "inspection_id")
		if errRes != nil {
			return errRes, nil
		}
		if errRes := validateSafePathSegment(inspectionID, "inspection_id"); errRes != nil {
			return errRes, nil
		}
		endpoint := fmt.Sprintf("/api/v1/inspections/%s", url.PathEscape(inspectionID))
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("search_tickets",
		mcp.WithDescription("Search support and operations tickets (chamados) by status, type, deal, or assignee."),
		mcp.WithString("status", mcp.Description("Filter by status (open, in_progress, resolved, closed)")),
		mcp.WithString("type", mcp.Description("Filter by ticket type")),
		mcp.WithString("deal_id", mcp.Description("Filter by deal ID")),
		mcp.WithString("assignee_id", mcp.Description("Filter by assignee account ID")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of tickets to return (default 20, max 50)")),
		mcp.WithNumber("offset", mcp.Description("Offset for pagination (default 0)")),
	), "operations", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := requestArgs(request)
		limit, offset := boundedPagination(args, 20, 50)
		endpoint := fmt.Sprintf("/api/v1/tickets?limit=%v&offset=%v", limit, offset)
		endpoint = appendQueryParams(endpoint, args, []string{"status", "type", "deal_id", "assignee_id"}, nil, nil)
		return makeGatewayRequest(ctx, gatewayURL, "GET", endpoint, nil)
	})

	// ==========================================
	// WRITE TOOLS (Ações de Negócios e Documentos)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("create_property",
		mcp.WithDescription("Add a new property to the real estate inventory."),
		mcp.WithString("title", mcp.Required(), mcp.Description("Property title or short description")),
		mcp.WithString("type", mcp.Required(), mcp.Description("Property type (apartment, house, land, commercial)")),
		mcp.WithString("status", mcp.Required(), mcp.Description("Current workflow status (available, published, in_portfolio, negotiating, sold, rented)")),
		mcp.WithNumber("price", mcp.Required(), mcp.Description("Listing price in BRL")),
		mcp.WithString("listing_type", mcp.Description("Listing type: sale (default), rent, or exchange")),
		mcp.WithString("condition", mcp.Description("Condition: new, used (default), or under_construction")),
		mcp.WithString("publication_status", mcp.Description("Publication status: published (default) or draft")),
		mcp.WithNumber("bedrooms", mcp.Description("Number of bedrooms")),
		mcp.WithNumber("area", mcp.Description("Total area in square meters")),
		mcp.WithString("neighborhood", mcp.Description("Neighborhood (bairro)")),
		mcp.WithString("city", mcp.Description("City")),
		mcp.WithString("state", mcp.Description("State UF (e.g. SP)")),
		mcp.WithString("description", mcp.Description("Full property description")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "inventory", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		if _, errRes := requireStringArg(args, "title"); errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := buildCreatePropertyPayload(args)
		if dryRun {
			return dryRunResult("create_property", "POST", "/api/v1/properties", payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "POST", "/api/v1/properties", body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("add_property_owner",
		mcp.WithDescription("Link an existing lead/contact as the owner of a specific property."),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("The ID of the property")),
		mcp.WithString("owner_id", mcp.Required(), mcp.Description("The ID of the lead who owns the property")),
		mcp.WithString("owner_type", mcp.Description("Owner entity type: person (default) or company")),
		mcp.WithNumber("percentage", mcp.Description("Ownership percentage (default 100)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "inventory", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		propertyID, errRes := requireStringArg(args, "property_id")
		if errRes != nil {
			return errRes, nil
		}
		ownerID, errRes := requireStringArg(args, "owner_id")
		if errRes != nil {
			return errRes, nil
		}
		ownerType := strings.ToLower(strings.TrimSpace(getStringArg(args, "owner_type")))
		if ownerType != "company" {
			ownerType = "person"
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := map[string]interface{}{
			"owner_id":   ownerID,
			"owner_type": ownerType,
		}
		if pct, ok := args["percentage"]; ok {
			payload["percentage"] = pct
		} else {
			payload["percentage"] = 100
		}
		endpoint := fmt.Sprintf("/api/v1/properties/%s/owners", url.PathEscape(propertyID))
		if dryRun {
			return dryRunResult("add_property_owner", "POST", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "POST", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_deal",
		mcp.WithDescription("Start a new deal/negotiation in the Esteira Digital pipeline (auto-resolves owner_id and broker_id if omitted)."),
		mcp.WithString("title", mcp.Required(), mcp.Description("Title for the deal (e.g. Sale of Apt 101)")),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("The ID of the property being negotiated")),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("The ID of the buyer/tenant lead")),
		mcp.WithNumber("value", mcp.Required(), mcp.Description("Negotiated value")),
		mcp.WithString("type", mcp.Required(), mcp.Description("Deal type (SALE or RENT)")),
		mcp.WithString("owner_id", mcp.Description("Optional owner lead ID (auto-resolved from property if omitted)")),
		mcp.WithString("customer_id", mcp.Description("Optional customer ID (defaults to lead_id)")),
		mcp.WithString("broker_id", mcp.Description("Optional broker ID (defaults to caller /auth/me)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "owner", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "owner"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		propertyID, errRes := requireStringArg(args, "property_id")
		if errRes != nil {
			return errRes, nil
		}
		leadID, errRes := requireStringArg(args, "lead_id")
		if errRes != nil {
			return errRes, nil
		}
		dealType := strings.ToUpper(strings.TrimSpace(getStringArg(args, "type")))
		switch dealType {
		case "VENDA":
			dealType = "SALE"
		case "LOCACAO", "LOCAÇÃO":
			dealType = "RENT"
		}
		customerID := strings.TrimSpace(getStringArg(args, "customer_id"))
		if customerID == "" {
			customerID = leadID
		}
		brokerID := strings.TrimSpace(getStringArg(args, "broker_id"))
		if brokerID == "" {
			var bErr *mcp.CallToolResult
			brokerID, bErr = fetchCurrentBrokerID(ctx, gatewayURL)
			if bErr != nil {
				return bErr, nil
			}
		}
		ownerID := strings.TrimSpace(getStringArg(args, "owner_id"))
		if ownerID == "" {
			propSum, pErr := fetchPropertySummary(ctx, gatewayURL, propertyID)
			if pErr != nil {
				return pErr, nil
			}
			ownerID = propSum.OwnerID
			if ownerID == "" {
				return mcp.NewToolResultError("owner id missing on property"), nil
			}
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := map[string]interface{}{
			"type":        dealType,
			"property_id": propertyID,
			"owner_id":    ownerID,
			"customer_id": customerID,
			"lead_id":     leadID,
			"broker_id":   brokerID,
			"value":       args["value"],
		}
		if title := strings.TrimSpace(getStringArg(args, "title")); title != "" {
			payload["title"] = title
		}
		if dryRun {
			return dryRunResult("create_deal", "POST", "/api/v1/deals", payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "POST", "/api/v1/deals", body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("add_deal_checklist_item",
		mcp.WithDescription("Add a single item to the deal checklist (document requirement)."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("Deal ID")),
		mcp.WithString("name", mcp.Required(), mcp.Description("Checklist item name (e.g. RG/CPF, comprovante de renda)")),
		mcp.WithString("category", mcp.Required(), mcp.Description("Category (identity, income, property, contract, other)")),
		mcp.WithString("party_id", mcp.Description("Optional party/signer ID to request from (if applicable)")),
		mcp.WithBoolean("required", mcp.Description("Whether it is required to complete the deal")),
		mcp.WithString("description", mcp.Description("Optional description/instructions")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		dealID, errRes := requireStringArg(args, "deal_id")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		endpoint := fmt.Sprintf("/api/v1/deals/%s/checklist", url.PathEscape(dealID))
		checklistPayload := pickAllowedArgs(args, "name", "category", "party_id", "required", "description")
		if dryRun {
			return dryRunResult("add_deal_checklist_item", "POST", endpoint, checklistPayload), nil
		}
		body, err := json.Marshal(checklistPayload)
		if err != nil {
			return mcp.NewToolResultError("failed to serialize request payload"), nil
		}
		return makeGatewayRequest(ctx, gatewayURL, "POST", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("init_deal_checklist",
		mcp.WithDescription("Replace the entire deal checklist (apply a template; see list_checklist_templates). Provide items_json as a JSON array."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("Deal ID")),
		mcp.WithString("items_json", mcp.Required(), mcp.Description("JSON array of items: [{\"name\":\"...\",\"category\":\"...\",\"required\":true,\"description\":\"...\",\"party_id\":\"...\"}]")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		dealID, errRes := requireStringArg(args, "deal_id")
		if errRes != nil {
			return errRes, nil
		}
		itemsStr, errRes := requireStringArg(args, "items_json")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		var items any
		if err := json.Unmarshal([]byte(itemsStr), &items); err != nil {
			return mcp.NewToolResultError("invalid items_json"), nil
		}
		payload := map[string]any{"items": items}
		endpoint := fmt.Sprintf("/api/v1/deals/%s/checklist", url.PathEscape(dealID))
		if dryRun {
			return dryRunResult("init_deal_checklist", "PUT", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "PUT", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("update_deal_checklist_item_status",
		mcp.WithDescription("Update a checklist item status (PENDING, UPLOADED, APPROVED, REJECTED). Use solicit_deal_checklist_item to request from the client."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("Deal ID")),
		mcp.WithString("item_id", mcp.Required(), mcp.Description("Checklist item ID")),
		mcp.WithString("status", mcp.Required(), mcp.Description("New status: PENDING | UPLOADED | APPROVED | REJECTED")),
		mcp.WithString("rejection_reason", mcp.Description("Reason when status is REJECTED")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		dealID, errRes := requireStringArg(args, "deal_id")
		if errRes != nil {
			return errRes, nil
		}
		itemID, errRes := requireStringArg(args, "item_id")
		if errRes != nil {
			return errRes, nil
		}
		statusVal, errRes := requireStringArg(args, "status")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := map[string]any{
			"status": normalizeChecklistStatus(statusVal),
		}
		if v := strings.TrimSpace(getStringArg(args, "rejection_reason")); v != "" {
			payload["rejection_reason"] = v
		}
		endpoint := fmt.Sprintf("/api/v1/deals/%s/checklist/%s", url.PathEscape(dealID), url.PathEscape(itemID))
		if dryRun {
			return dryRunResult("update_deal_checklist_item_status", "PATCH", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "PATCH", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("remove_deal_checklist_item",
		mcp.WithDescription("Remove an item from the deal checklist."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("Deal ID")),
		mcp.WithString("item_id", mcp.Required(), mcp.Description("Checklist item ID")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "owner", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "owner"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		dealID, errRes := requireStringArg(args, "deal_id")
		if errRes != nil {
			return errRes, nil
		}
		itemID, errRes := requireStringArg(args, "item_id")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		endpoint := fmt.Sprintf("/api/v1/deals/%s/checklist/%s", url.PathEscape(dealID), url.PathEscape(itemID))
		if dryRun {
			return dryRunResult("remove_deal_checklist_item", "DELETE", endpoint, map[string]any{"deal_id": dealID, "item_id": itemID}), nil
		}
		return makeGatewayRequest(ctx, gatewayURL, "DELETE", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("solicit_deal_checklist_item",
		mcp.WithDescription("Mark a checklist item as solicited (requested from client)."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("Deal ID")),
		mcp.WithString("item_id", mcp.Required(), mcp.Description("Checklist item ID")),
		mcp.WithString("party_id", mcp.Description("Optional party/signer ID to request from")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		dealID, errRes := requireStringArg(args, "deal_id")
		if errRes != nil {
			return errRes, nil
		}
		itemID, errRes := requireStringArg(args, "item_id")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := map[string]any{}
		if v := strings.TrimSpace(getStringArg(args, "party_id")); v != "" {
			payload["party_id"] = v
		}
		endpoint := fmt.Sprintf("/api/v1/deals/%s/checklist/%s/solicit", url.PathEscape(dealID), url.PathEscape(itemID))
		if dryRun {
			return dryRunResult("solicit_deal_checklist_item", "POST", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "POST", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_contract",
		mcp.WithDescription("Create a new contract for a deal/negotiation (auto-resolves contract type from the linked deal if omitted)."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("The ID of the deal")),
		mcp.WithString("template_id", mcp.Required(), mcp.Description("The ID of the contract template to use")),
		mcp.WithString("title", mcp.Required(), mcp.Description("Contract title / property summary")),
		mcp.WithString("type", mcp.Description("Contract type: venda or locacao (inferred from deal if omitted)")),
		mcp.WithString("start_date", mcp.Description("Contract start date (YYYY-MM-DD or RFC3339; defaults to today)")),
		mcp.WithString("end_date", mcp.Description("Optional contract end date (YYYY-MM-DD or RFC3339)")),
		mcp.WithString("content", mcp.Description("Optional contract HTML/content")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "contracts", "owner", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "owner"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		dealID, errRes := requireStringArg(args, "deal_id")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)

		contractType := strings.ToLower(strings.TrimSpace(getStringArg(args, "type")))
		switch contractType {
		case "sale":
			contractType = "venda"
		case "rent", "locação":
			contractType = "locacao"
		}
		if contractType == "" {
			dStatus, db, dErr := doGatewayRequest(ctx, gatewayURL, "GET", fmt.Sprintf("/api/v1/deals/%s", url.PathEscape(dealID)), nil)
			if dErr == nil && dStatus < 400 {
				var dealWrap struct {
					Data struct {
						Type string `json:"type"`
					} `json:"data"`
				}
				if err := json.Unmarshal(db, &dealWrap); err != nil {
					logger.Warn("create_contract: failed to decode deal type", "deal_id", dealID, "error", err)
				}
				if strings.EqualFold(dealWrap.Data.Type, "RENT") {
					contractType = "locacao"
				} else if strings.EqualFold(dealWrap.Data.Type, "SALE") {
					contractType = "venda"
				}
			}
			if contractType == "" {
				contractType = "venda"
			}
		}

		startDate := strings.TrimSpace(getStringArg(args, "start_date"))
		if startDate == "" {
			startDate = time.Now().UTC().Format(time.RFC3339)
		} else if len(startDate) == 10 {
			startDate += "T00:00:00Z"
		}

		payload := map[string]any{
			"deal_id":        dealID,
			"type":           contractType,
			"start_date":     startDate,
			"property_title": strings.TrimSpace(getStringArg(args, "title")),
			"content":        strings.TrimSpace(getStringArg(args, "content")),
		}
		if tplID := strings.TrimSpace(getStringArg(args, "template_id")); tplID != "" {
			payload["template_id"] = tplID
		}
		if endDate := strings.TrimSpace(getStringArg(args, "end_date")); endDate != "" {
			if len(endDate) == 10 {
				endDate += "T00:00:00Z"
			}
			payload["end_date"] = endDate
		}
		if dryRun {
			return dryRunResult("create_contract", "POST", "/api/v1/contracts", payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "POST", "/api/v1/contracts", body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_lead",
		mcp.WithDescription("Create a new lead/client in the CRM. Note: complete email and phone are required by CRM validation."),
		mcp.WithString("name", mcp.Required(), mcp.Description("Lead's full name")),
		mcp.WithString("email", mcp.Description("Lead's complete valid email address (required by CRM)")),
		mcp.WithString("phone", mcp.Description("Lead's Brazilian phone number with DDD (required by CRM, e.g. 11999998888)")),
		mcp.WithString("source", mcp.Description("Lead source (MANUAL, WEBSITE, REFERRAL, SOCIAL, CAMPAIGN, OTHER, ZAP_IMOVEIS, OLX_GRUPO_ZAP, VIVAREAL). Defaults to MANUAL.")),
		mcp.WithString("role", mcp.Description("Client role (buyer, tenant, owner, guarantor)")),
		mcp.WithString("type", mcp.Description("Legacy alias for lead role (buyer, seller, tenant, landlord)")),
		mcp.WithString("assigned_broker_id", mcp.Description("Optional broker ID to assign")),
		mcp.WithString("document", mcp.Description("Optional complete CPF or CNPJ")),
		mcp.WithString("address", mcp.Description("Optional full address")),
		mcp.WithString("qualification_json", mcp.Description("Optional JSON object with qualification fields")),
		mcp.WithString("property_interest_json", mcp.Description("Optional JSON object with property_interest fields")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "crm", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		if maskedErr := rejectMaskedLeadArgs(args, "name", "email", "phone", "document", "address", "company_name", "qualification_json", "property_interest_json"); maskedErr != "" {
			return mcp.NewToolResultError(maskedErr), nil
		}
		normalizeCreateLeadArgs(args)
		if v := strings.TrimSpace(getStringArg(args, "qualification_json")); v != "" {
			var q any
			if err := json.Unmarshal([]byte(v), &q); err != nil {
				return mcp.NewToolResultError("invalid qualification_json"), nil
			}
			if containsMaskedPlaceholderRecursive(q) {
				return mcp.NewToolResultError("invalid qualification_json: masked placeholder cannot be persisted"), nil
			}
			args["qualification"] = q
		}
		if v := strings.TrimSpace(getStringArg(args, "property_interest_json")); v != "" {
			var pi any
			if err := json.Unmarshal([]byte(v), &pi); err != nil {
				return mcp.NewToolResultError("invalid property_interest_json"), nil
			}
			if containsMaskedPlaceholderRecursive(pi) {
				return mcp.NewToolResultError("invalid property_interest_json: masked placeholder cannot be persisted"), nil
			}
			args["property_interest"] = pi
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := pickAllowedArgs(args, "name", "email", "phone", "source", "role", "type", "assigned_broker_id", "document", "company_name", "address", "qualification", "property_interest")
		if dryRun {
			return dryRunResult("create_lead", "POST", "/api/v1/leads", payload), nil
		}
		body, err := json.Marshal(payload)
		if err != nil {
			return mcp.NewToolResultError("failed to serialize request payload"), nil
		}
		return makeGatewayRequest(ctx, gatewayURL, "POST", "/api/v1/leads", body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("add_lead_note",
		mcp.WithDescription("Add a history note or comment to a specific lead."),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("The ID of the lead")),
		mcp.WithString("content", mcp.Required(), mcp.Description("The content of the note")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "crm", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		leadID, errRes := requireStringArg(args, "lead_id")
		if errRes != nil {
			return errRes, nil
		}
		content, errRes := requireStringArg(args, "content")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := map[string]string{"content": content}
		endpoint := fmt.Sprintf("/api/v1/leads/%s/notes", url.PathEscape(leadID))
		if dryRun {
			return dryRunResult("add_lead_note", "POST", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "POST", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("add_lead_note_from_screen",
		mcp.WithDescription("Add a note to the lead currently open on screen. lead_id can be omitted when inferred from screen context."),
		mcp.WithString("lead_id", mcp.Description("Lead ID (optional when inferred from screen context)")),
		mcp.WithString("content", mcp.Required(), mcp.Description("The content of the note")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "crm", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		leadID, errRes := requireStringArg(args, "lead_id")
		if errRes != nil {
			return mcp.NewToolResultError("missing lead_id"), nil
		}
		content, errRes := requireStringArg(args, "content")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := map[string]string{"content": content}
		endpoint := fmt.Sprintf("/api/v1/leads/%s/notes", url.PathEscape(leadID))
		if dryRun {
			return dryRunResult("add_lead_note_from_screen", "POST", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "POST", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("update_lead",
		mcp.WithDescription("Update an existing lead (status, assigned broker, contact info, role, qualification, property_interest)."),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("Lead ID")),
		mcp.WithString("name", mcp.Description("Lead name")),
		mcp.WithString("email", mcp.Description("Complete lead email")),
		mcp.WithString("phone", mcp.Description("Complete lead phone")),
		mcp.WithString("document", mcp.Description("Complete CPF or CNPJ")),
		mcp.WithString("company_name", mcp.Description("Company name (PJ)")),
		mcp.WithString("address", mcp.Description("Lead address")),
		mcp.WithString("status", mcp.Description("Lead status (NEW, CONTACTED, QUALIFIED, VISIT_SCHEDULED, PROPOSAL, NEGOTIATION, CONVERTED, LOST, DISQUALIFIED)")),
		mcp.WithString("assigned_broker_id", mcp.Description("Assign a broker (account ID; requires leads:reassign permission)")),
		mcp.WithString("role", mcp.Description("Client role (owner, buyer, tenant, guarantor)")),
		mcp.WithString("captacao_property_id", mcp.Description("Link this lead as captação to a property (property ID)")),
		mcp.WithString("owner_lead_id", mcp.Description("Link this lead as owner lead ID (lead ID)")),
		mcp.WithString("qualification_json", mcp.Description("JSON object with qualification fields")),
		mcp.WithString("property_interest_json", mcp.Description("JSON object with property_interest fields (type, preferred_location, price_range {min, max})")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "crm", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		if maskedErr := rejectMaskedLeadArgs(args, "name", "email", "phone", "document", "address", "company_name", "qualification_json", "property_interest_json"); maskedErr != "" {
			return mcp.NewToolResultError(maskedErr), nil
		}
		leadID, errRes := requireStringArg(args, "lead_id")
		if errRes != nil {
			return errRes, nil
		}
		if errRes := validateSafePathSegment(leadID, "lead_id"); errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)

		payload := map[string]interface{}{}
		for _, k := range []string{"name", "email", "phone", "document", "company_name", "address", "status", "assigned_broker_id", "role", "captacao_property_id", "owner_lead_id"} {
			if v := strings.TrimSpace(getStringArg(args, k)); v != "" {
				payload[k] = v
			}
		}
		if v := strings.TrimSpace(getStringArg(args, "qualification_json")); v != "" {
			var q any
			if err := json.Unmarshal([]byte(v), &q); err != nil {
				return mcp.NewToolResultError("invalid qualification_json"), nil
			}
			if containsMaskedPlaceholderRecursive(q) {
				return mcp.NewToolResultError("invalid qualification_json: masked placeholder cannot be persisted"), nil
			}
			payload["qualification"] = q
		}
		if v := strings.TrimSpace(getStringArg(args, "property_interest_json")); v != "" {
			var pi any
			if err := json.Unmarshal([]byte(v), &pi); err != nil {
				return mcp.NewToolResultError("invalid property_interest_json"), nil
			}
			if containsMaskedPlaceholderRecursive(pi) {
				return mcp.NewToolResultError("invalid property_interest_json: masked placeholder cannot be persisted"), nil
			}
			payload["property_interest"] = pi
		}

		endpoint := fmt.Sprintf("/api/v1/leads/%s", url.PathEscape(leadID))
		if dryRun {
			return dryRunResult("update_lead", "PATCH", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "PATCH", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("link_lead_to_property",
		mcp.WithDescription("Link a lead to a property as an interested client."),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("Property ID")),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("Lead ID")),
		mcp.WithString("source", mcp.Description("Optional source (e.g. whatsapp, portal, indicação)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "inventory", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		propertyID, errRes := requireStringArg(args, "property_id")
		if errRes != nil {
			return errRes, nil
		}
		leadID, errRes := requireStringArg(args, "lead_id")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := map[string]interface{}{
			"lead_id": leadID,
		}
		if v := strings.TrimSpace(getStringArg(args, "source")); v != "" {
			payload["source"] = v
		}
		endpoint := fmt.Sprintf("/api/v1/properties/%s/interested-leads", url.PathEscape(propertyID))
		if dryRun {
			return dryRunResult("link_lead_to_property", "POST", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "POST", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("unlink_lead_from_property",
		mcp.WithDescription("Remove an interested lead from a property."),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("Property ID")),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("Lead ID")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "inventory", "owner", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "owner"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		propertyID, errRes := requireStringArg(args, "property_id")
		if errRes != nil {
			return errRes, nil
		}
		leadID, errRes := requireStringArg(args, "lead_id")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		endpoint := fmt.Sprintf("/api/v1/properties/%s/interested-leads/%s", url.PathEscape(propertyID), url.PathEscape(leadID))
		if dryRun {
			return dryRunResult("unlink_lead_from_property", "DELETE", endpoint, map[string]any{"property_id": propertyID, "lead_id": leadID}), nil
		}
		return makeGatewayRequest(ctx, gatewayURL, "DELETE", endpoint, nil)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("set_property_active_deal",
		mcp.WithDescription("Set or clear the active deal linked to a property."),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("Property ID")),
		mcp.WithString("deal_id", mcp.Description("Deal ID. Use empty string to clear.")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "inventory", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		propertyID, errRes := requireStringArg(args, "property_id")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		payload := map[string]interface{}{
			"deal_id": strings.TrimSpace(getStringArg(args, "deal_id")),
		}
		endpoint := fmt.Sprintf("/api/v1/properties/%s/active-deal", url.PathEscape(propertyID))
		if dryRun {
			return dryRunResult("set_property_active_deal", "PATCH", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "PATCH", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_appointment",
		mcp.WithDescription("Schedule a new appointment, meeting, or visit in the calendar."),
		mcp.WithString("title", mcp.Required(), mcp.Description("Title of the event")),
		mcp.WithString("date", mcp.Required(), mcp.Description("Event date in YYYY-MM-DD (or RFC3339 datetime)")),
		mcp.WithString("time", mcp.Description("Start time in HH:MM (24h; defaults to 09:00 or derived from RFC3339 date)")),
		mcp.WithString("end_time", mcp.Description("End time in HH:MM (defaults to +1h after time)")),
		mcp.WithString("type", mcp.Required(), mcp.Description("Event type: Visita, Reuniao, Vistoria, Assinatura, Entrega, Ligacao, Lembrete, Outro")),
		mcp.WithString("priority", mcp.Description("Priority: Alta, Media, Baixa")),
		mcp.WithString("lead_id", mcp.Description("Associated lead ID (optional)")),
		mcp.WithString("property_id", mcp.Description("Associated property ID (optional)")),
		mcp.WithString("deal_id", mcp.Description("Associated deal ID (optional)")),
		mcp.WithString("client", mcp.Description("Client display name (optional)")),
		mcp.WithString("description", mcp.Description("Optional notes or agenda details")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "calendar", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		if _, errRes := requireStringArg(args, "title"); errRes != nil {
			return errRes, nil
		}
		if _, errRes := requireStringArg(args, "date"); errRes != nil {
			return errRes, nil
		}
		if _, errRes := requireStringArg(args, "type"); errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		normalizeAppointmentArgs(args, false)
		payload := pickAllowedArgs(args, "title", "date", "time", "end_time", "type", "priority", "lead_id", "property_id", "deal_id", "client", "description")
		if dryRun {
			return dryRunResult("create_appointment", "POST", "/api/v1/appointments", payload), nil
		}
		body, err := json.Marshal(payload)
		if err != nil {
			return mcp.NewToolResultError("failed to serialize request payload"), nil
		}
		return makeGatewayRequest(ctx, gatewayURL, "POST", "/api/v1/appointments", body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("update_deal_status",
		mcp.WithDescription("Move a deal to a new stage in the negotiation pipeline."),
		mcp.WithString("deal_id", mcp.Required(), mcp.Description("The ID of the deal")),
		mcp.WithString("status", mcp.Required(), mcp.Description("New status: NEGOTIATION | PROPOSAL | ANALYSIS | CONTRACT | CONVERTED | CANCELLED")),
		mcp.WithString("notes", mcp.Description("Optional notes explaining why the deal moved to this status")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "deals", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		dealID, errRes := requireStringArg(args, "deal_id")
		if errRes != nil {
			return errRes, nil
		}
		rawStatus, errRes := requireStringArg(args, "status")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		status := strings.ToUpper(rawStatus)
		switch {
		case strings.HasPrefix(status, "NEG"):
			status = "NEGOTIATION"
		case strings.HasPrefix(status, "PRO"):
			status = "PROPOSAL"
		case strings.HasPrefix(status, "ANA"):
			status = "ANALYSIS"
		case strings.HasPrefix(status, "CONTR"):
			status = "CONTRACT"
		case strings.HasPrefix(status, "CONVE") || strings.HasPrefix(status, "WON"):
			status = "CONVERTED"
		case strings.HasPrefix(status, "CANC") || strings.HasPrefix(status, "LOST"):
			status = "CANCELLED"
		}
		payload := map[string]any{"status": status}
		if v := strings.TrimSpace(getStringArg(args, "notes")); v != "" {
			payload["notes"] = v
		}
		endpoint := fmt.Sprintf("/api/v1/deals/%s/status", url.PathEscape(dealID))
		if dryRun {
			return dryRunResult("update_deal_status", "PATCH", endpoint, payload), nil
		}
		body, _ := json.Marshal(payload)
		return makeGatewayRequest(ctx, gatewayURL, "PATCH", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_deal_from_lead_and_property",
		mcp.WithDescription("Create a deal for a lead + property, auto-filling broker_id from /auth/me and owner_id from the property. Optionally links the lead as interested and sets the active deal on the property."),
		mcp.WithString("lead_id", mcp.Required(), mcp.Description("Lead ID (customer)")),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("Property ID")),
		mcp.WithString("type", mcp.Description("Deal type: SALE or RENT (optional; defaults from property.listing_type)")),
		mcp.WithNumber("value", mcp.Description("Deal value (optional; defaults from property pricing)")),
		mcp.WithBoolean("link_interested", mcp.Description("When true, links lead to property as interested (default true)")),
		mcp.WithBoolean("set_active_deal", mcp.Description("When true, sets the created deal as property active_deal (default true)")),
		mcp.WithString("source", mcp.Description("Source for interested link (default mcp)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, returns a preview without persisting changes.")),
	), "deals", "owner", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "owner"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		leadID, errRes := requireStringArg(args, "lead_id")
		if errRes != nil {
			return errRes, nil
		}
		propertyID, errRes := requireStringArg(args, "property_id")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)

		brokerID, bErr := fetchCurrentBrokerID(ctx, gatewayURL)
		if bErr != nil {
			return bErr, nil
		}
		propSum, pErr := fetchPropertySummary(ctx, gatewayURL, propertyID)
		if pErr != nil {
			return pErr, nil
		}
		ownerID := propSum.OwnerID
		if ownerID == "" {
			return mcp.NewToolResultError("owner id missing on property"), nil
		}

		dealType := strings.ToUpper(strings.TrimSpace(getStringArg(args, "type")))
		if dealType == "" {
			if strings.EqualFold(strings.TrimSpace(propSum.ListingType), "rent") {
				dealType = "RENT"
			} else {
				dealType = "SALE"
			}
		}

		value := 0.0
		if v, ok := args["value"].(float64); ok && v > 0 {
			value = v
		} else {
			if dealType == "RENT" {
				value = propSum.RentPrice
			} else {
				value = propSum.SalePrice
			}
		}
		if value <= 0 {
			return mcp.NewToolResultError("deal value missing (provide value or set pricing on property)"), nil
		}

		linkInterested := true
		if v, ok := args["link_interested"].(bool); ok {
			linkInterested = v
		}
		setActive := true
		if v, ok := args["set_active_deal"].(bool); ok {
			setActive = v
		}
		source := "mcp"
		if v := strings.TrimSpace(getStringArg(args, "source")); v != "" {
			source = v
		}

		createPayload := map[string]any{
			"type":        dealType,
			"property_id": propertyID,
			"owner_id":    ownerID,
			"customer_id": leadID,
			"lead_id":     leadID,
			"broker_id":   brokerID,
			"value":       value,
		}
		createBody, _ := json.Marshal(createPayload)

		if dryRun {
			preview, _ := json.MarshalIndent(map[string]any{
				"dry_run":         true,
				"create_deal":     createPayload,
				"link_interested": linkInterested,
				"set_active_deal": setActive,
				"source":          source,
			}, "", "  ")
			return mcp.NewToolResultText(string(preview)), nil
		}

		status, created, err := doGatewayRequest(ctx, gatewayURL, "POST", "/api/v1/deals", createBody)
		if err != nil {
			return mcp.NewToolResultError("failed to create deal"), nil
		}
		if status >= 400 {
			return mcp.NewToolResultError(fmt.Sprintf("API Error (%d): %s", status, sanitizarErroParaModelo(created))), nil
		}

		var dealWrap struct {
			Data struct {
				ID string `json:"id"`
			} `json:"data"`
		}
		if err := json.Unmarshal(created, &dealWrap); err != nil {
			return mcp.NewToolResultError("invalid created deal response"), nil
		}
		dealID := strings.TrimSpace(dealWrap.Data.ID)
		if dealID == "" {
			return mcp.NewToolResultError("created deal id missing"), nil
		}

		ops := []map[string]any{
			{"op": "create_deal", "deal_id": dealID},
		}

		escapedPropID := url.PathEscape(propertyID)
		if linkInterested {
			body, _ := json.Marshal(map[string]any{"lead_id": leadID, "source": source})
			if linkStatus, _, linkErr := doGatewayRequest(ctx, gatewayURL, "POST", fmt.Sprintf("/api/v1/properties/%s/interested-leads", escapedPropID), body); linkErr != nil || linkStatus >= 400 {
				logger.Warn("failed to link interested lead after deal creation", "property_id", propertyID, "lead_id", leadID, "status", linkStatus, "error", linkErr)
				ops = append(ops, map[string]any{"op": "link_interested", "status": "warning", "http_status": linkStatus})
			} else {
				ops = append(ops, map[string]any{"op": "link_interested", "property_id": propertyID, "lead_id": leadID})
			}
		}
		if setActive {
			body, _ := json.Marshal(map[string]any{"deal_id": dealID})
			if activeStatus, _, activeErr := doGatewayRequest(ctx, gatewayURL, "PATCH", fmt.Sprintf("/api/v1/properties/%s/active-deal", escapedPropID), body); activeErr != nil || activeStatus >= 400 {
				logger.Warn("failed to set active deal on property after deal creation", "property_id", propertyID, "deal_id", dealID, "status", activeStatus, "error", activeErr)
				ops = append(ops, map[string]any{"op": "set_active_deal", "status": "warning", "http_status": activeStatus})
			} else {
				ops = append(ops, map[string]any{"op": "set_active_deal", "property_id": propertyID, "deal_id": dealID})
			}
		}

		out, _ := json.MarshalIndent(map[string]any{
			"deal_id": dealID,
			"ops":     ops,
		}, "", "  ")
		return mcp.NewToolResultText(string(sanitizarRespostaParaModelo(out))), nil
	})

	// ==========================================
	// WRITE TOOLS (Agenda e Vistorias)
	// ==========================================

	s.AddTool(toolWithMeta(mcp.NewTool("update_appointment",
		mcp.WithDescription("Update an existing appointment/event in the calendar (e.g. reschedule date/time, change status to Confirmado or Cancelado)."),
		mcp.WithString("appointment_id", mcp.Required(), mcp.Description("The ID of the appointment to update")),
		mcp.WithString("title", mcp.Description("New title of the event")),
		mcp.WithString("date", mcp.Description("New date of the event (YYYY-MM-DD)")),
		mcp.WithString("time", mcp.Description("New start time (HH:MM)")),
		mcp.WithString("end_time", mcp.Description("New end time (HH:MM; defaults to +1h when time changes without end_time)")),
		mcp.WithString("type", mcp.Description("Event type (Visita, Reuniao, Vistoria, Assinatura, Entrega, Ligacao, Lembrete, Outro)")),
		mcp.WithString("priority", mcp.Description("Priority (Alta, Media, Baixa)")),
		mcp.WithString("status", mcp.Description("New status (Pendente, Reagendado, Agendado, Confirmado, Em Andamento, Concluido, Cancelado)")),
		mcp.WithString("property_id", mcp.Description("Associated property ID")),
		mcp.WithString("lead_id", mcp.Description("Associated lead ID")),
		mcp.WithString("deal_id", mcp.Description("Associated deal ID")),
		mcp.WithString("description", mcp.Description("New description or notes for the event")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "calendar", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		appointmentID, errRes := requireStringArg(args, "appointment_id")
		if errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)

		normalizeAppointmentArgs(args, true)
		payload := pickAllowedArgs(args, "title", "date", "time", "end_time", "type", "priority", "status", "property_id", "lead_id", "deal_id", "description")
		endpoint := fmt.Sprintf("/api/v1/appointments/%s", url.PathEscape(appointmentID))
		if dryRun {
			return dryRunResult("update_appointment", "PUT", endpoint, payload), nil
		}
		body, err := json.Marshal(payload)
		if err != nil {
			return mcp.NewToolResultError("failed to serialize request payload"), nil
		}
		return makeGatewayRequest(ctx, gatewayURL, "PUT", endpoint, body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("create_inspection",
		mcp.WithDescription("Schedule a new property inspection (vistoria) in the operations module."),
		mcp.WithString("property_id", mcp.Required(), mcp.Description("The ID of the property to be inspected")),
		mcp.WithString("type", mcp.Required(), mcp.Description("Inspection type: ENTRY (Entrada), EXIT (Saída), or PERIODIC (Periódica)")),
		mcp.WithString("scheduled_date", mcp.Required(), mcp.Description("Scheduled date and time in ISO format (RFC3339)")),
		mcp.WithString("inspector_id", mcp.Required(), mcp.Description("The ID of the user/broker conducting the inspection")),
		mcp.WithString("inspector_name", mcp.Required(), mcp.Description("The name of the inspector")),
		mcp.WithString("contract_id", mcp.Description("Associated contract ID (optional)")),
		mcp.WithString("time_zone", mcp.Description("IANA timezone (defaults to America/Sao_Paulo)")),
		mcp.WithString("notes", mcp.Description("Initial notes or instructions for the inspection (optional)")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "operations", "broker", false, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		for _, k := range []string{"property_id", "type", "scheduled_date", "inspector_id", "inspector_name"} {
			if _, errRes := requireStringArg(args, k); errRes != nil {
				return errRes, nil
			}
		}
		dryRun, _ := args["dry_run"].(bool)
		normalizeInspectionArgs(args, false)
		payload := pickAllowedArgs(args, "property_id", "type", "scheduled_date", "inspector_id", "inspector_name", "contract_id", "time_zone", "notes")
		if dryRun {
			return dryRunResult("create_inspection", "POST", "/api/v1/inspections", payload), nil
		}
		body, err := json.Marshal(payload)
		if err != nil {
			return mcp.NewToolResultError("failed to serialize request payload"), nil
		}
		return makeGatewayRequest(ctx, gatewayURL, "POST", "/api/v1/inspections", body)
	})

	s.AddTool(toolWithMeta(mcp.NewTool("update_inspection",
		mcp.WithDescription("Update an existing property inspection (vistoria), such as status, schedule, inspector, report URL, or findings."),
		mcp.WithString("inspection_id", mcp.Required(), mcp.Description("The ID of the inspection to update")),
		mcp.WithString("status", mcp.Description("New status: Agendada | Em Andamento | Concluída | Cancelada")),
		mcp.WithString("type", mcp.Description("Inspection type: ENTRY | EXIT | PERIODIC")),
		mcp.WithString("scheduled_date", mcp.Description("Rescheduled date and time (RFC3339)")),
		mcp.WithString("completed_date", mcp.Description("Date and time when completed (RFC3339)")),
		mcp.WithString("inspector_id", mcp.Description("Updated inspector ID")),
		mcp.WithString("inspector_name", mcp.Description("Updated inspector name")),
		mcp.WithString("report_url", mcp.Description("Signed report URL (required before setting status to Concluída)")),
		mcp.WithString("findings_json", mcp.Description("Optional JSON array of inspection findings")),
		mcp.WithString("notes", mcp.Description("Updated notes or final remarks")),
		mcp.WithBoolean("dry_run", mcp.Description("When true, validates the action and returns a preview without persisting changes.")),
	), "operations", "broker", false, true), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if err := requireMinRole(ctx, "broker"); err != nil {
			return mcp.NewToolResultError("forbidden"), nil
		}
		args := requestArgs(request)
		inspectionID, errRes := requireStringArg(args, "inspection_id")
		if errRes != nil {
			return errRes, nil
		}
		if errRes := validateSafePathSegment(inspectionID, "inspection_id"); errRes != nil {
			return errRes, nil
		}
		if errRes := validateReportURL(getStringArg(args, "report_url")); errRes != nil {
			return errRes, nil
		}
		dryRun, _ := args["dry_run"].(bool)
		if v := strings.TrimSpace(getStringArg(args, "findings_json")); v != "" {
			var findings any
			if err := json.Unmarshal([]byte(v), &findings); err != nil {
				return mcp.NewToolResultError("invalid findings_json"), nil
			}
			args["findings"] = findings
		}
		normalizeInspectionArgs(args, true)
		payload := pickAllowedArgs(args, "status", "type", "scheduled_date", "completed_date", "inspector_id", "inspector_name", "report_url", "findings", "notes")
		endpoint := fmt.Sprintf("/api/v1/inspections/%s", url.PathEscape(inspectionID))
		if dryRun {
			return dryRunResult("update_inspection", "PUT", endpoint, payload), nil
		}
		body, err := json.Marshal(payload)
		if err != nil {
			return mcp.NewToolResultError("failed to serialize request payload"), nil
		}
		return makeGatewayRequest(ctx, gatewayURL, "PUT", endpoint, body)
	})

	// ==========================================
	// RESOURCES
	// ==========================================

	s.AddResource(
		mcp.NewResource("toca://crm/dashboard", "CRM Dashboard Summary", mcp.WithMIMEType("application/json"), mcp.WithResourceDescription("High-level dashboard metrics for the active tenant")),
		func(ctx context.Context, request mcp.ReadResourceRequest) ([]mcp.ResourceContents, error) {
			if err := checkToolPermission(ctx, "toca://crm/dashboard", resourcePermissions["toca://crm/dashboard"]); err != nil {
				logger.Warn("RBAC negou resource MCP", "uri", "toca://crm/dashboard", "motivo", err.Error())
				return nil, fmt.Errorf("acesso negado: %w", err)
			}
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

			resp, err := gatewayHTTPClient.Do(req)
			if err != nil {
				return nil, err
			}
			defer resp.Body.Close()

			body, err := readBoundedBody(resp.Body, maxGatewayRespBytes)
			if err != nil {
				return nil, err
			}
			if resp.StatusCode >= 400 {
				return nil, fmt.Errorf("dashboard API error (%d): %s", resp.StatusCode, sanitizarErroParaModelo(body))
			}
			body = sanitizarRespostaParaModelo(body)

			return []mcp.ResourceContents{
				mcp.TextResourceContents{
					URI:      request.Params.URI,
					MIMEType: "application/json",
					Text:     string(body),
				},
			}, nil
		},
	)
}

// jwksURLFromEnv resolve a URL do JWKS com a mesma precedência do pkg/config:
// SUPABASE_JWKS_URL explícito e, na ausência, SUPABASE_URL + o caminho padrão do
// Supabase. Sem nenhum dos dois o middleware nega tudo (falha fechada).
func jwksURLFromEnv() string {
	if url := strings.TrimSpace(os.Getenv("SUPABASE_JWKS_URL")); url != "" {
		return url
	}
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("SUPABASE_URL")), "/")
	if base == "" {
		return ""
	}
	return base + "/auth/v1/.well-known/jwks.json"
}

// helpCorpusDir devolve o diretório do corpus da Central de Ajuda
// (docs/help-center). Em produção o Dockerfile copia o corpus para
// /help-corpus; HELP_CORPUS_DIR permite override local.
func helpCorpusDir() string {
	if dir := strings.TrimSpace(os.Getenv("HELP_CORPUS_DIR")); dir != "" {
		return dir
	}
	return "/help-corpus"
}

// registerHelpTools expõe a Central de Ajuda como tools MCP locais (sem
// gateway): search_help ranqueia os tópicos e get_help_topic devolve o
// markdown completo. A IA usa essas tools para responder dúvidas de uso com o
// MESMO conteúdo da página /ajuda do aplicativo.
func registerHelpTools(s *server.MCPServer, corpus *helpcorpus.Corpus) {
	s.AddTool(toolWithMeta(mcp.NewTool("search_help",
		mcp.WithDescription("Search the Suitee help center (usage documentation) for topics about how to use the platform. Use it when the user asks how to do something in the app (e.g. how to create a lead, register a payment, generate DIMOB, configure the lead roulette). Returns matching topics with id, title and summary."),
		mcp.WithString("query", mcp.Required(), mcp.Description("Search terms in Portuguese (e.g. 'como registrar recebimento', 'gerar DIMOB', 'roleta de leads')")),
		mcp.WithNumber("limit", mcp.Description("Maximum number of topics to return (default 5)")),
	), "help", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if corpus == nil {
			return mcp.NewToolResultError("central de ajuda indisponível neste ambiente"), nil
		}
		args := requestArgs(request)
		query, errRes := requireStringArg(args, "query")
		if errRes != nil {
			return errRes, nil
		}
		limit, _ := boundedPagination(args, 5, 10)
		hits := corpus.Search(query, int(limit))
		if len(hits) == 0 {
			return mcp.NewToolResultError("nenhum tópico da central de ajuda encontrado para: " + query), nil
		}
		var sb strings.Builder
		sb.WriteString("Tópicos encontrados na Central de Ajuda:\n")
		for _, h := range hits {
			sb.WriteString(fmt.Sprintf("\n- id: %s\n  título: %s\n  resumo: %s\n", h.Topic.ID, h.Topic.Title, h.Topic.Summary))
		}
		sb.WriteString("\nPara responder, chame get_help_topic com o id do tópico mais relevante.")
		return mcp.NewToolResultText(sb.String()), nil
	})

	s.AddTool(toolWithMeta(mcp.NewTool("get_help_topic",
		mcp.WithDescription("Return the full help center topic (markdown) by topic id. Use after search_help to get the complete step-by-step instructions for the user's question."),
		mcp.WithString("topic_id", mcp.Required(), mcp.Description("Topic id returned by search_help (e.g. 'leads', 'financeiro', 'fiscal')")),
	), "help", "user", true, false), func(ctx context.Context, request mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		if corpus == nil {
			return mcp.NewToolResultError("central de ajuda indisponível neste ambiente"), nil
		}
		args := requestArgs(request)
		id, errRes := requireStringArg(args, "topic_id")
		if errRes != nil {
			return errRes, nil
		}
		topic, ok := corpus.Topic(id)
		if !ok {
			return mcp.NewToolResultError(fmt.Sprintf("tópico desconhecido: %q — use search_help para localizar o id", id)), nil
		}
		return mcp.NewToolResultText(fmt.Sprintf("# %s\n\n%s", topic.Title, topic.Body)), nil
	})
}

// mcpServerHooks devolve os hooks de produção do servidor MCP. O único hook é a
// listagem: ela é filtrada pelo rank VERIFICADO da sessão (achado C7) — antes o
// filtro usava o header Authorization decodificado sem verificação.
func mcpServerHooks() *server.Hooks {
	return &server.Hooks{
		OnAfterListTools: []server.OnAfterListToolsFunc{
			func(ctx context.Context, _ any, _ *mcp.ListToolsRequest, result *mcp.ListToolsResult) {
				filtrarToolsPorRank(ctx, result)
			},
		},
	}
}

// newMCPSSEServer monta o servidor SSE do SDK (extraído para os testes subirem o
// mesmo caminho de produção).
func newMCPSSEServer(s *server.MCPServer) *server.SSEServer {
	// O endpoint de mensagens é /mcp/messages (o default do SDK é /message, que
	// não existe neste router). O contexto da sessão NÃO vem mais de
	// WithSSEContextFunc: quem o monta é o middleware autenticado do newRouter, a
	// partir das claims verificadas (P0/C7).
	return server.NewSSEServer(s, server.WithMessageEndpoint("/mcp/messages"))
}

// newRouter monta o router HTTP do serviço, com a autenticação das rotas MCP.
//
// P0/C7: a superfície MCP não tinha autenticação nenhuma — o tenant vinha do
// header X-Tenant-Id e o papel, de um JWT decodificado sem verificação de
// assinatura. As rotas /mcp/* passam a viver num grupo com
// pkgAuth.Middleware (mesmo JWKS dos outros 12 serviços) + requireVerifiedTenant.
// Os probes de infraestrutura (/health, /live, /ready, /metrics) seguem públicos.
type sseSessionOwner struct {
	TenantID  string
	AccountID string
}

type sseSessionRegistry struct {
	mu       sync.RWMutex
	sessions map[string]sseSessionOwner
}

func newSSESessionRegistry() *sseSessionRegistry {
	return &sseSessionRegistry{sessions: make(map[string]sseSessionOwner)}
}

func (r *sseSessionRegistry) Register(sessionID, tenantID, accountID string) {
	if sessionID == "" {
		return
	}
	r.mu.Lock()
	r.sessions[sessionID] = sseSessionOwner{
		TenantID:  strings.TrimSpace(tenantID),
		AccountID: strings.TrimSpace(accountID),
	}
	r.mu.Unlock()
}

func (r *sseSessionRegistry) Unregister(sessionID string) {
	if sessionID == "" {
		return
	}
	r.mu.Lock()
	delete(r.sessions, sessionID)
	r.mu.Unlock()
}

func (r *sseSessionRegistry) Authorize(sessionID, tenantID, accountID string) (known bool, allowed bool) {
	r.mu.RLock()
	owner, ok := r.sessions[sessionID]
	r.mu.RUnlock()
	if !ok {
		return false, false
	}
	return true, owner.TenantID == strings.TrimSpace(tenantID) && owner.AccountID == strings.TrimSpace(accountID)
}

var sseEndpointSessionRe = regexp.MustCompile(`sessionId=([A-Za-z0-9._-]+)`)

type sseSessionCaptureWriter struct {
	gin.ResponseWriter
	onSession func(string)
	captured  bool
	buf       bytes.Buffer
}

func (w *sseSessionCaptureWriter) Write(p []byte) (int, error) {
	if !w.captured && w.buf.Len() < 1024 {
		w.buf.Write(p)
		if m := sseEndpointSessionRe.FindSubmatch(w.buf.Bytes()); len(m) == 2 {
			w.captured = true
			w.onSession(string(m[1]))
		}
	}
	return w.ResponseWriter.Write(p)
}

func (w *sseSessionCaptureWriter) WriteString(s string) (int, error) {
	return w.Write([]byte(s))
}

func (w *sseSessionCaptureWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

func newRouter(sseServer *server.SSEServer, permissionProvider pkgAuth.PermissionProvider) *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	pkgmw.ApplyTrustedProxies(router)
	router.Use(gin.Recovery())
	router.Use(tracing.Middleware("toca-mcp"))
	router.Use(metrics.GinMiddleware("toca-mcp"))
	router.GET("/metrics", metrics.Handler())
	health.RegisterGin(router, "toca-mcp", nil)

	appEnv := os.Getenv("APP_ENV")
	appMode := os.Getenv("APP_MODE")
	// P2/M16: critério único de release (pkg/config), sem cópias divergentes.
	isRelease := config.IsReleaseEnv(appEnv, appMode)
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

	// P0/C7 — grupo autenticado das rotas MCP.
	//
	//   * pkgAuth.Middleware valida assinatura (RS256/ES256), `exp` e `kid`
	//     contra o JWKS do Supabase — o mesmo middleware dos outros 12 serviços,
	//     nada de verificação caseira;
	//   * requireVerifiedTenant devolve 401 quando o token é válido mas não
	//     carrega tenant (sem tenant não há escopo para tool nenhuma).
	//
	// Sem JWKS configurado o middleware nega tudo (`auth jwks not initialized`):
	// falha fechada, sem derrubar /health, /live, /ready e /metrics.
	mcpGroup := router.Group("/mcp")
	mcpGroup.Use(pkgAuth.Middleware(pkgAuth.Config{SupabaseJWKSURL: jwksURLFromEnv()}))
	mcpGroup.Use(func(c *gin.Context) {
		// O contexto da sessão MCP é derivado das claims VERIFICADAS: as tools
		// recebem tenant/papel/rank daqui, e não de headers.
		ctx := verifiedSessionContext(c.Request.Context(), c.Request)
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	mcpGroup.Use(requireVerifiedTenant())
	mcpGroup.Use(pkgAuth.RejectFunctionalRole("cliente"))
	mcpGroup.Use(pkgAuth.RequirePermission(permissionProvider, "ai:use"))
	mcpGroup.Use(pkgmw.RequirePlanFeature(clients.NewFinancialClient(), "mcp", true, "Não foi possível confirmar o plano para automações MCP."))

	// Instrumentação e isolamento do ciclo de sessão SSE: cada sessionId emitido em
	// GET /mcp/sse fica vinculado ao (tenant_id, account_id) verificado daquele
	// stream e é validado em POST /mcp/messages para impedir sequestro de sessão.
	sseSessions := newSSESessionRegistry()
	sseHandler := sseServer.SSEHandler()
	mcpGroup.GET("/sse", func(c *gin.Context) {
		tenantID, _ := pkgcontext.GetTenantID(c.Request.Context())
		accountID, _ := pkgcontext.GetAccountID(c.Request.Context())
		sessao := strings.TrimSpace(c.Query("sessionId"))
		var capturedID string
		var mu sync.Mutex
		if sessao != "" {
			capturedID = sessao
			sseSessions.Register(sessao, tenantID, accountID)
		}
		inicio := time.Now()
		logger.Info("sse stream abrindo", "session_id", sessao)
		defer func() {
			mu.Lock()
			idToDrop := capturedID
			mu.Unlock()
			sseSessions.Unregister(idToDrop)
			logger.Info("sse stream fechou",
				"session_id", idToDrop,
				"ms", time.Since(inicio).Milliseconds(),
			)
		}()
		captureWriter := &sseSessionCaptureWriter{
			ResponseWriter: c.Writer,
			onSession: func(id string) {
				mu.Lock()
				capturedID = id
				mu.Unlock()
				sseSessions.Register(id, tenantID, accountID)
			},
		}
		sseHandler.ServeHTTP(captureWriter, c.Request)
	})

	mensagensHandler := sseServer.MessageHandler()
	mcpGroup.POST("/messages", func(c *gin.Context) {
		// Cap incoming JSON-RPC messages before buffering for structured logs so
		// unauthenticated-size/oversized payloads fail closed with 413 instead of OOM.
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxMCPRequestBodyBytes)
		corpo, err := io.ReadAll(c.Request.Body)
		if err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				c.AbortWithStatusJSON(http.StatusRequestEntityTooLarge, gin.H{"error": "request body too large"})
				return
			}
			c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
			return
		}
		c.Request.Body = io.NopCloser(bytes.NewReader(corpo))

		sessionID := strings.TrimSpace(c.Query("sessionId"))
		tenantID, _ := pkgcontext.GetTenantID(c.Request.Context())
		accountID, _ := pkgcontext.GetAccountID(c.Request.Context())
		if known, allowed := sseSessions.Authorize(sessionID, tenantID, accountID); sessionID == "" || !known {
			c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "invalid or expired sessionId"})
			return
		} else if !allowed {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "session does not belong to authenticated caller"})
			return
		}

		var envelope struct {
			ID     any    `json:"id"`
			Method string `json:"method"`
			Params struct {
				Name string `json:"name"`
			} `json:"params"`
		}
		if err := json.Unmarshal(corpo, &envelope); err != nil {
			logger.Warn("mcp post message invalid json", "session_id", sessionID, "error", err.Error())
		}

		logger.Info("post de mensagem",
			"session_id", sessionID,
			"metodo", envelope.Method,
			"tool", envelope.Params.Name,
			"tem_id", envelope.ID != nil,
			"bytes", len(corpo),
		)
		mensagensHandler.ServeHTTP(c.Writer, c.Request)
	})

	return router
}

// stripSensitiveGuaranteeFields removes internal credit-bureau, rejection,
// secret references, and raw provider state before a guarantee payload enters
// LLM context, keeping only an explicit safe allowlist on guarantee/policy nodes.
func stripSensitiveGuaranteeFields(v any) {
	switch node := v.(type) {
	case map[string]any:
		for _, secret := range []string{
			"rejection_internal",
			"bureau_code",
			"bureau_ref",
			"provider_state",
			"secret_ref",
			"provider_bindings",
			"bureau_binding",
			"provider_ref",
			"verified_income_cents",
			"details",
		} {
			delete(node, secret)
		}
		for _, child := range node {
			stripSensitiveGuaranteeFields(child)
		}
	case []any:
		for _, item := range node {
			stripSensitiveGuaranteeFields(item)
		}
	}
}
