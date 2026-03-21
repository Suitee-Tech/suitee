package contract_test

import (
	"testing"

	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
)

func TestValidateSignatories(t *testing.T) {
	tests := []struct {
		name        string
		cType       contract.ContractType
		signatories []contract.Signatory
		wantErr     bool
	}{
		{
			name:  "Valid Venda",
			cType: contract.TypeVenda,
			signatories: []contract.Signatory{
				{Role: contract.RoleComprador},
				{Role: contract.RoleVendedor},
				{Role: contract.RoleTestemunha},
			},
			wantErr: false,
		},
		{
			name:  "Invalid Venda - Inquilino not allowed",
			cType: contract.TypeVenda,
			signatories: []contract.Signatory{
				{Role: contract.RoleComprador},
				{Role: contract.RoleInquilino},
			},
			wantErr: true,
		},
		{
			name:  "Valid Locacao",
			cType: contract.TypeLocacao,
			signatories: []contract.Signatory{
				{Role: contract.RoleInquilino},
				{Role: contract.RoleProprietario},
				{Role: contract.RoleFiador},
			},
			wantErr: false,
		},
		{
			name:  "Invalid Locacao - Comprador not allowed",
			cType: contract.TypeLocacao,
			signatories: []contract.Signatory{
				{Role: contract.RoleInquilino},
				{Role: contract.RoleComprador},
			},
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := contract.ValidateSignatories(tt.cType, tt.signatories)
			if (err != nil) != tt.wantErr {
				t.Errorf("ValidateSignatories() error = %v, wantErr %v", err, tt.wantErr)
			}
		})
	}
}
