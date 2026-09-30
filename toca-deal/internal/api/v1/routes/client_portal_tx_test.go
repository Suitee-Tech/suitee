package routes

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/database"
)

// O portal do cliente é cross-tenant: o token do cliente tem
// `app_metadata.tenant_id` = a conta local dele, e a RLS de `deal.deals` filtra
// por esse tenant. Sem rodar a rota no pool de serviço (BYPASSRLS) a lista de
// negócios, o checklist e as escritas do cliente voltavam vazios — o cliente
// perdia a visão de acompanhamento do negócio na esteira.
//
// O contrato testado aqui: o handler roda DENTRO do callback do pool de serviço,
// com o ctx devolvido por ele; e sem pool disponível (testes/dev) a rota ainda
// roda — degradando para a RLS do pool de aplicação, nunca com 500.

type recordingRunner struct {
	calls     int
	err       error
	insideCtx context.Context
}

func (r *recordingRunner) RunInServiceContext(ctx context.Context, fn func(context.Context) error) error {
	r.calls++
	if r.err != nil {
		return r.err
	}
	serviceCtx := context.WithValue(ctx, runnerMarkerKey{}, "service-pool")
	r.insideCtx = serviceCtx
	return fn(serviceCtx)
}

type runnerMarkerKey struct{}

func newPortalTestEngine(runner serviceTxRunner, handler gin.HandlerFunc) *gin.Engine {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	group := engine.Group("/client-portal")
	group.Use(clientPortalServiceTx(runner))
	group.GET("/deals", handler)
	return engine
}

func TestClientPortalRunsInsideServicePoolContext(t *testing.T) {
	runner := &recordingRunner{}
	var received context.Context
	var requestCtx context.Context

	engine := newPortalTestEngine(runner, func(c *gin.Context) {
		received = c.Request.Context()
		requestCtx = c.Request.Context()
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/client-portal/deals", nil))

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, esperado 200", recorder.Code)
	}
	if runner.calls != 1 {
		t.Fatalf("pool de serviço chamado %d vezes, esperado 1", runner.calls)
	}
	if requestCtx == nil || requestCtx.Value(runnerMarkerKey{}) != "service-pool" {
		t.Fatal("handler não recebeu o contexto do pool de serviço")
	}
	if received != runner.insideCtx {
		t.Fatal("contexto do handler difere do contexto entregue pelo pool de serviço")
	}
}

func TestClientPortalWithoutServicePoolStillServesTheRoute(t *testing.T) {
	runner := &recordingRunner{err: database.ErrServiceRoleRequired}
	handled := false

	engine := newPortalTestEngine(runner, func(c *gin.Context) {
		handled = true
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/client-portal/deals", nil))

	if !handled {
		t.Fatal("sem pool de serviço o handler não rodou (a rota do portal ficaria inutilizável)")
	}
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, esperado 200 (degradação para RLS, não erro)", recorder.Code)
	}
}

func TestClientPortalServiceFailureReturnsError(t *testing.T) {
	runner := &recordingRunner{err: errors.New("pool indisponível")}

	engine := newPortalTestEngine(runner, func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	recorder := httptest.NewRecorder()
	engine.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/client-portal/deals", nil))

	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, esperado 500 quando a transação de serviço não abre", recorder.Code)
	}
}
