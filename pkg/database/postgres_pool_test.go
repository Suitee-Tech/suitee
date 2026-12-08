package database

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/jmoiron/sqlx"
)

func TestNormalizePoolLimits(t *testing.T) {
	tests := []struct {
		name             string
		max, min         int32
		wantMax, wantMin int32
	}{
		{
			name:    "single connection clamps legacy minimum",
			max:     1,
			min:     2,
			wantMax: 1,
			wantMin: 1,
		},
		{
			name:    "valid range remains unchanged",
			max:     5,
			min:     2,
			wantMax: 5,
			wantMin: 2,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			gotMax, gotMin := normalizePoolLimits(tt.max, tt.min)
			if gotMax != tt.wantMax || gotMin != tt.wantMin {
				t.Fatalf(
					"normalizePoolLimits(%d, %d) = (%d, %d), want (%d, %d)",
					tt.max,
					tt.min,
					gotMax,
					gotMin,
					tt.wantMax,
					tt.wantMin,
				)
			}
		})
	}
}

func TestCanHoldSessionLockDuringWork(t *testing.T) {
	tests := []struct {
		name     string
		poolMax  int32
		sqlMax   int
		expected bool
	}{
		{name: "one pgx slot", poolMax: 1, sqlMax: 2, expected: false},
		{name: "one database sql slot", poolMax: 2, sqlMax: 1, expected: false},
		{name: "two slots in both layers", poolMax: 2, sqlMax: 2, expected: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg, err := pgxpool.ParseConfig("postgres://test:test@127.0.0.1:1/test")
			if err != nil {
				t.Fatalf("parse pool config: %v", err)
			}
			cfg.MaxConns = tt.poolMax
			cfg.MinConns = 0

			pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
			if err != nil {
				t.Fatalf("create lazy pool: %v", err)
			}
			t.Cleanup(pool.Close)

			stdDB := stdlib.OpenDBFromPool(pool)
			stdDB.SetMaxOpenConns(tt.sqlMax)
			t.Cleanup(func() { _ = stdDB.Close() })

			db := &PostgresDB{
				DB:   sqlx.NewDb(stdDB, "pgx"),
				pool: pool,
			}
			if got := db.CanHoldSessionLockDuringWork(); got != tt.expected {
				t.Fatalf("CanHoldSessionLockDuringWork() = %v, want %v", got, tt.expected)
			}
		})
	}
}

func TestJwtHookSettings_BoundsAnonymousStatementTimeout(t *testing.T) {
	now := time.Date(2026, 12, 8, 14, 0, 0, 0, time.UTC)

	claimsJSON, timeout := jwtHookSettings(context.Background(), now)
	if claimsJSON != "{}" {
		t.Fatalf("anonymous claims = %q, want {}", claimsJSON)
	}
	if timeout != defaultStatementTimeoutMS || timeout == "0" {
		t.Fatalf("anonymous statement_timeout = %q, want non-zero backstop %q", timeout, defaultStatementTimeoutMS)
	}

	ctx := appCtx.WithTenantID(appCtx.WithAccountID(context.Background(), "acc-1"), "tenant-1")
	dlCtx, cancel := context.WithDeadline(ctx, now.Add(6*time.Second))
	defer cancel()
	claimsJSON, timeout = jwtHookSettings(dlCtx, now)
	if timeout != "4500" {
		t.Fatalf("deadline statement_timeout = %q, want 4500", timeout)
	}
	var parsed map[string]any
	if err := json.Unmarshal([]byte(claimsJSON), &parsed); err != nil {
		t.Fatalf("unmarshal claimsJSON: %v", err)
	}
	if parsed["sub"] != "acc-1" {
		t.Fatalf("claims[sub] = %v, want acc-1", parsed["sub"])
	}
}
