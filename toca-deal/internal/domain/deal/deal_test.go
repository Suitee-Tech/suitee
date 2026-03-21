package deal_test

import (
	"testing"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

func TestDeal_AddSigner(t *testing.T) {
	tests := []struct {
		name    string
		dType   deal.Type
		role    deal.SignatoryRole
		wantErr bool
	}{
		{
			name:    "Sale - Valid Comprador",
			dType:   deal.TypeSale,
			role:    deal.SignatoryRoleComprador,
			wantErr: false,
		},
		{
			name:    "Sale - Valid Vendedor",
			dType:   deal.TypeSale,
			role:    deal.SignatoryRoleVendedor,
			wantErr: false,
		},
		{
			name:    "Sale - Invalid Inquilino",
			dType:   deal.TypeSale,
			role:    deal.SignatoryRoleInquilino,
			wantErr: true,
		},
		{
			name:    "Rent - Valid Inquilino",
			dType:   deal.TypeRent,
			role:    deal.SignatoryRoleInquilino,
			wantErr: false,
		},
		{
			name:    "Rent - Valid Proprietario",
			dType:   deal.TypeRent,
			role:    deal.SignatoryRoleProprietario,
			wantErr: false,
		},
		{
			name:    "Rent - Invalid Comprador",
			dType:   deal.TypeRent,
			role:    deal.SignatoryRoleComprador,
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			d, _ := deal.New(tt.dType, "prop-1", "owner-1", "cust-1", "broker-1", 1000, "tenant-1")
			err := d.AddSigner("John Doe", "john@example.com", tt.role)
			if (err != nil) != tt.wantErr {
				t.Errorf("AddSigner() error = %v, wantErr %v", err, tt.wantErr)
			}
		})
	}
}
