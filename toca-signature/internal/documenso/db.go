// Package documenso — DocumensoDBReader queries the Documenso Postgres
// database directly to retrieve signed PDF bytes from the DocumentData table.
//
// Documenso does not expose a public REST endpoint that returns raw PDF
// bytes when using local (non-S3) storage. The only durable storage location
// is the `DocumentData` row that the seal-document job writes. We read it
// here with a minimal pgx connection so that toca-signature can serve the
// signed PDF without coupling to Documenso internals at the HTTP layer.
package documenso

import (
	"context"
	"encoding/base64"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

// DBReader wraps a pgx connection string and fetches signed PDF bytes for a
// completed Documenso envelope.
type DBReader struct {
	dsn string
}

// NewDBReader creates a DBReader. dsn is a libpq-compatible connection string
// (e.g. "postgresql://user:pass@host:5432/dbname?sslmode=disable").
func NewDBReader(dsn string) *DBReader {
	return &DBReader{dsn: dsn}
}

// DownloadSignedPDF queries Documenso's Postgres for the signed PDF bytes of
// the given envelope. Returns ErrNoSignedPDF when the envelope is not yet
// complete or the DocumentData row cannot be found.
func (r *DBReader) DownloadSignedPDF(ctx context.Context, envelopeID string) ([]byte, error) {
	if r.dsn == "" {
		return nil, ErrNoSignedPDF
	}
	conn, err := pgx.Connect(ctx, r.dsn)
	if err != nil {
		return nil, fmt.Errorf("documenso db: connect: %w", err)
	}
	defer conn.Close(ctx)

	// EnvelopeItem.documentDataId links to the latest (sealed) PDF.
	// When status=COMPLETED the signed copy is in the item with the
	// highest order value.
	var dataType, data string
	err = conn.QueryRow(ctx, `
		SELECT dd.type, dd.data
		FROM   "EnvelopeItem" ei
		JOIN   "DocumentData" dd ON dd.id = ei."documentDataId"
		WHERE  ei."envelopeId" = $1
		ORDER  BY ei."order" DESC
		LIMIT  1
	`, envelopeID).Scan(&dataType, &data)
	if err != nil {
		if err == pgx.ErrNoRows {
			return nil, ErrNoSignedPDF
		}
		return nil, fmt.Errorf("documenso db: query DocumentData for %s: %w", envelopeID, err)
	}

	switch strings.ToUpper(dataType) {
	case "BYTES_64":
		// Stored as standard base64 (the Node.js Buffer.toString('base64') output).
		decoded, decErr := base64.StdEncoding.DecodeString(data)
		if decErr != nil {
			// Try URL-safe variant as fallback.
			decoded, decErr = base64.URLEncoding.DecodeString(data)
			if decErr != nil {
				return nil, fmt.Errorf("documenso db: decode BYTES_64 for %s: %w", envelopeID, decErr)
			}
		}
		return decoded, nil
	case "S3_PATH":
		// Documenso CE with local storage never uses S3_PATH, but guard anyway.
		return nil, fmt.Errorf("documenso db: S3_PATH storage not supported for direct download (envelopeID=%s)", envelopeID)
	default:
		return nil, fmt.Errorf("documenso db: unknown DocumentData type %q for %s", dataType, envelopeID)
	}
}

// ErrNoSignedPDF is returned when no signed PDF is available yet.
var ErrNoSignedPDF = fmt.Errorf("documenso: signed PDF not available yet")
