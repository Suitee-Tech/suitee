package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/jmoiron/sqlx"

	"github.com/oginoino/toca/pkg/config"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
)

// PostgresDB wrapper over sqlx DB and pgx pool
type PostgresDB struct {
	*sqlx.DB
	pool        *pgxpool.Pool
	ServicePool *pgxpool.Pool
}

// ConnectPostgres establishes a connection to the PostgreSQL database using pgxpool and sqlx
func ConnectPostgres(ctx context.Context, cfg config.DatabaseConfig) (*PostgresDB, error) {
	if cfg.URI == "" {
		return nil, fmt.Errorf("database URI is required for Postgres connection")
	}

	// For pgxpool (recommended for most direct pgx usage and high-performance querying)
	poolConfig, err := pgxpool.ParseConfig(cfg.URI)
	if err != nil {
		return nil, fmt.Errorf("failed to parse postgres uri: %w", err)
	}

	poolConfig.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeExec
	poolConfig.ConnConfig.StatementCacheCapacity = 0
	poolConfig.ConnConfig.DescriptionCacheCapacity = 0

	// Apply connection pool settings
	if cfg.MaxPoolSize > 0 {
		poolConfig.MaxConns = int32(cfg.MaxPoolSize)
	} else {
		poolConfig.MaxConns = 25
	}

	if cfg.MinPoolSize > 0 {
		poolConfig.MinConns = int32(cfg.MinPoolSize)
	} else {
		poolConfig.MinConns = 2
	}
	// pgxpool requires MinConns <= MaxConns. Local/Supabase-pooler
	// environments commonly cap each service at one connection; keeping the
	// old default MinConns=2 in that case produced an internally contradictory
	// pool configuration and misleading startup diagnostics.
	poolConfig.MaxConns, poolConfig.MinConns = normalizePoolLimits(
		poolConfig.MaxConns,
		poolConfig.MinConns,
	)

	poolConfig.MaxConnLifetime = time.Hour
	poolConfig.MaxConnIdleTime = 30 * time.Minute

	// Set request.jwt.claims per checkout so Supabase RLS policies that read
	// auth.jwt() see the correct tenant. This runs for every connection pulled
	// from the pool, including connections later used by sqlx (see
	// stdlib.OpenDBFromPool below), so repository queries are also gated.
	//
	// staticcheck flags BeforeAcquire as deprecated (suggests PrepareConn), but
	// PrepareConn only runs ONCE when a connection is prepared, while
	// BeforeAcquire runs on every Acquire — required here because each acquire
	// is for a different tenant context. Keep BeforeAcquire until pgx exposes
	// a per-acquire equivalent.
	//nolint:staticcheck // SA1019: BeforeAcquire is the right semantic here
	poolConfig.BeforeAcquire = applyJWTClaimsHook

	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to postgres via pgxpool: %w", err)
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("failed to ping postgres via pgxpool: %w", err)
	}

	// ServicePool: intended for internal cross-tenant operations (outbox
	// dispatcher, DLQ replay, invitation lookups) that must bypass RLS. Point
	// DATABASE_URI_SERVICE at a Supabase direct connection using the
	// service_role user (or any role with BYPASSRLS) to enable real bypass. If
	// it equals DATABASE_URI, this pool is effectively a reference to the
	// tenant-scoped pool — safe but not actually bypassing RLS.
	// Cross-tenant callers use QueryServiceRows/QueryServiceRow/ExecService;
	// production config rejects an absent or identical service URI so these
	// operations cannot silently fall back to the tenant-scoped credential.
	var servicePool *pgxpool.Pool
	if cfg.ServiceURI != "" && cfg.ServiceURI != cfg.URI {
		servicePoolConfig, err := pgxpool.ParseConfig(cfg.ServiceURI)
		if err != nil {
			pool.Close()
			return nil, fmt.Errorf("failed to parse postgres service uri: %w", err)
		}

		servicePoolConfig.ConnConfig.DefaultQueryExecMode = poolConfig.ConnConfig.DefaultQueryExecMode
		servicePoolConfig.ConnConfig.StatementCacheCapacity = poolConfig.ConnConfig.StatementCacheCapacity
		servicePoolConfig.ConnConfig.DescriptionCacheCapacity = poolConfig.ConnConfig.DescriptionCacheCapacity

		servicePoolConfig.MaxConns = poolConfig.MaxConns
		servicePoolConfig.MinConns = poolConfig.MinConns
		servicePoolConfig.MaxConnLifetime = poolConfig.MaxConnLifetime
		servicePoolConfig.MaxConnIdleTime = poolConfig.MaxConnIdleTime

		servicePool, err = pgxpool.NewWithConfig(ctx, servicePoolConfig)
		if err != nil {
			pool.Close()
			return nil, fmt.Errorf("failed to connect to postgres service via pgxpool: %w", err)
		}
		if err := servicePool.Ping(ctx); err != nil {
			servicePool.Close()
			pool.Close()
			return nil, fmt.Errorf("failed to ping postgres service via pgxpool: %w", err)
		}
	} else {
		servicePool = pool
	}

	// Wrap the existing pgxpool as a database/sql DB so sqlx-driven queries
	// acquire connections from the same pool that runs BeforeAcquire. Before,
	// sqlx was built from a separate driver connection string and kept an
	// independent pool with no claims hook — repository queries ran without
	// request.jwt.claims and RLS silently filtered every row.
	stdDB := stdlib.OpenDBFromPool(pool)
	stdDB.SetMaxOpenConns(int(poolConfig.MaxConns))
	stdDB.SetMaxIdleConns(0)
	stdDB.SetConnMaxLifetime(poolConfig.MaxConnLifetime)
	stdDB.SetConnMaxIdleTime(poolConfig.MaxConnIdleTime)
	sqlxDB := sqlx.NewDb(stdDB, "pgx")

	logger.Info("Successfully connected to Postgres Database", map[string]interface{}{
		"max_conns": poolConfig.MaxConns,
		"min_conns": poolConfig.MinConns,
	})

	return &PostgresDB{
		DB:          sqlxDB,
		pool:        pool,
		ServicePool: servicePool,
	}, nil
}

func normalizePoolLimits(maxConns, minConns int32) (int32, int32) {
	if minConns > maxConns {
		minConns = maxConns
	}
	return maxConns, minConns
}

// applyJWTClaimsHook is used as pgxpool's BeforeAcquire callback. It seeds
// request.jwt.claims on every connection checkout so Supabase RLS policies
// that read auth.jwt() receive the current tenant. Clears the setting when
// the context carries no tenant so a leftover value from a previous checkout
// cannot leak across requests.
func applyJWTClaimsHook(ctx context.Context, conn *pgx.Conn) bool {
	tenantID, _ := appCtx.GetTenantID(ctx)
	accountID, _ := appCtx.GetAccountID(ctx)
	statementTimeout := "0"
	if strings.TrimSpace(tenantID) != "" {
		// Backstop cap for tenant-scoped requests that carry no explicit
		// deadline. Overridden below when the request context has one.
		statementTimeout = "15000"
	}
	// Track the request deadline (set by the RequestTimeout middleware) so the
	// DB aborts the query just BEFORE the middleware fires. Without this a fixed
	// statement_timeout races the middleware: when the DB wins, the handler sees
	// a query error and returns 500; when the middleware wins, the client gets
	// 504 — same slowness, two codes. Cancelling ~1.5s early makes the DB win
	// deterministically (callers map 57014 -> 504 via database.IsTimeout), and
	// it also stops the old fixed 15s from wrongly cutting the 60s batch routes.
	if dl, ok := ctx.Deadline(); ok {
		budget := time.Until(dl) - 1500*time.Millisecond
		if budget < time.Second {
			budget = time.Second
		}
		statementTimeout = strconv.FormatInt(budget.Milliseconds(), 10)
	}
	claims := map[string]interface{}{}
	if strings.TrimSpace(accountID) != "" {
		claims["sub"] = accountID
	}
	if strings.TrimSpace(tenantID) != "" {
		claims["app_metadata"] = map[string]interface{}{
			"tenant_id": tenantID,
		}
	}
	if len(claims) > 0 {
		claimsJSON, err := json.Marshal(claims)
		if err == nil {
			_, err = conn.Exec(ctx, "SELECT set_config('request.jwt.claims', $1, false)", string(claimsJSON))
			if err != nil {
				logger.Error("Failed to set request.jwt.claims", map[string]interface{}{"error": err.Error()})
				return false
			}
		}
	} else {
		_, _ = conn.Exec(ctx, "SELECT set_config('request.jwt.claims', '{}', false)")
	}
	_, err := conn.Exec(ctx, "SELECT set_config('statement_timeout', $1, false)", statementTimeout)
	if err != nil {
		logger.Error("Failed to set statement_timeout", map[string]interface{}{"error": err.Error()})
		return false
	}
	return true
}

// Close closes both sqlx and pgxpool connections
func (p *PostgresDB) Close() error {
	var err error
	if p.DB != nil {
		err = p.DB.Close()
	}
	if p.pool != nil {
		p.pool.Close()
	}
	if p.ServicePool != nil && p.ServicePool != p.pool {
		p.ServicePool.Close()
	}
	return err
}

// GetPool returns the underlying pgxpool.Pool
func (p *PostgresDB) GetPool() *pgxpool.Pool {
	return p.pool
}

// CanHoldSessionLockDuringWork reports whether one connection can remain
// reserved by a session-scoped advisory lock while the protected job uses a
// second connection for its repository queries.
//
// A pool with a single slot cannot do both: acquiring the lock and then
// querying through the same pool self-deadlocks. Callers must fall back to
// single-instance execution (without the distributed lock) or provision at
// least two connections.
func (p *PostgresDB) CanHoldSessionLockDuringWork() bool {
	if p == nil || p.pool == nil || p.DB == nil {
		return false
	}
	// Check both layers: pgxpool and database/sql have independent capacity
	// accounting even though sqlx wraps the pgx pool.
	return p.pool.Config().MaxConns >= 2 && p.DB.Stats().MaxOpenConnections >= 2
}

// QueryServiceRows runs a query on the service-role pool, bypassing RLS. Use
// for cross-tenant workers (SLA redirects, outbox drain, DLQ replay) where
// the current request context has no tenant but we still need to see every
// row. Caller owns closing pgx.Rows.
func (p *PostgresDB) QueryServiceRows(ctx context.Context, query string, args ...interface{}) (pgx.Rows, error) {
	pool := p.ServicePool
	if pool == nil {
		pool = p.pool
	}
	return pool.Query(ctx, query, args...)
}

// QueryServiceRow runs a single-row query on the service-role pool.
func (p *PostgresDB) QueryServiceRow(ctx context.Context, query string, args ...interface{}) pgx.Row {
	pool := p.ServicePool
	if pool == nil {
		pool = p.pool
	}
	return pool.QueryRow(ctx, query, args...)
}

// ExecService runs a statement on the service-role pool.
func (p *PostgresDB) ExecService(ctx context.Context, query string, args ...interface{}) error {
	pool := p.ServicePool
	if pool == nil {
		pool = p.pool
	}
	_, err := pool.Exec(ctx, query, args...)
	return err
}

// RunInTx executes a function within a SQL transaction using sqlx
func (p *PostgresDB) RunInTx(ctx context.Context, fn func(tx *sqlx.Tx) error) error {
	tx, err := p.DB.BeginTxx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin transaction: %w", err)
	}

	defer func() {
		if p := recover(); p != nil {
			_ = tx.Rollback()
			panic(p) // Re-throw panic after rollback
		}
	}()

	if err := fn(tx); err != nil {
		if rErr := tx.Rollback(); rErr != nil {
			return fmt.Errorf("transaction fn error: %v, rollback error: %v", err, rErr)
		}
		return err
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit transaction: %w", err)
	}

	return nil
}

// ── Transaction-aware helpers ──────────────────────────────────────
// Repositories that call r.db.Exec / r.db.QueryRow / r.db.Query
// (instead of ExecContext/QueryRowContext/QueryContext) automatically
// participate in a transaction when one is stored in the context via
// WithTx. Otherwise they fall back to the default *sqlx.DB connection.

type ctxTxKey struct{}

// WithTx stores a *sqlx.Tx in the context so that downstream
// repository calls participate in the same transaction.
func WithTx(ctx context.Context, tx *sqlx.Tx) context.Context {
	return context.WithValue(ctx, ctxTxKey{}, tx)
}

// TxFromCtx extracts a *sqlx.Tx from the context, or nil.
func TxFromCtx(ctx context.Context) *sqlx.Tx {
	tx, _ := ctx.Value(ctxTxKey{}).(*sqlx.Tx)
	return tx
}

// Exec runs a statement using the transaction in ctx (if any), falling
// back to r.db.ExecContext.
func (p *PostgresDB) Exec(ctx context.Context, query string, args ...any) (sql.Result, error) {
	if tx := TxFromCtx(ctx); tx != nil {
		return tx.ExecContext(ctx, query, args...)
	}
	return p.DB.ExecContext(ctx, query, args...)
}

// QueryRow returns a single row using the transaction in ctx (if any).
func (p *PostgresDB) QueryRow(ctx context.Context, query string, args ...any) *sql.Row {
	if tx := TxFromCtx(ctx); tx != nil {
		return tx.QueryRowContext(ctx, query, args...)
	}
	return p.DB.QueryRowContext(ctx, query, args...)
}

// Query runs a multi-row query using the transaction in ctx (if any).
func (p *PostgresDB) Query(ctx context.Context, query string, args ...any) (*sql.Rows, error) {
	if tx := TxFromCtx(ctx); tx != nil {
		return tx.QueryContext(ctx, query, args...)
	}
	return p.DB.QueryContext(ctx, query, args...)
}
