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
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func resolvePoolMaxConns() int32 {
	if raw := strings.TrimSpace(os.Getenv("DOCUMENSO_DB_MAX_CONNS")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 1 && n <= 20 {
			return int32(n)
		}
	}
	return 3
}

// NewPool abre um pool limitado de conexões para o Postgres do Documenso,
// evitando abrir e fechar conexões TCP/TLS a cada requisição de download/certificação.
func NewPool(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, err
	}
	cfg.MaxConns = resolvePoolMaxConns()
	cfg.MinConns = 0
	cfg.MaxConnLifetime = 30 * time.Minute
	cfg.MaxConnIdleTime = 5 * time.Minute
	return pgxpool.NewWithConfig(ctx, cfg)
}

func getOrInitPool(ctx context.Context, dsn string, mu *sync.Mutex, pool **pgxpool.Pool, ownsPool *bool) (*pgxpool.Pool, error) {
	mu.Lock()
	defer mu.Unlock()
	if *pool != nil {
		return *pool, nil
	}
	if strings.TrimSpace(dsn) == "" {
		return nil, nil
	}
	p, err := NewPool(ctx, dsn)
	if err != nil {
		return nil, err
	}
	*pool = p
	*ownsPool = true
	return p, nil
}

// DBReader wraps a bounded pgxpool.Pool and fetches signed PDF bytes for a
// completed Documenso envelope.
type DBReader struct {
	dsn      string
	mu       sync.Mutex
	pool     *pgxpool.Pool
	ownsPool bool
}

// NewDBReader creates a DBReader backed by a lazily initialized pgxpool.Pool.
func NewDBReader(dsn string) *DBReader {
	return &DBReader{dsn: dsn}
}

// NewDBReaderWithPool creates a DBReader reusing an existing bounded pgxpool.Pool.
func NewDBReaderWithPool(pool *pgxpool.Pool) *DBReader {
	return &DBReader{pool: pool}
}

// Close releases the underlying pool only when owned by this DBReader.
func (r *DBReader) Close() {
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

// DownloadSignedPDF queries Documenso's Postgres for the signed PDF bytes of
// the given envelope. Returns ErrNoSignedPDF when the envelope is not yet
// complete or the DocumentData row cannot be found.
func (r *DBReader) DownloadSignedPDF(ctx context.Context, envelopeID string) ([]byte, error) {
	pool, err := getOrInitPool(ctx, r.dsn, &r.mu, &r.pool, &r.ownsPool)
	if err != nil {
		return nil, fmt.Errorf("documenso db: connect: %w", err)
	}
	if pool == nil {
		return nil, ErrNoSignedPDF
	}

	// EnvelopeItem.documentDataId links to the latest (sealed) PDF.
	// When status=COMPLETED the signed copy is in the item with the
	// highest order value.
	var dataType, data string
	err = pool.QueryRow(ctx, `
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
