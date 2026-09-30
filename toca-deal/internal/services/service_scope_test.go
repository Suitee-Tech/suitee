package services

import (
	"context"
	"errors"
	"testing"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
)

type noopEvent struct{ name string }

func (e noopEvent) Name() string    { return e.name }
func (e noopEvent) Payload() any    { return map[string]interface{}{"tenant_id": "tenant-1"} }
func (e noopEvent) EventID() string { return "evt-1" }

// O consumidor de evento roda sem JWT: sem o marcador de escopo de serviço o
// acesso ao banco cai no pool de aplicação e a RLS devolve zero linhas sem erro
// (contrato "não encontrado" → DLQ). O teste trava o marcador no contexto que
// chega ao handler.
func TestWithServiceScopeMarksHandlerContext(t *testing.T) {
	var got bool
	handler := func(ctx context.Context, _ events.Event) error {
		got = database.ServiceScopeFromCtx(ctx)
		return nil
	}

	if err := WithServiceScope(handler)(context.Background(), noopEvent{name: "signature.signer_signed"}); err != nil {
		t.Fatalf("handler: %v", err)
	}
	if !got {
		t.Error("handler não recebeu o marcador de escopo de serviço — a leitura sob RLS voltaria vazia")
	}
}

// Sem o wrapper o contexto não é marcado (documenta a diferença).
func TestWithServiceScopeDoesNotLeakToRawHandler(t *testing.T) {
	var got bool
	handler := func(ctx context.Context, _ events.Event) error {
		got = database.ServiceScopeFromCtx(ctx)
		return nil
	}
	if err := handler(context.Background(), noopEvent{name: "x"}); err != nil {
		t.Fatal(err)
	}
	if got {
		t.Error("contexto sem wrapper não pode estar marcado")
	}
}

// Erro do handler precisa continuar propagando (é ele que dispara retry/DLQ).
func TestWithServiceScopePropagatesHandlerError(t *testing.T) {
	want := errors.New("falha do handler")
	handler := func(context.Context, events.Event) error { return want }
	if err := WithServiceScope(handler)(context.Background(), noopEvent{name: "x"}); !errors.Is(err, want) {
		t.Fatalf("erro = %v, want %v", err, want)
	}
}

// Handler nil não pode virar panic no boot.
func TestWithServiceScopeNilHandler(t *testing.T) {
	if WithServiceScope(nil) != nil {
		t.Error("handler nil deveria devolver nil")
	}
}
