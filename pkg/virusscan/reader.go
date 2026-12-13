package virusscan

import (
	"bytes"
	"context"
	"fmt"
	"io"
)

// ScanReader lê o stream até MaxUploadBytes e valida com o scanner antes que o
// handler/service persista o conteúdo no storage. Retorna ErrScannerUnavailable
// quando scanner == nil (fail-closed) e devolve um bytes.Reader pronto para upload.
func ScanReader(ctx context.Context, scanner Scanner, reader io.Reader) (io.Reader, error) {
	if scanner == nil {
		return nil, ErrScannerUnavailable
	}
	raw, err := io.ReadAll(io.LimitReader(reader, MaxUploadBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read upload for scan: %w", err)
	}
	if int64(len(raw)) > MaxUploadBytes {
		return nil, fmt.Errorf("%w: upload exceeds %d bytes", ErrFileTooLarge, MaxUploadBytes)
	}
	res, err := scanner.Scan(ctx, bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	if !res.Clean {
		return nil, fmt.Errorf("%w: %s", ErrVirusFound, res.Signature)
	}
	return bytes.NewReader(raw), nil
}
