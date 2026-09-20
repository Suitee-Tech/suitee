package services

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"sort"
	"strings"
	"testing"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// P1/A3+A9 — a lista de canais do portal passa a ser tenant-scoped.
//
// O `ListChannelsByParticipant` do toca-comm era `?participant=` sem tenant
// ("across all tenants"): com a chave interna, listava canais de qualquer
// tenant. Como o `tenant_id` do cliente do portal é a própria conta (VerifyOTP),
// o tenant do canal tem de vir dos NEGÓCIOS em que ele é parte — é o que este
// teste trava: um tenant por negócio, união por participante, sem chamar o
// toca-comm sem tenant.
func TestListMyChannelsQueriesOnlyTenantsFromTheClientsDeals(t *testing.T) {
	t.Setenv("COMM_SERVICE_URL", "http://comm.test")
	t.Setenv("INTERNAL_API_KEY", "test-key")
	const account = "acc-cliente"
	tenantA := "11111111-1111-4111-8111-111111111111"
	tenantB := "22222222-2222-4222-8222-222222222222"

	repo := newInMemoryDealRepo(
		&deal.Deal{ID: "deal-a", TenantID: tenantA},
		&deal.Deal{ID: "deal-b", TenantID: tenantA}, // mesmo tenant: uma consulta só
		&deal.Deal{ID: "deal-c", TenantID: tenantB},
	)
	repo.partyAccountID = account

	var paths []string
	comm := clients.NewCommClient()
	comm.BaseClient.HTTPClient.Transport = portalVisitTransport(func(r *http.Request) (*http.Response, error) {
		paths = append(paths, r.URL.Path+"?"+r.URL.RawQuery)
		if !strings.Contains(r.URL.RawQuery, "tenant_id=") {
			t.Errorf("chamada ao toca-comm SEM tenant: %s", r.URL.RawQuery)
		}
		tenant := r.URL.Query().Get("tenant_id")
		body, _ := json.Marshal(map[string]any{
			"success": true,
			"data": []map[string]any{
				{"id": "canal-" + tenant[:4], "tenant_id": tenant, "participants": []string{account}, "updated_at": "2026-09-19T10:00:00Z"},
				{"id": "canal-duplicado", "tenant_id": tenant, "participants": []string{account}, "updated_at": "2026-09-19T09:00:00Z"},
			},
		})
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(bytes.NewReader(body)), Header: make(http.Header)}, nil
	})

	svc := &DealService{repo: repo, commClient: comm}
	channels, err := svc.ListMyChannels(context.Background(), account)
	if err != nil {
		t.Fatalf("ListMyChannels: %v", err)
	}

	if len(paths) != 2 {
		t.Fatalf("esperava 2 consultas (um por tenant distinto), veio %d: %v", len(paths), paths)
	}
	for _, p := range paths {
		if !strings.Contains(p, "participant="+account) {
			t.Errorf("consulta sem o participante: %s", p)
		}
	}

	// O canal "duplicado" aparece nos dois tenants: a união não pode repetir.
	ids := map[string]int{}
	for _, ch := range channels {
		ids[ch.ID]++
	}
	for id, n := range ids {
		if n > 1 {
			t.Errorf("canal %s apareceu %d vezes na lista do portal", id, n)
		}
	}
	if len(channels) == 0 {
		t.Fatal("nenhum canal devolvido")
	}

	// Ordenação: mais recente primeiro (o portal depende disso para a lista).
	if !sort.SliceIsSorted(channels, func(i, j int) bool { return channels[i].UpdatedAt > channels[j].UpdatedAt }) {
		t.Errorf("canais fora de ordem de atualização: %+v", channels)
	}
}

// Sem negócio, nenhuma consulta ao toca-comm — e nenhuma lista cross-tenant.
func TestListMyChannelsWithoutDealsDoesNotQueryComm(t *testing.T) {
	t.Setenv("COMM_SERVICE_URL", "http://comm.test")
	repo := newInMemoryDealRepo()

	called := false
	comm := clients.NewCommClient()
	comm.BaseClient.HTTPClient.Transport = portalVisitTransport(func(*http.Request) (*http.Response, error) {
		called = true
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"success":true,"data":[]}`)), Header: make(http.Header)}, nil
	})

	svc := &DealService{repo: repo, commClient: comm}
	channels, err := svc.ListMyChannels(context.Background(), "acc-sem-negocio")
	if err != nil {
		t.Fatalf("ListMyChannels: %v", err)
	}
	if called {
		t.Fatal("o toca-comm foi consultado sem nenhum tenant derivável")
	}
	if len(channels) != 0 {
		t.Fatalf("esperava lista vazia, veio %+v", channels)
	}
}

// Indisponibilidade do toca-comm não pode virar "você não tem canais": sem
// nenhum dado, o erro sobe (a tela tem estado de erro); com dados parciais, a
// lista parcial é mostrada.
func TestListMyChannelsSurfacesCommFailureWhenNothingCouldBeRead(t *testing.T) {
	t.Setenv("COMM_SERVICE_URL", "http://comm.test")
	t.Setenv("INTERNAL_API_KEY", "test-key")
	const account = "acc-cliente"

	repo := newInMemoryDealRepo(&deal.Deal{ID: "deal-a", TenantID: "11111111-1111-4111-8111-111111111111"})
	repo.partyAccountID = account

	comm := clients.NewCommClient()
	comm.BaseClient.HTTPClient.Transport = portalVisitTransport(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: http.StatusInternalServerError, Body: io.NopCloser(strings.NewReader(`{"message":"boom"}`)), Header: http.Header{}}, nil
	})

	svc := &DealService{repo: repo, commClient: comm}
	if _, err := svc.ListMyChannels(context.Background(), account); err == nil {
		t.Fatal("falha do toca-comm foi apresentada como lista vazia")
	}
}
