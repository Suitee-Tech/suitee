package routes

import (
	"context"
	"errors"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
)

// serviceTxRunner é a parte do PostgresDB que o middleware do portal usa. É uma
// interface (e não o *database.PostgresDB) para o teste poder injetar um dublê e
// provar o contrato do middleware sem banco.
type serviceTxRunner interface {
	RunInServiceContext(ctx context.Context, fn func(context.Context) error) error
}

// clientPortalServiceTx roda a rota INTEIRA do portal do cliente dentro de uma
// transação do POOL DE SERVIÇO (BYPASSRLS).
//
// Por que isso é necessário: o portal do cliente é cross-tenant por definição.
// O token de um cliente (OTP) carrega `app_metadata.tenant_id` = a conta local
// DELE, enquanto o negócio, o checklist e os documentos pertencem ao tenant da
// IMOBILIÁRIA. A RLS de `deal.deals` filtra por
// `tenant_id = jwt.app_metadata.tenant_id`, então TODA leitura e TODA escrita
// feita pelo cliente voltava vazia — o cliente perdia a visão de acompanhamento
// do negócio (propostas, documentos, assinatura) e os fluxos de aceitar
// proposta / enviar documento falhavam, mesmo com o negócio na esteira.
//
// A AUTORIZAÇÃO continua no serviço, sem mudança: cada rota do portal resolve o
// negócio por `findMyDeal`, que só devolve o negócio em que o cliente
// autenticado é signatário (account_id ou e-mail do token). O pool de serviço
// apenas remove o filtro de tenant, que não se aplica a este ator — é o mesmo
// arranjo usado nas leituras cross-tenant do portal no toca-crm.
//
// Sem pool de serviço disponível (ambientes de teste sem a credencial), o
// handler roda sem transação: nada ganha privilégio (a RLS volta a valer) e a
// rota degrada para o comportamento anterior em vez de falhar no boot.
func clientPortalServiceTx(runner serviceTxRunner) gin.HandlerFunc {
	return func(c *gin.Context) {
		if runner == nil {
			c.Next()
			return
		}

		err := runner.RunInServiceContext(c.Request.Context(), func(ctx context.Context) error {
			c.Request = c.Request.WithContext(ctx)
			c.Next()
			return nil
		})
		switch {
		case err == nil:
			return
		case errors.Is(err, database.ErrServiceRoleRequired):
			logger.Warn("client portal running without service pool; RLS will hide cross-tenant data",
				"path", c.Request.URL.Path)
			if !c.Writer.Written() {
				c.Next()
			}
		default:
			logger.Error("client portal service transaction failed", map[string]interface{}{
				"error": err.Error(),
				"path":  c.Request.URL.Path,
			})
			if !c.Writer.Written() {
				response.InternalError(c, err)
			}
		}
	}
}
