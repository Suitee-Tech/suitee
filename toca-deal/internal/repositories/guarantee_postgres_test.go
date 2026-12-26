package repositories

import (
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
	"github.com/stretchr/testify/require"
)

type fakeGuaranteeRow struct {
	vals []any
	err  error
}

func (f fakeGuaranteeRow) Scan(dest ...any) error {
	if f.err != nil {
		return f.err
	}
	for i := range dest {
		switch d := dest[i].(type) {
		case *string:
			*d = f.vals[i].(string)
		case *bool:
			*d = f.vals[i].(bool)
		case *int:
			*d = f.vals[i].(int)
		case *int64:
			*d = f.vals[i].(int64)
		case *float64:
			*d = f.vals[i].(float64)
		case *[]byte:
			*d = f.vals[i].([]byte)
		default:
			// leave sql.NullTime zeroed unless provided
		}
	}
	return nil
}

func TestGuaranteePostgresHelpers(t *testing.T) {
	t.Parallel()
	require.Nil(t, nullableString("   "))
	require.Equal(t, "AP-123", nullableString(" AP-123 "))
	require.Nil(t, nullableUUID("not-a-uuid"))
	require.Equal(t, "11111111-1111-1111-1111-111111111111", nullableUUID(" 11111111-1111-1111-1111-111111111111 "))
	require.Nil(t, nullableDate(""))
	require.Equal(t, "2027-01-01", nullableDate(" 2027-01-01 "))
	require.Equal(t, "{}", marshalJSONOrDefault(nil, "{}"))
	require.Equal(t, `{"k":"v"}`, marshalJSONOrDefault(map[string]string{"k": "v"}, "{}"))

	// Unique constraint mapping on active deal/contract maps to ErrConflict.
	require.ErrorIs(t, mapGuaranteeWriteError(&pgconn.PgError{Code: "23505", ConstraintName: "uq_deal_guarantees_active_deal"}), guarantee.ErrConflict)
	require.ErrorIs(t, mapGuaranteeWriteError(&pgconn.PgError{Code: "23505", ConstraintName: "uq_deal_guarantees_active_contract"}), guarantee.ErrConflict)
	other := &pgconn.PgError{Code: "23505", ConstraintName: "other_constraint"}
	require.False(t, errors.Is(mapGuaranteeWriteError(other), guarantee.ErrConflict))
	require.Nil(t, mapGuaranteeWriteError(nil))
}

func TestScanGuarantee_DecodesEnumsAndJSON(t *testing.T) {
	t.Parallel()
	row := fakeGuaranteeRow{vals: []any{
		"g-1", "t-1", "d-1", "c-1", true,
		"SEGURO_FIANCA", "SEGURO_FIANCA", "", "GARANTIA_ATIVA", "GUARANTEED_PAYOUT",
		"porto", "ref-1", "manual", "",
		"AP-99", int64(307200), 12,
		int64(25600), true, "BOLETO",
		"2026-01-01", "2026-12-31",
		int64(320000), int64(50000),
		int64(10000), int64(4000),
		int64(380000), int64(409600),
		int64(25600), int64(1200000),
		3.0, "UPFRONT", int64(15000),
		"", "ok",
		[]byte(`["aluguel"]`), []byte(`{"provider_name":"Porto"}`), []byte(`{"last_expiry_alert_days":30}`),
		nil, "", nil,
		2, "u-1", time.Time{}, time.Time{},
	}}
	g, err := scanGuarantee(row)
	require.NoError(t, err)
	require.Equal(t, guarantee.TypeSeguroFianca, g.Type)
	require.Equal(t, guarantee.StatusGarantiaAtiva, g.WorkflowStatus)
	require.Equal(t, guarantee.BillingBoleto, g.BillingChannel)
	require.Equal(t, guarantee.CommissionUpfront, g.CommissionKind)
	require.Equal(t, "Porto", g.Details["provider_name"])
	require.Equal(t, float64(30), g.ProviderState["last_expiry_alert_days"])
	require.Equal(t, 2, g.Version)
}
