package supplier

import "errors"

var (
	ErrNameRequired        = errors.New("nome do profissional é obrigatório")
	ErrServiceTypeRequired = errors.New("tipo de serviço é obrigatório")
	ErrContactRequired     = errors.New("informe telefone ou e-mail de contato")
	ErrInvalidKind         = errors.New("tipo de profissional deve ser externo ou interno")
	ErrNotFound            = errors.New("profissional não encontrado")
)
