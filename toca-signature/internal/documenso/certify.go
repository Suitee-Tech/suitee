// Package documenso — AuditReader fetches certification data from the
// Documenso Postgres database (DocumentAuditLog, Envelope, Recipient tables).
package documenso

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/oginoino/toca/toca-signature/internal/pdf"
)

// AuditReader reads the DocumentAuditLog and related tables from the Documenso
// Postgres database to build a CertInfo for the certification page.
type AuditReader struct {
	dsn      string
	mu       sync.Mutex
	pool     *pgxpool.Pool
	ownsPool bool
}

// NewAuditReader creates an AuditReader backed by a lazily initialized pgxpool.Pool.
func NewAuditReader(dsn string) *AuditReader {
	return &AuditReader{dsn: dsn}
}

// NewAuditReaderWithPool creates an AuditReader reusing an existing bounded pgxpool.Pool.
func NewAuditReaderWithPool(pool *pgxpool.Pool) *AuditReader {
	return &AuditReader{pool: pool}
}

// Close releases the underlying pool only when owned by this AuditReader.
func (r *AuditReader) Close() {
	if r == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.ownsPool && r.pool != nil {
		r.pool.Close()
		r.pool = nil
	}
}

// auditLogRow maps one row from the DocumentAuditLog table.
type auditLogRow struct {
	ID         string
	CreatedAt  time.Time
	Type       string
	DataRaw    []byte
	Name       string
	Email      string
	IPAddress  string
	EnvelopeID string
}

// GetCertInfo returns all certification data for the given envelopeID.
func (r *AuditReader) GetCertInfo(ctx context.Context, envelopeID, contractID, verifyBaseURL string) (*pdf.CertInfo, error) {
	pool, err := getOrInitPool(ctx, r.dsn, &r.mu, &r.pool, &r.ownsPool)
	if err != nil {
		return nil, fmt.Errorf("documenso audit reader: connect: %w", err)
	}
	if pool == nil {
		return nil, fmt.Errorf("documenso audit reader: DSN not configured")
	}

	// --- Envelope metadata ---
	var title string
	var completedAt sql.NullTime
	err = pool.QueryRow(ctx, `
		SELECT title, "completedAt"
		FROM   "Envelope"
		WHERE  id = $1
		LIMIT  1
	`, envelopeID).Scan(&title, &completedAt)
	if err != nil && err != pgx.ErrNoRows {
		return nil, fmt.Errorf("documenso audit reader: query Envelope: %w", err)
	}

	// --- Recipients (signers) ---
	rows, err := pool.Query(ctx, `
		SELECT name, email, role, "signingStatus", "signedAt"
		FROM   "Recipient"
		WHERE  "envelopeId" = $1
		ORDER  BY id ASC
	`, envelopeID)
	if err != nil {
		return nil, fmt.Errorf("documenso audit reader: query Recipient: %w", err)
	}
	var signers []pdf.SignerInfo
	for rows.Next() {
		var s pdf.SignerInfo
		var role, signingStatus string
		var signedAt sql.NullTime
		if err := rows.Scan(&s.Name, &s.Email, &role, &signingStatus, &signedAt); err != nil {
			rows.Close()
			return nil, fmt.Errorf("documenso audit reader: scan Recipient: %w", err)
		}
		s.Role = role
		s.Status = strings.ToUpper(strings.TrimSpace(signingStatus))
		if signedAt.Valid && s.Status == "SIGNED" {
			s.SignedAt = signedAt.Time
		}
		signers = append(signers, s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("documenso audit reader: rows Recipient: %w", err)
	}

	// --- Audit log ---
	auditRows, err := pool.Query(ctx, `
		SELECT id, "createdAt", type,
		       COALESCE(data::text, '{}'),
		       COALESCE(name, ''),
		       COALESCE(email, ''),
		       COALESCE("ipAddress", '')
		FROM   "DocumentAuditLog"
		WHERE  "envelopeId" = $1
		ORDER  BY "createdAt" ASC
	`, envelopeID)
	if err != nil {
		return nil, fmt.Errorf("documenso audit reader: query DocumentAuditLog: %w", err)
	}
	var auditEvents []pdf.AuditEvent
	signerIPs := make(map[string]string)
	signerSignEventIPs := make(map[string]string)
	for auditRows.Next() {
		var row auditLogRow
		if err := auditRows.Scan(&row.ID, &row.CreatedAt, &row.Type, &row.DataRaw,
			&row.Name, &row.Email, &row.IPAddress); err != nil {
			auditRows.Close()
			return nil, fmt.Errorf("documenso audit reader: scan DocumentAuditLog: %w", err)
		}
		emailKey := strings.ToLower(strings.TrimSpace(row.Email))
		ip := strings.TrimSpace(row.IPAddress)
		if emailKey != "" && ip != "" {
			if row.Type == "DOCUMENT_RECIPIENT_COMPLETED" || row.Type == "DOCUMENT_FIELD_INSERTED" {
				signerSignEventIPs[emailKey] = ip
			} else if signerIPs[emailKey] == "" {
				signerIPs[emailKey] = ip
			}
		}
		evt := pdf.AuditEvent{
			Type:      row.Type,
			Name:      row.Name,
			Email:     row.Email,
			Timestamp: row.CreatedAt,
		}
		// Best-effort decode of the jsonb data field.
		var dataMap map[string]interface{}
		if len(row.DataRaw) > 0 {
			_ = json.Unmarshal(row.DataRaw, &dataMap)
		}
		evt.Data = dataMap
		auditEvents = append(auditEvents, evt)
	}
	auditRows.Close()
	if err := auditRows.Err(); err != nil {
		return nil, fmt.Errorf("documenso audit reader: rows DocumentAuditLog: %w", err)
	}

	for i := range signers {
		emailKey := strings.ToLower(strings.TrimSpace(signers[i].Email))
		if ip := signerSignEventIPs[emailKey]; ip != "" {
			signers[i].IPAddress = ip
		} else if ip := signerIPs[emailKey]; ip != "" && signers[i].Status == "SIGNED" {
			signers[i].IPAddress = ip
		}
	}

	// Build verify URL (reject unsafe schemes).
	verifyBase := SanitizeVerifyBaseURL(verifyBaseURL)
	verifyURL := verifyBase
	if contractID != "" {
		verifyURL = verifyBase + "/" + url.PathEscape(contractID)
	}

	var completedAtTime time.Time
	if completedAt.Valid {
		completedAtTime = completedAt.Time
	}

	return &pdf.CertInfo{
		ContractID:  contractID,
		EnvelopeID:  envelopeID,
		Title:       title,
		CompletedAt: completedAtTime,
		Signers:     signers,
		AuditEvents: auditEvents,
		VerifyURL:   verifyURL,
	}, nil
}

// SanitizeVerifyBaseURL normalizes an external verification base URL and falls
// back to the canonical public suitee verify origin on unsafe or empty inputs.
func SanitizeVerifyBaseURL(raw string) string {
	trimmed := strings.TrimRight(strings.TrimSpace(raw), "/")
	if trimmed != "" {
		if parsed, err := url.Parse(trimmed); err == nil {
			scheme := strings.ToLower(parsed.Scheme)
			if (scheme == "http" || scheme == "https") && parsed.Host != "" && parsed.User == nil {
				return trimmed
			}
		}
	}
	return "https://app.suitee.com.br/verify"
}
