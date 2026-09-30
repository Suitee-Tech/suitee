package services

import (
	"context"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
)

// WithServiceScope marca o contexto do handler para que os acessos ao banco
// usem o pool service-role (BYPASSRLS).
//
// Por que: consumidores de evento rodam SEM JWT. A política de RLS de
// `deal.contracts`/`deal.deals` compara `tenant_id` com `auth.jwt()`; sem claims,
// o pool de aplicação devolve ZERO linhas SEM erro — medido no beta em
// 30/09/2026, com o `tenant_id` explícito no WHERE: 0 linhas pelo pool de app e
// 1 pelo de serviço. Na prática o handler conclui "contract not found", o evento
// esgota as retentativas e vai para a DLQ, e o contrato 277b965e ficou preso em
// PENDING_SIGNATURE com o envelope já assinado no provedor.
//
// Não abre transação (diferente de `RunInServiceContext`): estes handlers fazem
// chamadas de rede (Clicksign, storage) e segurar uma conexão do pool durante o
// download esgotaria o `DATABASE_MAX_POOL_SIZE`.
//
// O tenant continua vindo do payload do evento e segue no WHERE dos
// repositórios; o pool de serviço só remove o filtro de RLS que não se aplica a
// este ator (não há usuário na ponta).
func WithServiceScope(handler events.EventHandler) events.EventHandler {
	if handler == nil {
		return nil
	}
	return func(ctx context.Context, evt events.Event) error {
		return handler(database.WithServiceScope(ctx), evt)
	}
}
