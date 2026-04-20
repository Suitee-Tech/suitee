package database

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jmoiron/sqlx"
	_ "github.com/jackc/pgx/v5/stdlib" // Load pgx driver for sql/database

	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
)

// PostgresDB wrapper over sqlx DB and pgx pool
type PostgresDB struct {
	*sqlx.DB
	pool *pgxpool.Pool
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

	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to postgres via pgxpool: %w", err)
	}

	// Test pool connection
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("failed to ping postgres via pgxpool: %w", err)
	}

	// For sqlx (standard database/sql wrapper, good for compatibility and named queries)
	sqlxDB, err := sqlx.ConnectContext(ctx, "pgx", cfg.URI)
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
		DB:   sqlxDB,
		pool: pool,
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
