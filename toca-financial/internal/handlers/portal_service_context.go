package handlers

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
)

const maxPortalMergeWindow int64 = 1000

// portalScopeResolver é implementado pelo repositório cross-tenant.
type portalScopeResolver interface {
	LeadScopesForAccount(ctx context.Context, accountID, email string) ([]repository.PortalLeadScope, error)
}

type ctxPortalScopesKey struct{}

func withPortalScopes(ctx context.Context, scopes []repository.PortalLeadScope) context.Context {
	return context.WithValue(ctx, ctxPortalScopesKey{}, scopes)
}

func portalScopesFromCtx(ctx context.Context) []repository.PortalLeadScope {
	scopes, _ := ctx.Value(ctxPortalScopesKey{}).([]repository.PortalLeadScope)
	return scopes
}

// resolvePortalScopes returns the authorized (tenant, leadIDs) scopes for the
// caller. Multi-agency middleware seeds all authorized scopes on context; unit
// tests invoking handlers directly fall back to context tenant + LeadIDsForAccount.
func resolvePortalScopes(c *gin.Context, crossRepo repository.CrossTenantRepository, missingAccountStatus int) ([]repository.PortalLeadScope, bool) {
	ctx := c.Request.Context()
	accountID, _ := pkgcontext.GetAccountID(ctx)
	if scopes := portalScopesFromCtx(ctx); len(scopes) > 0 {
		if accountID == "" {
			if missingAccountStatus == 403 {
				response.Forbidden(c, "account context required")
			} else {
				response.Unauthorized(c, "unauthorized")
			}
			return nil, false
		}
		out := make([]repository.PortalLeadScope, 0, len(scopes))
		for _, sc := range scopes {
			if sc.TenantID != "" && len(sc.LeadIDs) > 0 {
				out = append(out, sc)
			}
		}
		return out, true
	}

	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil || strings.TrimSpace(tenantID) == "" {
		response.Forbidden(c, "tenant context required")
		return nil, false
	}
	if accountID == "" {
		if missingAccountStatus == 403 {
			response.Forbidden(c, "account context required")
		} else {
			response.Unauthorized(c, "unauthorized")
		}
		return nil, false
	}
	leadIDs, err := crossRepo.LeadIDsForAccount(ctx, tenantID, accountID)
	if err != nil {
		respondInternalError(c, err)
		return nil, false
	}
	if len(leadIDs) == 0 {
		return nil, true
	}
	return []repository.PortalLeadScope{{TenantID: tenantID, LeadIDs: leadIDs}}, true
}

func sortPortalScopes(scopes []repository.PortalLeadScope) []repository.PortalLeadScope {
	out := slices.Clone(scopes)
	slices.SortFunc(out, func(a, b repository.PortalLeadScope) int {
		return strings.Compare(a.TenantID, b.TenantID)
	})
	return out
}

// portalServiceContext prepara as rotas do PORTAL DO CLIENTE no financeiro.
//
// Dois problemas resolvidos de uma vez:
//
//  1. TENANT: as rotas usavam `context.GetTenantID` — que para um cliente OTP é
//     a conta local DELE, enquanto locações, cobranças, repasses e informes são
//     do tenant da IMOBILIÁRIA. Aqui os vínculos do cliente (leads por conta ou
//     e-mail) são resolvidos no pool de serviço; `?tenant_id=`/`X-Tenant-Id`
//     (quando diferente do tenant local do token) precisa pertencer aos
//     vínculos do caller, e todos os vínculos autorizados seguem no contexto.
//  2. RLS: o cliente é cross-tenant e as leituras filtravam tudo no pool de
//     aplicação; a rota roda numa transação do pool de serviço, com a
//     autorização feita pelos próprios handlers (account_id/e-mail do token ×
//     leads do cliente).
func portalServiceContext(runner *database.PostgresDB, crossRepo repository.CrossTenantRepository) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx := c.Request.Context()
		resolver, canResolve := crossRepo.(portalScopeResolver)
		if runner == nil || !canResolve {
			c.Next()
			return
		}

		tokenTenantID, _ := pkgcontext.GetTenantID(ctx)
		requestedTenant := strings.TrimSpace(c.Query("tenant_id"))
		if requestedTenant == "" {
			requestedTenant = strings.TrimSpace(c.GetHeader("X-Tenant-Id"))
		}

		accountID, _ := pkgcontext.GetAccountID(ctx)
		email, _ := pkgcontext.GetEmail(ctx)
		if scopes, err := resolver.LeadScopesForAccount(ctx, accountID, email); err == nil && len(scopes) > 0 {
			sorted := sortPortalScopes(scopes)
			if requestedTenant != "" && requestedTenant != tokenTenantID {
				var matched *repository.PortalLeadScope
				for i := range sorted {
					if sorted[i].TenantID == requestedTenant {
						matched = &sorted[i]
						break
					}
				}
				if matched == nil {
					response.Forbidden(c, "forbidden tenant scope")
					c.Abort()
					return
				}
				sorted = []repository.PortalLeadScope{*matched}
			}
			ctx = pkgcontext.WithTenantID(ctx, sorted[0].TenantID)
			ctx = withPortalScopes(ctx, sorted)
			c.Request = c.Request.WithContext(ctx)
		} else if err != nil {
			logger.Warn("portal scopes lookup failed", "error", err.Error())
			response.Error(c, http.StatusServiceUnavailable, "não foi possível validar o escopo do portal")
			c.Abort()
			return
		} else if requestedTenant != "" && requestedTenant != tokenTenantID {
			response.Forbidden(c, "forbidden tenant scope")
			c.Abort()
			return
		}

		err := runner.RunInServiceContext(c.Request.Context(), func(serviceCtx context.Context) error {
			c.Request = c.Request.WithContext(serviceCtx)
			c.Next()
			return nil
		})
		switch {
		case err == nil:
			return
		case errors.Is(err, database.ErrServiceRoleRequired):
			logger.Warn("client portal running without service pool", "path", c.Request.URL.Path)
			if !c.Writer.Written() {
				c.Next()
			}
		default:
			logger.Error("client portal service transaction failed", "error", err.Error(), "path", c.Request.URL.Path)
			if !c.Writer.Written() {
				response.InternalError(c, err)
			}
		}
	}
}
