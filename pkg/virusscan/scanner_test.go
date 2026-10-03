package virusscan

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

// fakeClamd atende o protocolo zINSTREAM em um listener local e devolve o
// veredito configurado — também registra os bytes recebidos para asserção
// de "todo byte foi varrido".
type fakeClamd struct {
	verdict  string // "OK", "Eicar-Test-Signature FOUND", "garbage", "silent"
	received []byte
	ln       net.Listener
	addr     string
}

func startFakeClamd(t *testing.T, verdict string) *fakeClamd {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	f := &fakeClamd{verdict: verdict, ln: ln, addr: ln.Addr().String()}
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go f.handle(conn)
		}
	}()
	t.Cleanup(func() { _ = ln.Close() })
	return f
}

func (f *fakeClamd) handle(conn net.Conn) {
	defer conn.Close()
	reader := bufio.NewReader(conn)
	writer := bufio.NewWriter(conn)

	cmd, err := reader.ReadString('\x00')
	if err != nil {
		return
	}
	if strings.TrimSuffix(cmd, "\x00") != "zINSTREAM" {
		_, _ = writer.WriteString("UNKNOWN COMMAND\x00")
		_ = writer.Flush()
		return
	}
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			return
		}
		size := 0
		if _, err := fmt.Sscanf(line, "%d", &size); err != nil || size < 0 {
			return
		}
		if size == 0 {
			break
		}
		chunk := make([]byte, size)
		if _, err := io.ReadFull(reader, chunk); err != nil {
			return
		}
		f.received = append(f.received, chunk...)
	}
	switch f.verdict {
	case "silent":
		return // fecha sem responder — simula daemon que morreu no meio
	default:
		_, _ = writer.WriteString("stream: " + f.verdict + "\x00")
		_ = writer.Flush()
	}
}

func scanText(t *testing.T, addr, text string) (Result, error) {
	t.Helper()
	scanner := NewClamAVScanner(addr)
	scanner.ScanTimeout = 5 * time.Second
	return scanner.Scan(context.Background(), strings.NewReader(text))
}

func TestClamAVScanner_Clean(t *testing.T) {
	clamd := startFakeClamd(t, "OK")
	res, err := scanText(t, clamd.addr, "conteudo inofensivo de documento")
	if err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if !res.Clean {
		t.Fatal("arquivo limpo marcado como infectado")
	}
	if string(clamd.received) != "conteudo inofensivo de documento" {
		t.Fatalf("clamd não recebeu todos os bytes: %q", clamd.received)
	}
}

func TestClamAVScanner_VirusFound(t *testing.T) {
	clamd := startFakeClamd(t, "Eicar-Test-Signature FOUND")
	_, err := scanText(t, clamd.addr, "payload")
	if !errors.Is(err, ErrVirusFound) {
		t.Fatalf("err = %v, want ErrVirusFound", err)
	}
	if !strings.Contains(err.Error(), "Eicar-Test-Signature") {
		t.Fatalf("assinatura ausente da mensagem: %v", err)
	}
}

func TestClamAVScanner_UnexpectedVerdictIsUnavailable(t *testing.T) {
	clamd := startFakeClamd(t, "garbage")
	_, err := scanText(t, clamd.addr, "payload")
	if !errors.Is(err, ErrScannerUnavailable) {
		t.Fatalf("err = %v, want ErrScannerUnavailable", err)
	}
}

func TestClamAVScanner_SilentDaemonIsUnavailable(t *testing.T) {
	clamd := startFakeClamd(t, "silent")
	_, err := scanText(t, clamd.addr, "payload")
	if !errors.Is(err, ErrScannerUnavailable) {
		t.Fatalf("err = %v, want ErrScannerUnavailable", err)
	}
}

func TestClamAVScanner_DialRefusedIsUnavailable(t *testing.T) {
	scanner := NewClamAVScanner("127.0.0.1:1") // nada escuta nessa porta
	scanner.DialTimeout = 500 * time.Millisecond
	_, err := scanner.Scan(context.Background(), strings.NewReader("x"))
	if !errors.Is(err, ErrScannerUnavailable) {
		t.Fatalf("err = %v, want ErrScannerUnavailable", err)
	}
}

func TestClamAVScanner_EmptyAddressIsUnavailable(t *testing.T) {
	_, err := NewClamAVScanner("  ").Scan(context.Background(), strings.NewReader("x"))
	if !errors.Is(err, ErrScannerUnavailable) {
		t.Fatalf("err = %v, want ErrScannerUnavailable", err)
	}
}

func TestClamAVScanner_MaxBytesFailsClosed(t *testing.T) {
	clamd := startFakeClamd(t, "OK")
	scanner := NewClamAVScanner(clamd.addr)
	scanner.MaxBytes = 4
	_, err := scanner.Scan(context.Background(), bytes.NewReader([]byte("12345")))
	if !errors.Is(err, ErrScannerUnavailable) {
		t.Fatalf("err = %v, want ErrScannerUnavailable (arquivo acima do teto)", err)
	}
}

func TestClamAVScanner_MultiChunkStream(t *testing.T) {
	clamd := startFakeClamd(t, "OK")
	scanner := NewClamAVScanner(clamd.addr)
	scanner.ChunkSize = 7 // força vários chunks
	big := strings.Repeat("ab", 1000)
	res, err := scanner.Scan(context.Background(), strings.NewReader(big))
	if err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if !res.Clean {
		t.Fatal("arquivo limpo marcado como infectado")
	}
	if string(clamd.received) != big {
		t.Fatalf("bytes divergentes: recebidos %d, enviados %d", len(clamd.received), len(big))
	}
}
