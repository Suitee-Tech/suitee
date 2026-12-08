// Package documenso — AuditReader fetches certification data from the
// Documenso Postgres database (DocumentAuditLog, Envelope, Recipient tables).
package documenso

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oginoino/toca/toca-signature/internal/pdf"
)

// AuditReader reads the DocumentAuditLog and related tables from the Documenso
// Postgres database to build a CertInfo for the certification page.
type AuditReader struct {
	dsn string
}

// NewAuditReader creates an AuditReader. dsn is a libpq-compatible connection
// string (e.g. "postgresql://user:pass@host:5432/dbname?sslmode=disable").
func NewAuditReader(dsn string) *AuditReader {
	return &AuditReader{dsn: dsn}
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
	if r.dsn == "" {
		return nil, fmt.Errorf("documenso audit reader: DSN not configured")
	}
	conn, err := pgx.Connect(ctx, r.dsn)
	if err != nil {
		return nil, fmt.Errorf("documenso audit reader: connect: %w", err)
	}
	defer conn.Close(ctx)

	// --- Envelope metadata ---
	var title string
	var completedAt time.Time
	err = conn.QueryRow(ctx, `
		SELECT title, COALESCE("completedAt", NOW())
		FROM   "Envelope"
		WHERE  id = $1
		LIMIT  1
	`, envelopeID).Scan(&title, &completedAt)
	if err != nil && err != pgx.ErrNoRows {
		return nil, fmt.Errorf("documenso audit reader: query Envelope: %w", err)
	}

	// --- Recipients (signers) ---
	rows, err := conn.Query(ctx, `
		SELECT name, email, role, "signingStatus", COALESCE("signedAt", NOW())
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
		var signedAt time.Time
		if err := rows.Scan(&s.Name, &s.Email, &role, &signingStatus, &signedAt); err != nil {
			rows.Close()
			return nil, fmt.Errorf("documenso audit reader: scan Recipient: %w", err)
		}
		s.Role = role
		s.SignedAt = signedAt
		signers = append(signers, s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("documenso audit reader: rows Recipient: %w", err)
	}

	// --- Audit log ---
	auditRows, err := conn.Query(ctx, `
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
	for auditRows.Next() {
		var row auditLogRow
		if err := auditRows.Scan(&row.ID, &row.CreatedAt, &row.Type, &row.DataRaw,
			&row.Name, &row.Email, &row.IPAddress); err != nil {
			auditRows.Close()
			return nil, fmt.Errorf("documenso audit reader: scan DocumentAuditLog: %w", err)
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

	// Build verify URL.
	verifyURL := strings.TrimRight(strings.TrimSpace(verifyBaseURL), "/")
	if contractID != "" {
		if verifyURL != "" {
			verifyURL = verifyURL + "/" + contractID
		} else {
			verifyURL = "https://app.suitee.com.br/verify/" + contractID
		}
	}

	return &pdf.CertInfo{
		ContractID:  contractID,
		EnvelopeID:  envelopeID,
		Title:       title,
		CompletedAt: completedAt,
		Signers:     signers,
		AuditEvents: auditEvents,
		VerifyURL:   verifyURL,
	}, nil
}
