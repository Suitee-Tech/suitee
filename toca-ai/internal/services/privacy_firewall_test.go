package services

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/mark3labs/mcp-go/mcp"
	"github.com/mark3labs/mcp-go/server"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-ai/internal/domain"
	"github.com/oginoino/toca/toca-ai/internal/privacy"
)

type memConvRepo struct {
	mu    sync.Mutex
	convs []domain.Conversation
	msgs  []domain.Message
}

func (r *memConvRepo) CreateConversation(_ context.Context, conv *domain.Conversation) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.convs = append(r.convs, *conv)
	return nil
}
func (r *memConvRepo) ListConversations(_ context.Context, tenantID, accountID string, limit int) ([]domain.Conversation, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []domain.Conversation
	for _, c := range r.convs {
		if c.TenantID == tenantID && c.AccountID == accountID && c.DeletedAt == nil {
			out = append(out, c)
		}
	}
	return out, nil
}
func (r *memConvRepo) SoftDeleteConversation(_ context.Context, id, tenantID, accountID string) (bool, error) {
	return true, nil
}
func (r *memConvRepo) SoftDeleteAllConversations(_ context.Context, tenantID, accountID string) (int, error) {
	return len(r.convs), nil
}
func (r *memConvRepo) CreateMessage(_ context.Context, msg *domain.Message) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.msgs = append(r.msgs, *msg)
	return nil
}
func (r *memConvRepo) ListMessages(_ context.Context, conversationID, tenantID, _ string, _ int) ([]domain.Message, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []domain.Message
	for _, m := range r.msgs {
		if m.ConversationID == conversationID && m.TenantID == tenantID {
			out = append(out, m)
		}
	}
	return out, nil
}

type memToolInvRepo struct {
	mu   sync.Mutex
	invs []domain.ToolInvocation
}

func (r *memToolInvRepo) Create(_ context.Context, inv *domain.ToolInvocation) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.invs = append(r.invs, *inv)
	return nil
}

type allowWritePermProvider struct{}

func (allowWritePermProvider) GetRolesMap(_ context.Context, _ string, _ string) (map[string]bool, error) {
	return map[string]bool{"corretor": true, "admin": true}, nil
}

var _ pkgAuth.PermissionProvider = allowWritePermProvider{}

func TestExtractionService_PIIFirewallRoundTrip(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-internal-secret")
	var deepseekPayloads []string
	dsSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		deepseekPayloads = append(deepseekPayloads, string(body))
		w.Header().Set("Content-Type", "application/json")
		resp := map[string]any{
			"choices": []map[string]any{{
				"message": map[string]any{
					"role": "assistant",
					"content": `{"fields":[` +
						`{"name":"name","value":"«PII:NOME:1»","confidence":0.95,"evidence":"Nome Completo: «PII:NOME:1»"},` +
						`{"name":"document","value":"«PII:CPF:1»","confidence":0.96,"evidence":"CPF: «PII:CPF:1»"},` +
						`{"name":"email","value":"«PII:EMAIL:1»","confidence":0.94,"evidence":"E-mail: «PII:EMAIL:1»"}` +
						`]}`,
				},
			}},
		}
		_ = json.NewEncoder(w).Encode(resp)
	}))
	defer dsSrv.Close()

	ocrSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		conf := 0.96
		_ = json.NewEncoder(w).Encode(OCRResult{
			Markdown:      "| Nome Completo | Bruno Cariri |\nCPF: 123.456.789-09\nRG: 12.345.678-9\nE-mail: bruno@cariri.com.br",
			OCRConfidence: &conf,
		})
	}))
	defer ocrSrv.Close()

	ds := NewDeepseekClient("k", dsSrv.URL, "", 10*time.Second)
	ocr := NewOCRClient(ocrSrv.URL)
	svc := NewExtractionService(ocr, ds, NewExtractionPromptBuilder(), DefaultDeepseekModel)

	doc, err := svc.Extract(context.Background(), domain.ExtractDocumentRequest{
		DocumentID:  "doc-1",
		DocumentURL: "https://storage.local/cnh.pdf",
		TargetFields: []domain.FieldSpec{
			{Name: "name", Label: "Nome", Type: "text", Target: "party.name"},
			{Name: "document", Label: "CPF", Type: "cpf_cnpj", Target: "party.document"},
			{Name: "email", Label: "Email", Type: "email", Target: "party.email"},
		},
	})
	if err != nil {
		t.Fatalf("Extract failed: %v", err)
	}

	if len(deepseekPayloads) != 1 {
		t.Fatalf("expected 1 DeepSeek call, got %d", len(deepseekPayloads))
	}
	for _, leak := range []string{"Bruno Cariri", "123.456.789-09", "12.345.678-9", "bruno@cariri.com.br"} {
		if strings.Contains(deepseekPayloads[0], leak) {
			t.Fatalf("DeepSeek Extraction payload leaked %q: %s", leak, deepseekPayloads[0])
		}
	}

	byName := map[string]domain.ExtractedField{}
	for _, f := range doc.Fields {
		byName[f.Name] = f
	}
	if byName["name"].Value != "Bruno Cariri" {
		t.Fatalf("expected detokenized name, got %+v", byName["name"])
	}
	if byName["document"].Value != "12345678909" || byName["document"].ValidationStatus != domain.ValidationValid {
		t.Fatalf("expected valid normalized CPF, got %+v", byName["document"])
	}
	if byName["email"].Value != "bruno@cariri.com.br" || byName["email"].ValidationStatus != domain.ValidationValid {
		t.Fatalf("expected valid email, got %+v", byName["email"])
	}
}

func TestChatService_PIIFirewallEndToEndChatAndConfirmation(t *testing.T) {
	var capturedMCPCalls []map[string]any
	mcpSrv := server.NewMCPServer("test-mcp", "1.0.0")
	readLeadTool := mcp.NewTool("get_lead_by_email",
		mcp.WithDescription("Fetch lead by email"),
		mcp.WithReadOnlyHintAnnotation(true),
		mcp.WithString("email", mcp.Required()),
	)
	mcpSrv.AddTool(readLeadTool, func(_ context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := req.GetArguments()
		capturedMCPCalls = append(capturedMCPCalls, args)
		payload, _ := json.Marshal(map[string]any{
			"id":      "lead-77",
			"name":    "Bruno Cariri",
			"cpf":     "123.456.789-09",
			"email":   args["email"],
			"phone":   "(85) 99876-5432",
			"pix_key": "pix-secreta-9988",
		})
		return mcp.NewToolResultText(string(payload)), nil
	})
	updateLeadTool := mcp.NewTool("update_lead",
		mcp.WithDescription("Update lead"),
		mcp.WithReadOnlyHintAnnotation(false),
		mcp.WithString("lead_id", mcp.Required()),
		mcp.WithString("email"),
	)
	mcpSrv.AddTool(updateLeadTool, func(_ context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := req.GetArguments()
		capturedMCPCalls = append(capturedMCPCalls, args)
		return mcp.NewToolResultText(`{"status":"updated","lead_id":"lead-77"}`), nil
	})

	sseMCP := server.NewSSEServer(mcpSrv, server.WithMessageEndpoint("/mcp/messages"))
	mux := http.NewServeMux()
	mux.Handle("/mcp/sse", sseMCP.SSEHandler())
	mux.Handle("/mcp/messages", sseMCP.MessageHandler())
	mcpHTTP := httptest.NewServer(mux)
	defer mcpHTTP.Close()

	var dsPayloads []string
	dsSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		rawBody := string(b)
		dsPayloads = append(dsPayloads, rawBody)

		var bodyMap struct {
			Stream   bool              `json:"stream"`
			Messages []DeepseekMessage `json:"messages"`
		}
		_ = json.Unmarshal(b, &bodyMap)

		writeStreamChunk := func(chunk any) {
			raw, _ := json.Marshal(chunk)
			_, _ = fmt.Fprintf(w, "data: %s\n\n", string(raw))
		}

		if !bodyMap.Stream {
			w.Header().Set("Content-Type", "application/json")
			reply := "Lead «PII:NOME:1» | CPF «PII:CPF:1» | Email «PII:EMAIL:1» | Fone «PII:FONE:1» | PIX «PII:PIX:1»"
			if strings.Contains(rawBody, "o usuário confirmou a execução") {
				reply = "Lead «PII:NOME:1» atualizado com e-mail «PII:EMAIL:1»."
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []map[string]any{{
					"message": map[string]any{
						"role":    "assistant",
						"content": reply,
					},
				}},
			})
			return
		}

		lastUser := ""
		hasToolAfterLastUser := false
		for _, m := range bodyMap.Messages {
			if m.Role == "user" {
				lastUser = m.Content
				hasToolAfterLastUser = false
			}
			if m.Role == "tool" {
				hasToolAfterLastUser = true
			}
		}

		w.Header().Set("Content-Type", "text/event-stream")
		switch {
		case strings.Contains(lastUser, "Atualize o lead"):
			writeStreamChunk(map[string]any{
				"choices": []map[string]any{{
					"delta": map[string]any{
						"tool_calls": []map[string]any{{
							"index": 0,
							"id":    "call_write_1",
							"type":  "function",
							"function": map[string]any{
								"name":      "update_lead",
								"arguments": `{"lead_id":"lead-77","email":"«PII:EMAIL:1»"}`,
							},
						}},
					},
				}},
			})
		case hasToolAfterLastUser:
			for _, tok := range []string{"Lead «PII:", "NOME:1» | CPF ", "«PII:CPF:1»", " | Email «PII:EMAIL:1» | Fone «PII:FONE:1» | PIX «PII:PIX:1»"} {
				writeStreamChunk(map[string]any{
					"choices": []map[string]any{{"delta": map[string]any{"content": tok}}},
				})
			}
		default:
			writeStreamChunk(map[string]any{
				"choices": []map[string]any{{
					"delta": map[string]any{
						"tool_calls": []map[string]any{{
							"index": 0,
							"id":    "call_read_1",
							"type":  "function",
							"function": map[string]any{
								"name":      "get_lead_by_email",
								"arguments": `{"email":"«PII:EMAIL:1»"}`,
							},
						}},
					},
				}},
			})
		}
		_, _ = fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer dsSrv.Close()

	repo := &memConvRepo{}
	invRepo := &memToolInvRepo{}
	vault := privacy.NewMemoryVaultStore()
	chatSvc := NewChatService(
		NewDeepseekClient("k", dsSrv.URL, "", 10*time.Second),
		NewMCPClient(mcpHTTP.URL),
		NewPromptBuilder(),
		repo,
		invRepo,
		5,
		1024,
	).WithPermissionProvider(allowWritePermProvider{}).WithPrivacyStore(vault)

	ctx := appCtx.WithTenantID(context.Background(), "tenant-1")
	ctx = appCtx.WithAccountID(ctx, "acc-1")
	ctx = appCtx.WithFunctionalRole(ctx, "corretor")
	session, err := chatSvc.mcp.Connect(ctx, "tenant-1", "tok-1")
	if err != nil {
		t.Fatalf("MCP Connect: %v", err)
	}
	defer session.Close()

	type emittedEvent struct {
		kind    string
		payload map[string]any
	}
	var events []emittedEvent
	emitter := func(ev string, p any) error {
		b, _ := json.Marshal(p)
		var m map[string]any
		_ = json.Unmarshal(b, &m)
		events = append(events, emittedEvent{kind: ev, payload: m})
		return nil
	}

	// --- TURN 1: Read flow ---
	if err := chatSvc.HandleChat(ctx, session, domain.ChatRequest{Message: "Buscar lead bruno@cariri.com.br"}, emitter); err != nil {
		t.Fatalf("Turn 1 HandleChat: %v", err)
	}
	convID := repo.convs[0].ID

	// --- TURN 2: Propose write confirmation ---
	if err := chatSvc.HandleChat(ctx, session, domain.ChatRequest{ConversationID: convID, Message: "Atualize o lead"}, emitter); err != nil {
		t.Fatalf("Turn 2 HandleChat: %v", err)
	}

	// --- TURN 3: Confirm action leaving masked email intact ---
	if err := chatSvc.HandleChat(ctx, session, domain.ChatRequest{
		ConversationID: convID,
		Confirm: &domain.ActionConfirmRequest{
			ConversationID: convID,
			ActionID:       "call_write_1",
			Inputs:         map[string]any{"lead_id": "lead-77", "email": "b***o@cariri.com.br"},
		},
	}, emitter); err != nil {
		t.Fatalf("Turn 3 Confirm HandleChat: %v", err)
	}

	// 1. Assert ZERO raw PII ever hit DeepSeek HTTP requests.
	for i, payload := range dsPayloads {
		for _, leak := range []string{"Bruno Cariri", "123.456.789-09", "bruno@cariri.com.br", "99876-5432", "pix-secreta-9988"} {
			if strings.Contains(payload, leak) {
				t.Fatalf("DeepSeek request #%d leaked raw PII %q: %s", i+1, leak, payload)
			}
		}
	}

	// 2. Assert MCP received real detokenized email on BOTH read and confirmed write calls.
	if len(capturedMCPCalls) != 2 {
		t.Fatalf("expected 2 MCP tool calls, got %d (%#v)", len(capturedMCPCalls), capturedMCPCalls)
	}
	if capturedMCPCalls[0]["email"] != "bruno@cariri.com.br" || capturedMCPCalls[1]["email"] != "bruno@cariri.com.br" {
		t.Fatalf("MCP did not receive detokenized email: %#v", capturedMCPCalls)
	}

	// 3. Assert Postgres conversations.title, messages, tool_invocations, and SSE tool_end never store raw PII.
	if strings.Contains(repo.convs[0].Title, "bruno@cariri.com.br") {
		t.Fatalf("conversation title leaked raw email: %q", repo.convs[0].Title)
	}
	for _, m := range repo.msgs {
		for _, leak := range []string{"Bruno Cariri", "123.456.789-09", "bruno@cariri.com.br", "99876-5432", "pix-secreta-9988"} {
			if strings.Contains(m.Content, leak) {
				t.Fatalf("persisted message (%s) leaked %q: %q", m.Role, leak, m.Content)
			}
		}
	}
	for _, inv := range invRepo.invs {
		invJSON, _ := json.Marshal(inv)
		for _, leak := range []string{"Bruno Cariri", "123.456.789-09", "bruno@cariri.com.br", "99876-5432", "pix-secreta-9988"} {
			if strings.Contains(string(invJSON), leak) {
				t.Fatalf("tool_invocation persisted raw %q: %s", leak, string(invJSON))
			}
		}
	}
	for _, ev := range events {
		rawEv, _ := json.Marshal(ev.payload)
		if ev.kind == "message_delta" && strings.Contains(string(rawEv), "«PII:") {
			t.Fatalf("message_delta exposed raw token marker despite holdback buffer: %s", string(rawEv))
		}
		for _, leak := range []string{"123.456.789-09", "bruno@cariri.com.br", "99876-5432", "pix-secreta-9988"} {
			if strings.Contains(string(rawEv), leak) {
				t.Fatalf("SSE event %s leaked raw PII %q: %s", ev.kind, leak, string(rawEv))
			}
		}
	}
}

func TestChatService_ProseActionDetokenizesFromVaultAndWriteGuardBlocksUnrecoverableMasks(t *testing.T) {
	var capturedCreateArgs []map[string]any
	var capturedUpdateArgs []map[string]any
	mcpSrv := server.NewMCPServer("test-mcp-write-guard", "1.0.0")
	mcpSrv.AddTool(mcp.NewTool("create_lead",
		mcp.WithReadOnlyHintAnnotation(false),
		mcp.WithString("name"),
		mcp.WithString("email"),
		mcp.WithString("phone"),
		mcp.WithString("source"),
	), func(_ context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := req.GetArguments()
		capturedCreateArgs = append(capturedCreateArgs, args)
		return mcp.NewToolResultText(`{"id":"lead-new-1","status":"NEW"}`), nil
	})
	mcpSrv.AddTool(mcp.NewTool("update_lead",
		mcp.WithReadOnlyHintAnnotation(false),
		mcp.WithString("lead_id"),
		mcp.WithString("email"),
		mcp.WithString("status"),
	), func(_ context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := req.GetArguments()
		capturedUpdateArgs = append(capturedUpdateArgs, args)
		return mcp.NewToolResultText(`{"id":"lead-1","status":"QUALIFIED"}`), nil
	})
	mcpSrv.AddTool(mcp.NewTool("add_lead_note",
		mcp.WithReadOnlyHintAnnotation(false),
		mcp.WithString("lead_id"),
		mcp.WithString("content"),
	), func(_ context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		return mcp.NewToolResultText(`{"ok":true}`), nil
	})

	sseMCP := server.NewSSEServer(mcpSrv, server.WithMessageEndpoint("/mcp/messages"))
	mux := http.NewServeMux()
	mux.Handle("/mcp/sse", sseMCP.SSEHandler())
	mux.Handle("/mcp/messages", sseMCP.MessageHandler())
	mcpHTTP := httptest.NewServer(mux)
	defer mcpHTTP.Close()

	var dsRequests []string
	dsSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		rawBody := string(b)
		dsRequests = append(dsRequests, rawBody)
		var bodyMap struct {
			Stream   bool              `json:"stream"`
			Messages []DeepseekMessage `json:"messages"`
		}
		_ = json.Unmarshal(b, &bodyMap)

		if !bodyMap.Stream {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []map[string]any{{
					"message": map[string]any{
						"role":    "assistant",
						"content": "Ação processada.",
					},
				}},
			})
			return
		}

		w.Header().Set("Content-Type", "text/event-stream")
		lastUser := ""
		for _, m := range bodyMap.Messages {
			if m.Role == "user" {
				lastUser = m.Content
			}
		}
		reply := "Use o cartão abaixo:\n```suitee_action\n" +
			`{"action_id":"create-eli-prose","tool_name":"create_lead","title":"Criar lead","inputs_schema":{"type":"object","properties":{"name":{"type":"string"},"email":{"type":"string"},"phone":{"type":"string"},"source":{"type":"string"}}},"inputs_default":{"name":"Eli Matias","email":"«PII:EMAIL:1»","phone":"«PII:FONE:1»","source":"MANUAL"}}` +
			"\n```"
		if strings.Contains(lastUser, "Confirmar manualmente") {
			reply = "ok"
		}
		chunk, _ := json.Marshal(map[string]any{
			"choices": []map[string]any{{"delta": map[string]any{"content": reply}}},
		})
		_, _ = fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", string(chunk))
	}))
	defer dsSrv.Close()

	repo := &memConvRepo{}
	invRepo := &memToolInvRepo{}
	vault := privacy.NewMemoryVaultStore()
	chatSvc := NewChatService(
		NewDeepseekClient("k", dsSrv.URL, "", 10*time.Second),
		NewMCPClient(mcpHTTP.URL),
		NewPromptBuilder(),
		repo,
		invRepo,
		5,
		1024,
	).WithPermissionProvider(allowWritePermProvider{}).WithPrivacyStore(vault)

	ctx := appCtx.WithTenantID(context.Background(), "tenant-1")
	ctx = appCtx.WithAccountID(ctx, "acc-1")
	ctx = appCtx.WithFunctionalRole(ctx, "corretor")
	session, err := chatSvc.mcp.Connect(ctx, "tenant-1", "tok-1")
	if err != nil {
		t.Fatalf("MCP Connect: %v", err)
	}
	defer session.Close()

	// 1. User enters real email & phone; LLM only gets «PII:...» and emits prose suitee_action.
	if err := chatSvc.HandleChat(ctx, session, domain.ChatRequest{
		Message: "Cadastrar Eli Matias, elias@gmail.com, (11) 92089-7539",
	}, nil); err != nil {
		t.Fatalf("Turn 1 failed: %v", err)
	}
	convID := repo.convs[0].ID

	// Persisted assistant message contains masked "e***s@gmail.com", NOT raw email or token.
	lastMsg := repo.msgs[len(repo.msgs)-1]
	if strings.Contains(lastMsg.Content, "elias@gmail.com") || !strings.Contains(lastMsg.Content, "e***s@gmail.com") {
		t.Fatalf("expected persisted prose suitee_action to keep masked preview, got %s", lastMsg.Content)
	}

	// 2. User confirms the persisted prose action leaving masked email/phone untouched.
	if err := chatSvc.HandleChat(ctx, session, domain.ChatRequest{
		ConversationID: convID,
		Confirm: &domain.ActionConfirmRequest{
			ConversationID: convID,
			ActionID:       "create-eli-prose",
			Inputs: map[string]any{
				"name":   "Eli Matias",
				"email":  "e***s@gmail.com",
				"phone":  "***7539",
				"source": "MANUAL",
			},
		},
	}, nil); err != nil {
		t.Fatalf("Turn 2 Confirm failed: %v", err)
	}
	if len(capturedCreateArgs) != 1 || capturedCreateArgs[0]["email"] != "elias@gmail.com" || capturedCreateArgs[0]["phone"] != "(11) 92089-7539" {
		t.Fatalf("prose suitee_action did not detokenize real PII for MCP: %#v", capturedCreateArgs)
	}
	for _, rawDS := range dsRequests {
		if strings.Contains(rawDS, "elias@gmail.com") || strings.Contains(rawDS, "92089-7539") {
			t.Fatalf("DeepSeek payload leaked raw PII: %s", rawDS)
		}
	}

	// 3. Guard unit check when vault does NOT contain a masked string (expired/unrecoverable):
	shield := privacy.NewEphemeralSession()
	// 3a. create_lead with masked email fails closed before MCP.
	outCreate, hasErr := chatSvc.executeMCPTool(ctx, session, shield, "tenant-1", "acc-1", convID, "create_lead", "c-block", map[string]any{
		"name":   "Eli Matias",
		"email":  "e***s@gmail.com",
		"phone":  "+5511920897539",
		"source": "MANUAL",
	}, nil, nil)
	if !hasErr || !strings.Contains(strings.ToLower(outCreate), "mascarad") || len(capturedCreateArgs) != 1 {
		t.Fatalf("expected create_lead with masked email to fail closed without calling MCP, got out=%q err=%v calls=%d", outCreate, hasErr, len(capturedCreateArgs))
	}

	// 3b. update_lead with masked email alongside real status change strips masked email so DB isn't corrupted.
	_, hasErr = chatSvc.executeMCPTool(ctx, session, shield, "tenant-1", "acc-1", convID, "update_lead", "u-strip", map[string]any{
		"lead_id": "lead-1",
		"email":   "e***s@gmail.com",
		"status":  "QUALIFIED",
	}, map[string]any{
		"lead_id": "lead-1",
		"email":   "e***s@gmail.com",
		"status":  "QUALIFIED",
	}, nil)
	if hasErr || len(capturedUpdateArgs) != 1 || capturedUpdateArgs[0]["email"] != nil || capturedUpdateArgs[0]["status"] != "QUALIFIED" {
		t.Fatalf("expected update_lead to strip unedited masked email and preserve status update, got err=%v args=%#v", hasErr, capturedUpdateArgs)
	}

	// 3c. add_lead_note with Markdown bold formatting should NOT be flagged as masked PII.
	_, hasErr = chatSvc.executeMCPTool(ctx, session, shield, "tenant-1", "acc-1", convID, "add_lead_note", "n-ok", map[string]any{
		"lead_id": "lead-1",
		"content": "**Prioridade alta** — aguardando retorno.",
	}, nil, nil)
	if hasErr {
		t.Fatalf("legitimate Markdown note unexpectedly blocked")
	}
}

func TestChatService_NativeConfirmWithScreenContextPreservesToolResultForLLM(t *testing.T) {
	mcpSrv := server.NewMCPServer("test-mcp-confirm-order", "1.0.0")
	mcpSrv.AddTool(mcp.NewTool("create_lead",
		mcp.WithReadOnlyHintAnnotation(false),
		mcp.WithString("name"),
		mcp.WithString("phone"),
		mcp.WithString("email"),
	), func(_ context.Context, req mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		args := req.GetArguments()
		if args["phone"] != "+5511988880346" || args["email"] != "amanda@email.com" {
			return mcp.NewToolResultError("missing detokenized pii"), nil
		}
		return mcp.NewToolResultText(`{"id":"540b7f4a-0000-0000-0000-000000000001","name":"Amanda Teste","status":"NEW"}`), nil
	})

	sseMCP := server.NewSSEServer(mcpSrv, server.WithMessageEndpoint("/mcp/messages"))
	mux := http.NewServeMux()
	mux.Handle("/mcp/sse", sseMCP.SSEHandler())
	mux.Handle("/mcp/messages", sseMCP.MessageHandler())
	mcpHTTP := httptest.NewServer(mux)
	defer mcpHTTP.Close()

	var dsRequests []string
	dsHTTP := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		dsRequests = append(dsRequests, string(body))
		var bodyMap struct {
			Stream bool `json:"stream"`
		}
		_ = json.Unmarshal(body, &bodyMap)
		if !bodyMap.Stream {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"choices": []map[string]any{{
					"message": map[string]any{
						"role":    "assistant",
						"content": "Lead Amanda Teste cadastrado com sucesso.",
					},
				}},
			})
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		chunk, _ := json.Marshal(map[string]any{
			"choices": []map[string]any{{
				"delta": map[string]any{
					"tool_calls": []map[string]any{{
						"index": 0,
						"id":    "call_confirm_native_1",
						"type":  "function",
						"function": map[string]any{
							"name":      "create_lead",
							"arguments": `{"name":"Amanda Teste","phone":"«PII:FONE:1»","email":"«PII:EMAIL:1»"}`,
						},
					}},
				},
			}},
		})
		_, _ = fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", string(chunk))
	}))
	defer dsHTTP.Close()

	repo := &memConvRepo{}
	invRepo := &memToolInvRepo{}
	vault := privacy.NewMemoryVaultStore()
	chatSvc := NewChatService(
		NewDeepseekClient("k", dsHTTP.URL, "", 10*time.Second),
		NewMCPClient(mcpHTTP.URL),
		NewPromptBuilder(),
		repo,
		invRepo,
		5,
		1024,
	).WithPermissionProvider(allowWritePermProvider{}).WithPrivacyStore(vault)

	ctx := appCtx.WithTenantID(context.Background(), "tenant-1")
	ctx = appCtx.WithAccountID(ctx, "acc-1")
	ctx = appCtx.WithFunctionalRole(ctx, "corretor")
	session, err := chatSvc.mcp.Connect(ctx, "tenant-1", "tok-1")
	if err != nil {
		t.Fatalf("MCP Connect: %v", err)
	}
	defer session.Close()

	screenCtx := map[string]any{"screen": "Leads", "path": "/leads"}

	if err := chatSvc.HandleChat(ctx, session, domain.ChatRequest{
		Message:       "Cadastre Amanda Teste, telefone +5511988880346, email amanda@email.com",
		ScreenContext: screenCtx,
	}, nil); err != nil {
		t.Fatalf("turn 1 failed: %v", err)
	}
	convID := repo.convs[0].ID

	if err := chatSvc.HandleChat(ctx, session, domain.ChatRequest{
		ConversationID: convID,
		Message:        "Confirmar",
		ScreenContext:  screenCtx,
		Confirm: &domain.ActionConfirmRequest{
			ActionID: "call_confirm_native_1",
			Inputs:   map[string]any{"name": "Amanda Teste", "phone": "***0346", "email": "a***a@email.com"},
		},
	}, nil); err != nil {
		t.Fatalf("confirm turn failed: %v", err)
	}

	if len(dsRequests) < 2 {
		t.Fatalf("expected 2 DeepSeek calls, got %d", len(dsRequests))
	}
	confirmPayload := dsRequests[1]
	if !strings.Contains(confirmPayload, `"tool_call_id":"call_confirm_native_1"`) || !strings.Contains(confirmPayload, "540b7f4a-0000-0000-0000-000000000001") {
		t.Fatalf("expected confirmation ChatNoTools request to retain matched tool_call_id and MCP result despite screenContext, got: %s", confirmPayload)
	}
	if strings.Contains(confirmPayload, "[PII:") || !strings.Contains(confirmPayload, "«PII:FONE:1»") {
		t.Fatalf("expected intact «PII:...» session tokens (not mutilated [PII:...) in confirmation history, got: %s", confirmPayload)
	}
}
