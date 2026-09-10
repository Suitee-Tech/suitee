package handlers

import (
	"context"
	"strings"

	appcontext "github.com/oginoino/toca/pkg/context"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// rolesWithFinanceAuthority são os papéis funcionais que respondem pela operação
// financeira da imobiliária.
//
// "gestor" entra junto de "admin" porque ambos já recebem as duas permissões
// envolvidas (finance:approve_transfer e finance:write) na matriz do sistema;
// considerar apenas "admin" faria a regra divergir da autorização que o resto da
// aplicação usa para as mesmas ações.
var rolesWithFinanceAuthority = map[string]bool{
	"admin":  true,
	"gestor": true,
}

// actorHasFinanceAuthority informa se o ator pode aprovar e pagar sozinho.
//
// Lê o papel funcional do vínculo do usuário com a empresa, que o middleware de
// autenticação propaga do JWT. Sem papel identificado devolve FALSO: a
// segregação continua valendo, porque liberar por ausência de dado seria o pior
// dos defaults — e é a situação desta base enquanto os grupos não têm membros.
func actorHasFinanceAuthority(ctx context.Context) bool {
	role, err := appcontext.GetFunctionalRole(ctx)
	if err != nil {
		return false
	}
	return rolesWithFinanceAuthority[strings.ToLower(strings.TrimSpace(role))]
}

// withFinanceAuthorityWaiver aplica a dispensa da segregação de funções quando o
// ator responde pela operação financeira.
//
// Chamado apenas na borda HTTP, depois da autenticação: a dispensa nunca é
// derivada do corpo da requisição, então um cliente não pode concedê-la a si
// mesmo.
func withFinanceAuthorityWaiver(ctx context.Context) context.Context {
	if !actorHasFinanceAuthority(ctx) {
		return ctx
	}
	return service.WithSeparationOfDutiesWaiver(ctx)
}
