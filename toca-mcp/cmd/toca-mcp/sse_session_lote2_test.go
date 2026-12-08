package main

import (
	"bufio"
	"context"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/mark3labs/mcp-go/server"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
)

func TestMCPSSE_SessionBoundToOwnerTenantAndAccount(t *testing.T) {
	assinador := iniciarJWKSDeTeste(t)
	srv := novoServidorDeTeste(t, server.NewMCPServer("toca-mcp-sse-test", "1.0.0"))

	tokenOwner := assinador.token(t, func(c *pkgAuth.Claims) {
		c.Subject = "owner-acc"
		c.AppMetadata.TenantID = "tenant-a"
	})
	tokenSameTenantOtherUser := assinador.token(t, func(c *pkgAuth.Claims) {
		c.Subject = "other-acc"
		c.AppMetadata.TenantID = "tenant-a"
	})
	tokenOtherTenantSameUser := assinador.token(t, func(c *pkgAuth.Claims) {
		c.Subject = "owner-acc"
		c.AppMetadata.TenantID = "tenant-b"
	})

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	sseReq, err := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/mcp/sse", nil)
	if err != nil {
		t.Fatalf("new SSE request: %v", err)
	}
	sseReq.Header.Set("Authorization", "Bearer "+tokenOwner)
	sseResp, err := srv.Client().Do(sseReq)
	if err != nil {
		t.Fatalf("GET /mcp/sse: %v", err)
	}
	defer sseResp.Body.Close()

	re := regexp.MustCompile(`sessionId=([A-Za-z0-9._-]+)`)
	var sessionID string
	scanner := bufio.NewScanner(sseResp.Body)
	for scanner.Scan() {
		if m := re.FindStringSubmatch(scanner.Text()); len(m) == 2 {
			sessionID = m[1]
			break
		}
	}
	if sessionID == "" {
		t.Fatalf("expected SSE endpoint event with sessionId")
	}

	postMsg := func(tok, sid string) int {
		req, err := http.NewRequest(http.MethodPost, srv.URL+"/mcp/messages?sessionId="+sid, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"ping"}`))
		if err != nil {
			t.Fatalf("new POST: %v", err)
		}
		req.Header.Set("Authorization", "Bearer "+tok)
		req.Header.Set("Content-Type", "application/json")
		resp, err := srv.Client().Do(req)
		if err != nil {
			t.Fatalf("POST /mcp/messages: %v", err)
		}
		_ = resp.Body.Close()
		return resp.StatusCode
	}

	if code := postMsg(tokenSameTenantOtherUser, sessionID); code != http.StatusForbidden {
		t.Fatalf("same-tenant different user got %d, expected 403", code)
	}
	if code := postMsg(tokenOtherTenantSameUser, sessionID); code != http.StatusForbidden {
		t.Fatalf("different tenant got %d, expected 403", code)
	}
	if code := postMsg(tokenOwner, sessionID); code != http.StatusAccepted && code != http.StatusOK {
		t.Fatalf("session owner got %d, expected 202/200", code)
	}
	if code := postMsg(tokenOwner, "unknown-session-id"); code != http.StatusBadRequest {
		t.Fatalf("unknown sessionId got %d, expected 400", code)
	}
}
