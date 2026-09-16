package services

import "context"

// separationOfDutiesKey marca, no contexto da requisição, que o ator está
// dispensado da segregação de funções entre quem aprova e quem paga.
//
// É um valor de contexto, e não um parâmetro novo em Pay/ReversePayment, porque
// a dispensa é do ATOR (quem está agindo) e não da operação: acrescentar um
// booleano à assinatura sugeriria que o cliente escolhe a política, quando quem
// decide é a autoridade do usuário autenticado.
type separationOfDutiesKey struct{}

// WithSeparationOfDutiesWaiver marca a requisição como dispensada da segregação.
//
// Só a borda HTTP deve chamá-la, e apenas depois de resolver que o ator responde
// pela operação financeira da imobiliária — ver actorHasFinanceAuthority nos
// handlers. O serviço confia na marca porque quem a escreve já autenticou o
// usuário; ela nunca vem do corpo da requisição.
func WithSeparationOfDutiesWaiver(ctx context.Context) context.Context {
	return context.WithValue(ctx, separationOfDutiesKey{}, true)
}

// SeparationOfDutiesWaived diz se a requisição traz a dispensa.
func SeparationOfDutiesWaived(ctx context.Context) bool {
	waived, _ := ctx.Value(separationOfDutiesKey{}).(bool)
	return waived
}
