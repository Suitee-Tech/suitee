package main

import (
	"bytes"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/mark3labs/mcp-go/mcp"
	"github.com/mark3labs/mcp-go/server"
)

func TestRequestArgsAndRequireStringArg(t *testing.T) {
	t.Run("nil or non-map arguments never panic and return empty mutable map", func(t *testing.T) {
		for _, raw := range []any{nil, "invalid", 42} {
			args := requestArgs(mcp.CallToolRequest{
				Params: mcp.CallToolParams{Arguments: raw},
			})
			if args == nil {
				t.Fatalf("expected non-nil map for %#v", raw)
			}
			args["dry_run"] = true
			delete(args, "dry_run")
		}
	})

	t.Run("clones map so handler mutations do not alter caller map", func(t *testing.T) {
		src := map[string]any{"lead_id": "  lead-123  ", "dry_run": true}
		cloned := requestArgs(mcp.CallToolRequest{
			Params: mcp.CallToolParams{Arguments: src},
		})
		delete(cloned, "dry_run")
		if _, exists := src["dry_run"]; !exists {
			t.Fatal("mutating cloned args unexpectedly mutated caller map")
		}
		val, errRes := requireStringArg(cloned, "lead_id")
		if errRes != nil || val != "lead-123" {
			t.Fatalf("expected trimmed 'lead-123', got val=%q errRes=%+v", val, errRes)
		}
		if _, missErr := requireStringArg(cloned, "missing_key"); missErr == nil || !missErr.IsError {
			t.Fatalf("expected tool error for missing key, got %+v", missErr)
		}
	})
}

func TestReadBoundedBodyAndURLHelpers(t *testing.T) {
	data, err := readBoundedBody(strings.NewReader("hello"), 5)
	if err != nil || string(data) != "hello" {
		t.Fatalf("expected exact-limit read to succeed, got data=%q err=%v", data, err)
	}

	if _, err := readBoundedBody(strings.NewReader("hello!"), 5); !errors.Is(err, errBodyTooLarge) {
		t.Fatalf("expected errBodyTooLarge, got %v", err)
	}

	args := map[string]any{
		"limit":  float64(999),
		"offset": float64(-10),
		"q":      "apto / centro?a=1",
		"active": false,
	}
	lim, off := boundedPagination(args, 10, 50)
	if lim != 50 || off != 0 {
		t.Fatalf("expected clamped lim=50 off=0, got lim=%v off=%v", lim, off)
	}

	endpoint := appendQueryParams("/api/v1/leads?limit=50&offset=0", args, []string{"q"}, nil, []string{"active"})
	if !strings.Contains(endpoint, "q="+url.QueryEscape("apto / centro?a=1")) || !strings.Contains(endpoint, "active=false") {
		t.Fatalf("unexpected encoded query string: %s", endpoint)
	}
}

func TestMCPMessagesRejectsOversizedBodyWith413(t *testing.T) {
	assinador := iniciarJWKSDeTeste(t)
	srv := novoServidorDeTeste(t, server.NewMCPServer("toca-mcp-test", "1.0.0"))

	oversized := bytes.Repeat([]byte("a"), int(maxMCPRequestBodyBytes)+64)
	req, err := http.NewRequest(http.MethodPost, srv.URL+"/mcp/messages?sessionId=test", bytes.NewReader(oversized))
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+assinador.token(t, nil))

	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatalf("POST /mcp/messages: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 Request Entity Too Large, got %d", resp.StatusCode)
	}
}

func TestRejectMaskedLeadArgsAndNormalizeCreateLeadArgs(t *testing.T) {
	if msg := rejectMaskedLeadArgs(map[string]any{
		"name":  "Eli Matias",
		"email": "e***s@gmail.com",
		"phone": "+5511920897539",
	}, "name", "email", "phone"); !strings.Contains(msg, "invalid email") {
		t.Fatalf("expected masked email rejection, got %q", msg)
	}

	if msg := rejectMaskedLeadArgs(map[string]any{
		"name":  "Eli Matias",
		"email": "elias@gmail.com",
		"phone": "***7539",
	}, "name", "email", "phone"); !strings.Contains(msg, "invalid phone") {
		t.Fatalf("expected masked phone rejection, got %q", msg)
	}

	if msg := rejectMaskedLeadArgs(map[string]any{
		"name":  "Eli Matias",
		"email": "elias@gmail.com",
		"phone": "+5511920897539",
	}, "name", "email", "phone"); msg != "" {
		t.Fatalf("expected clean values allowed, got %q", msg)
	}

	args := map[string]any{"name": "Eli Matias", "type": "inquilino"}
	normalizeCreateLeadArgs(args)
	if args["source"] != "MANUAL" || args["role"] != "tenant" {
		t.Fatalf("unexpected normalized lead args: %#v", args)
	}
}

func TestNormalizeToolHelpersAndDryRunPreview(t *testing.T) {
	appt := map[string]any{"date": "2026-04-10T17:00:00Z", "type": "visit", "status": "confirmed", "priority": "high"}
	normalizeAppointmentArgs(appt, false)
	if appt["date"] != "2026-04-10" || appt["time"] != "14:00" || appt["end_time"] != "15:00" || appt["type"] != "Visita" || appt["status"] != "Confirmado" || appt["priority"] != "Alta" {
		t.Fatalf("unexpected normalized appointment args: %#v", appt)
	}

	insp := map[string]any{"type": "saida", "status": "concluida"}
	normalizeInspectionArgs(insp, false)
	if insp["type"] != "EXIT" || insp["status"] != "Concluída" || insp["time_zone"] != "America/Sao_Paulo" {
		t.Fatalf("unexpected normalized inspection args: %#v", insp)
	}

	if got := normalizeChecklistStatus("aprovado"); got != "APPROVED" {
		t.Fatalf("expected APPROVED, got %q", got)
	}

	prop := buildCreatePropertyPayload(map[string]any{
		"title":        "Apartamento Jardins",
		"type":         "apartment",
		"status":       "available",
		"price":        float64(1500000),
		"bedrooms":     float64(3),
		"area":         float64(120),
		"neighborhood": "Jardins",
	})
	if prop["property_type"] != "apartment" || prop["listing_type"] != "sale" || prop["publication_status"] != "published" {
		t.Fatalf("unexpected buildCreatePropertyPayload header fields: %#v", prop)
	}

	ep := appendQueryParams("/api/v1/properties?limit=10", map[string]any{"min_price": float64(1500000)}, nil, []string{"min_price"}, nil)
	if strings.Contains(ep, "e+06") || !strings.Contains(ep, "min_price=1500000") {
		t.Fatalf("expected non-scientific float encoding, got %q", ep)
	}

	dry := dryRunResult("create_lead", "POST", "/api/v1/leads", map[string]any{"name": "Teste"})
	if dry == nil || dry.IsError {
		t.Fatalf("expected valid dry-run result, got %+v", dry)
	}
}
