package database

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib" // Load pgx driver for sql/database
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

	poolConfig.MaxConnLifetime = time.Hour
	poolConfig.MaxConnIdleTime = 30 * time.Minute

	poolConfig.BeforeAcquire = func(ctx context.Context, conn *pgx.Conn) bool {
		tenantID, _ := appCtx.GetTenantID(ctx)
		if tenantID != "" {
			claims := map[string]interface{}{
				"app_metadata": map[string]interface{}{
					"tenant_id": tenantID,
				},
			}
			claimsJSON, err := json.Marshal(claims)
			if err == nil {
				// Use set_config(..., false) for session-level so it works outside transactions
				_, err = conn.Exec(ctx, "SELECT set_config('request.jwt.claims', $1, false)", string(claimsJSON))
				if err != nil {
					logger.Error("Failed to set request.jwt.claims", map[string]interface{}{"error": err.Error()})
					return false
				}
			}
		} else {
			// Clear it just in case this connection is being reused
			_, _ = conn.Exec(ctx, "SELECT set_config('request.jwt.claims', '', false)")
		}
		return true
	}

	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to postgres via pgxpool: %w", err)
	}

	// Test pool connection
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("failed to ping postgres via pgxpool: %w", err)
	}

	// Create ServicePool (bypass RLS)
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

	// For sqlx (standard database/sql wrapper, good for compatibility and named queries)
	sqlxDB, err := sqlx.ConnectContext(ctx, "pgx", poolConfig.ConnConfig.ConnString())
	if err != nil {
		pool.Close()
		return nil, fmt.Errorf("failed to connect to postgres via sqlx: %w", err)
	}

	sqlxDB.SetMaxOpenConns(int(poolConfig.MaxConns))
	sqlxDB.SetMaxIdleConns(int(poolConfig.MinConns))
	sqlxDB.SetConnMaxLifetime(poolConfig.MaxConnLifetime)
	sqlxDB.SetConnMaxIdleTime(poolConfig.MaxConnIdleTime)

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
