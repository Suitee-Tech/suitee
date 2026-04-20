package address

import "github.com/oginoino/toca/pkg/validation"

var validate = validation.New()

type Address struct {
	Street           string `json:"street" validate:"required"`            // nome da rua
	Number           string `json:"number" validate:"required"`            // número
	Complement       string `json:"complement"`                            // complemento (apto, bloco, sala)
	Neighborhood     string `json:"neighborhood" validate:"required"`      // bairro
	District         string `json:"district"`                              // distrito ou região administrativa
	City             string `json:"city" validate:"required"`              // cidade
	State            string `json:"state" validate:"required"`             // estado
	StateCode        string `json:"stateCode" validate:"required,len=2"`   // sigla do estado (SP, RJ)
	PostalCode       string `json:"postalCode" validate:"required"`        // CEP
	Country          string `json:"country" validate:"required"`           // país
	CountryCode      string `json:"countryCode" validate:"required,len=2"` // código ISO do país
	IsVerified       bool   `json:"is_verified"`                           // se o endereço foi verificado
	Longitude        string `json:"longitude"`                             // longitude
	Latitude         string `json:"latitude"`                              // latitude
	FormattedAddress string `json:"formatted_address"`                     // endereço formatado
	ReferencePoint   string `json:"reference_point"`                       // ponto de referência

	// TODO: Implement address verification

	// TODO: Implement address unification
}

// Validate validates the address struct
func (a *Address) Validate() error {
	return validate.Struct(a)
}
