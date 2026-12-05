package database

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestIsNoRows(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want bool
	}{
		{"nil", nil, false},
		{"sql.ErrNoRows", sql.ErrNoRows, true},
		{"pgx.ErrNoRows", pgx.ErrNoRows, true},
		{"wrapped sql.ErrNoRows", fmt.Errorf("row: %w", sql.ErrNoRows), true},
		{"wrapped pgx.ErrNoRows", fmt.Errorf("row: %w", pgx.ErrNoRows), true},
		{"generic error", errors.New("boom"), false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := IsNoRows(tc.err); got != tc.want {
				t.Fatalf("IsNoRows(%v) = %v, want %v", tc.err, got, tc.want)
			}
		})
	}
}

func TestIsTimeout(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want bool
	}{
		{"nil", nil, false},
		{"deadline exceeded", context.DeadlineExceeded, true},
		{"canceled", context.Canceled, true},
		{"wrapped deadline", fmt.Errorf("query failed: %w", context.DeadlineExceeded), true},
		{"pg query canceled (57014)", &pgconn.PgError{Code: "57014"}, true},
		{"wrapped pg 57014", fmt.Errorf("scan rows: %w", &pgconn.PgError{Code: "57014"}), true},
		{"pg unique violation (23505)", &pgconn.PgError{Code: "23505"}, false},
		{"generic error", errors.New("boom"), false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := IsTimeout(tc.err); got != tc.want {
				t.Fatalf("IsTimeout(%v) = %v, want %v", tc.err, got, tc.want)
			}
		})
	}
}
