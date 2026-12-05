package repositories_test

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"strings"
	"sync"
	"testing"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"github.com/oginoino/toca-core/internal/repositories"
	"github.com/oginoino/toca/pkg/database"
)

type recordedExec struct {
	query string
	args  []driver.NamedValue
}

type webhookStubState struct {
	mu           sync.Mutex
	rowsAffected int64
	execs        []recordedExec
}

var (
	webhookStubMu     sync.Mutex
	webhookStubStates = map[string]*webhookStubState{}
	webhookDriverOnce sync.Once
)

type webhookStubDriver struct{}

func (d *webhookStubDriver) Open(name string) (driver.Conn, error) {
	webhookStubMu.Lock()
	st := webhookStubStates[name]
	webhookStubMu.Unlock()
	if st == nil {
		return nil, errors.New("missing stub state")
	}
	return &webhookStubConn{state: st}, nil
}

type webhookStubConn struct {
	state *webhookStubState
}

func (c *webhookStubConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not implemented") }
func (c *webhookStubConn) Close() error                        { return nil }
func (c *webhookStubConn) Begin() (driver.Tx, error)           { return nil, errors.New("not implemented") }

func (c *webhookStubConn) ExecContext(_ context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	c.state.mu.Lock()
	defer c.state.mu.Unlock()
	c.state.execs = append(c.state.execs, recordedExec{query: query, args: append([]driver.NamedValue(nil), args...)})
	return driver.RowsAffected(c.state.rowsAffected), nil
}

func openStubWebhookRepo(t *testing.T, dsn string, rowsAffected int64) (settings.WebhookRepository, *webhookStubState) {
	t.Helper()
	webhookDriverOnce.Do(func() {
		sql.Register("webhook_stub", &webhookStubDriver{})
	})
	st := &webhookStubState{rowsAffected: rowsAffected}
	webhookStubMu.Lock()
	webhookStubStates[dsn] = st
	webhookStubMu.Unlock()
	t.Cleanup(func() {
		webhookStubMu.Lock()
		delete(webhookStubStates, dsn)
		webhookStubMu.Unlock()
	})
	rawDB, err := sql.Open("webhook_stub", dsn)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	t.Cleanup(func() { _ = rawDB.Close() })
	db := sqlx.NewDb(rawDB, "postgres")
	return repositories.NewWebhookPostgresRepository(&database.PostgresDB{DB: db}), st
}

func TestWebhookPostgresRepository_Update(t *testing.T) {
	t.Run("preserves existing secret in SQL when incoming secret is empty", func(t *testing.T) {
		repo, st := openStubWebhookRepo(t, "empty-secret", 1)
		err := repo.Update(context.Background(), &settings.WebhookEndpoint{
			ID:       "wh-1",
			TenantID: "tenant-1",
			URL:      "https://example.com/hook",
			Events:   []string{"lead.created"},
			Active:   true,
			Secret:   "",
		})
		if err != nil {
			t.Fatalf("Update failed: %v", err)
		}
		if len(st.execs) != 1 {
			t.Fatalf("expected 1 SQL exec, got %d", len(st.execs))
		}
		exec := st.execs[0]
		if !strings.Contains(exec.query, "WHEN NULLIF($4, '') IS NULL") || !strings.Contains(exec.query, "COALESCE(metadata->>'secret', '')") {
			t.Fatalf("SQL does not preserve stored secret: %s", exec.query)
		}
		if len(exec.args) < 4 || exec.args[3].Value != "" {
			t.Fatalf("expected $4 secret arg to be empty string, got %+v", exec.args)
		}
	})

	t.Run("passes new secret when incoming secret is provided", func(t *testing.T) {
		repo, st := openStubWebhookRepo(t, "rotated-secret", 1)
		err := repo.Update(context.Background(), &settings.WebhookEndpoint{
			ID:       "wh-1",
			TenantID: "tenant-1",
			URL:      "https://example.com/hook",
			Active:   true,
			Secret:   "whsec_rotated",
		})
		if err != nil {
			t.Fatalf("Update failed: %v", err)
		}
		if len(st.execs) != 1 || st.execs[0].args[3].Value != "whsec_rotated" {
			t.Fatalf("expected $4 secret arg to be whsec_rotated, got %+v", st.execs)
		}
	})

	t.Run("returns sql.ErrNoRows when zero rows match", func(t *testing.T) {
		repo, _ := openStubWebhookRepo(t, "zero-rows", 0)
		err := repo.Update(context.Background(), &settings.WebhookEndpoint{
			ID:       "wh-missing",
			TenantID: "tenant-1",
			URL:      "https://example.com/hook",
			Active:   true,
		})
		if !errors.Is(err, sql.ErrNoRows) {
			t.Fatalf("expected sql.ErrNoRows, got %v", err)
		}
	})
}
