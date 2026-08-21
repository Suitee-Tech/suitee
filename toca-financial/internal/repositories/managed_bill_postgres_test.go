package repositories

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"strings"
	"testing"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
)

func TestManagedBillPostgresMissingLookupContracts(t *testing.T) {
	sqlDB := sql.OpenDB(managedBillNoRowsConnector{})
	t.Cleanup(func() { _ = sqlDB.Close() })
	repo := NewManagedBillPostgresRepository(&database.PostgresDB{
		DB: sqlx.NewDb(sqlDB, "managed-bill-no-rows"),
	})

	bySource, err := repo.GetBySourceKey(context.Background(), "tenant-id", "source-key")
	if err != nil || bySource != nil {
		t.Fatalf("missing source-key lookup = (%+v, %v), want (nil, nil)", bySource, err)
	}

	byID, err := repo.GetByID(context.Background(), "tenant-id", "bill-id")
	if byID != nil || !errors.Is(err, managed_bill.ErrNotFound) {
		t.Fatalf("missing id lookup = (%+v, %v), want (nil, ErrNotFound)", byID, err)
	}
}

func TestManagedBillListPredicateScopesAndEscapesSearch(t *testing.T) {
	where, args := managedBillListPredicate("tenant-id", managed_bill.Filter{
		ContractID: "contract-id",
		Search:     `Condominio_10%\\A`,
	})

	for _, fragment := range []string{
		"tenant_id = $1",
		"contract_id = $2",
		"component ILIKE $3 ESCAPE '\\'",
		"creditor ILIKE $3 ESCAPE '\\'",
		"description ILIKE $3 ESCAPE '\\'",
	} {
		if !strings.Contains(where, fragment) {
			t.Fatalf("predicate %q missing %q", where, fragment)
		}
	}
	if len(args) != 3 || args[0] != "tenant-id" || args[1] != "contract-id" || args[2] != `%Condominio\_10\%\\\\A%` {
		t.Fatalf("unexpected managed bill search args: %#v", args)
	}
}

// managedBillNoRowsConnector is a deliberately tiny database/sql test double.
// It exercises the real repository QueryRow/Scan path without adding sqlmock to
// the module or requiring TOCA_TEST_DATABASE_URI.
type managedBillNoRowsConnector struct{}

func (managedBillNoRowsConnector) Connect(context.Context) (driver.Conn, error) {
	return managedBillNoRowsConn{}, nil
}

func (managedBillNoRowsConnector) Driver() driver.Driver { return managedBillNoRowsDriver{} }

type managedBillNoRowsDriver struct{}

func (managedBillNoRowsDriver) Open(string) (driver.Conn, error) {
	return managedBillNoRowsConn{}, nil
}

type managedBillNoRowsConn struct{}

func (managedBillNoRowsConn) Prepare(string) (driver.Stmt, error) {
	return nil, errors.New("managed bill no-rows driver does not prepare statements")
}

func (managedBillNoRowsConn) Close() error { return nil }

func (managedBillNoRowsConn) Begin() (driver.Tx, error) {
	return nil, errors.New("managed bill no-rows driver does not begin transactions")
}

func (managedBillNoRowsConn) QueryContext(context.Context, string, []driver.NamedValue) (driver.Rows, error) {
	return managedBillNoRows{}, nil
}

type managedBillNoRows struct{}

func (managedBillNoRows) Columns() []string { return nil }
func (managedBillNoRows) Close() error      { return nil }
func (managedBillNoRows) Next([]driver.Value) error {
	return io.EOF
}
