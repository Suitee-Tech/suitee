package repositories

import (
	"context"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// portalDealRepository atende as operações de negócio usadas pelo PORTAL DO
// CLIENTE no POOL DE SERVIÇO (BYPASSRLS), com uma transação CURTA por operação.
//
// Por que existe: o portal é cross-tenant por definição — o token de um cliente
// (OTP) tem `app_metadata.tenant_id` = a conta local DELE, enquanto o negócio,
// o checklist, as propostas e os favoritos pertencem ao tenant da IMOBILIÁRIA.
// A RLS de `deal.deals` filtra por `tenant_id = jwt.app_metadata.tenant_id`, então
// sob o pool de aplicação TUDO o que o cliente lê ou escreve voltava vazio: ele
// perdia o acompanhamento do negócio na esteira e os fluxos de aceitar proposta
// e enviar documento falhavam.
//
// A AUTORIZAÇÃO não muda: as rotas do portal resolvem o negócio por
// `findMyDeal`, que só devolve o negócio em que o cliente autenticado é
// signatário (account_id ou e-mail do token), e o `tenant_id` passado adiante é
// o do PRÓPRIO negócio. O pool de serviço apenas remove o filtro de tenant, que
// não se aplica a este ator.
//
// Cada método abre a transação de serviço em volta da MESMA implementação do
// repositório comum (embutida): nada de SQL duplicado e nada de transação
// segurando a requisição inteira — o que, com o frontend disparando as seções
// em paralelo, esgotava o pool e devolvia 504.
type portalDealRepository struct {
	deal.Repository
	db *database.PostgresDB
}

// NewPortalDealRepository monta o repositório do portal sobre o de aplicação
// (que segue atendendo as rotas de operador, tenant-scoped).
func NewPortalDealRepository(db *database.PostgresDB) deal.Repository {
	return &portalDealRepository{Repository: NewDealPostgresRepository(db), db: db}
}

func (r *portalDealRepository) serviceContext(ctx context.Context, fn func(context.Context) error) error {
	if r.db == nil {
		return fn(ctx)
	}
	return r.db.RunInServiceContext(ctx, fn)
}

func (r *portalDealRepository) GetByID(ctx context.Context, tenantID, id string) (*deal.Deal, error) {
	var out *deal.Deal
	err := r.serviceContext(ctx, func(serviceCtx context.Context) error {
		var lookupErr error
		out, lookupErr = r.Repository.GetByID(serviceCtx, tenantID, id)
		return lookupErr
	})
	return out, err
}

func (r *portalDealRepository) Update(ctx context.Context, d *deal.Deal) error {
	return r.serviceContext(ctx, func(serviceCtx context.Context) error {
		return r.Repository.Update(serviceCtx, d)
	})
}
