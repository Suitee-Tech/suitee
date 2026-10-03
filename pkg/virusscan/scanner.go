// Package virusscan define o contrato de antivírus do funil de uploads
// (P1-13): todo byte que entra no storage passa por um Scanner antes de ser
// persistido. A implementação de produção fala o protocolo INSTREAM do
// clamd (ClamAV) por TCP; testes usam um clamd fake in-process.
//
// Semântica fail-closed: scanner indisponível (rede/timeout) ou ausente
// recusa o upload — nunca deixa passar um byte não verificado.
package virusscan

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"time"
)

var (
	// ErrVirusFound marca um arquivo infectado. O Signature acompanha o nome
	// da assinatura detectada.
	ErrVirusFound = errors.New("virus found")
	// ErrScannerUnavailable marca falha de infraestrutura do scanner
	// (sem wiring, conexão recusada, timeout, resposta inválida).
	ErrScannerUnavailable = errors.New("virus scanner unavailable")
)

// Result é o veredito de uma varredura.
type Result struct {
	Clean     bool
	Signature string // assinatura detectada (vazia quando Clean)
}

// Scanner varre um stream de bytes em busca de malware.
type Scanner interface {
	Scan(ctx context.Context, r io.Reader) (Result, error)
}

// ClamAVScanner fala o protocolo INSTREAM do clamd por TCP. Os parâmetros
// de rede são fixos e curtos de propósito: o funil de upload não pode
// esperar um daemon lento.
type ClamAVScanner struct {
	Addr string
	// MaxBytes é o teto de varredura: arquivos maiores são recusados
	// (fail-closed) em vez de varridos parcialmente.
	MaxBytes    int64
	DialTimeout time.Duration
	ScanTimeout time.Duration
	// ChunkSize é o tamanho dos chunks INSTREAM (clamd aceita até a
	// StreamMaxLength configurada; 64KB é conservador).
	ChunkSize int
}

// NewClamAVScanner monta o scanner padrão para o endereço do clamd
// (ex.: CLAMAV_URL="clamav:3310").
func NewClamAVScanner(addr string) *ClamAVScanner {
	return &ClamAVScanner{
		Addr:        addr,
		MaxBytes:    25 << 20, // 25 MiB — acompanha o limite de upload
		DialTimeout: 3 * time.Second,
		ScanTimeout: 60 * time.Second,
		ChunkSize:   64 << 10,
	}
}

// Scan implementa o protocolo zINSTREAM do clamd:
//
//	cliente → "zINSTREAM\0"
//	cliente → "<len>\n<bytes>" repetido   (terminador: "0\n")
//	clamd   → "stream: OK\0" | "stream: <sig> FOUND\0"
func (s *ClamAVScanner) Scan(ctx context.Context, r io.Reader) (Result, error) {
	if strings.TrimSpace(s.Addr) == "" {
		return Result{}, fmt.Errorf("%w: address not configured", ErrScannerUnavailable)
	}

	dialer := net.Dialer{Timeout: s.DialTimeout}
	conn, err := dialer.DialContext(ctx, "tcp", s.Addr)
	if err != nil {
		return Result{}, fmt.Errorf("%w: dial %s: %v", ErrScannerUnavailable, s.Addr, err)
	}
	defer conn.Close()

	if s.ScanTimeout > 0 {
		_ = conn.SetDeadline(time.Now().Add(s.ScanTimeout))
	}

	writer := bufio.NewWriter(conn)
	reader := bufio.NewReader(conn)

	if _, err := writer.WriteString("zINSTREAM\x00"); err != nil {
		return Result{}, fmt.Errorf("%w: send command: %v", ErrScannerUnavailable, err)
	}

	chunkSize := s.ChunkSize
	if chunkSize <= 0 || chunkSize > 1<<20 {
		chunkSize = 64 << 10
	}
	buf := make([]byte, chunkSize)
	var scanned int64
	for {
		n, readErr := io.ReadFull(r, buf)
		if n > 0 {
			scanned += int64(n)
			if s.MaxBytes > 0 && scanned > s.MaxBytes {
				return Result{}, fmt.Errorf("%w: file exceeds scan limit of %d bytes", ErrScannerUnavailable, s.MaxBytes)
			}
			if _, err := writer.WriteString(strconv.Itoa(n) + "\n"); err != nil {
				return Result{}, fmt.Errorf("%w: send chunk size: %v", ErrScannerUnavailable, err)
			}
			if _, err := writer.Write(buf[:n]); err != nil {
				return Result{}, fmt.Errorf("%w: send chunk: %v", ErrScannerUnavailable, err)
			}
		}
		if readErr == io.EOF || readErr == io.ErrUnexpectedEOF {
			break
		}
		if readErr != nil {
			return Result{}, fmt.Errorf("%w: read upload stream: %v", ErrScannerUnavailable, readErr)
		}
	}
	if _, err := writer.WriteString("0\n"); err != nil {
		return Result{}, fmt.Errorf("%w: send terminator: %v", ErrScannerUnavailable, err)
	}
	if err := writer.Flush(); err != nil {
		return Result{}, fmt.Errorf("%w: flush stream: %v", ErrScannerUnavailable, err)
	}

	line, err := reader.ReadString('\x00')
	if err != nil && err != io.EOF {
		return Result{}, fmt.Errorf("%w: read verdict: %v", ErrScannerUnavailable, err)
	}
	line = strings.TrimSuffix(line, "\x00")
	line = strings.TrimSpace(line)
	// clamd pode devolver o prefixo "stream:" ou ficar em silêncio total
	// (RESPONSE "stream: OK" sem NUL em configurações antigas) — os dois
	// casos são tratados; qualquer outra resposta é falha de infra.
	switch {
	case line == "stream: OK", strings.HasSuffix(line, "OK"):
		return Result{Clean: true}, nil
	case strings.HasSuffix(line, "FOUND"):
		signature := strings.TrimSpace(strings.TrimSuffix(line, "FOUND"))
		signature = strings.TrimSpace(strings.TrimPrefix(signature, "stream:"))
		return Result{Clean: false, Signature: signature}, fmt.Errorf("%w: %s", ErrVirusFound, signature)
	default:
		return Result{}, fmt.Errorf("%w: unexpected verdict %q", ErrScannerUnavailable, line)
	}
}
