package storage

import (
	"bytes"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strings"
)

// DownloadedFile carrega um objeto privado aberto via DownloadService para
// streaming autenticado na API, evitando redirecionamentos 302 cross-origin.
type DownloadedFile struct {
	Body            io.ReadCloser
	ContentType     string
	HintContentType string
	Size            int64
	Filename        string
}

type multiReadCloser struct {
	io.Reader
	io.Closer
}

func isGenericContentType(ct string) bool {
	base := strings.ToLower(strings.TrimSpace(strings.Split(ct, ";")[0]))
	return base == "" || base == "application/octet-stream" || base == "binary/octet-stream"
}

func isUnsafeInlineContentType(ct string) bool {
	base := strings.ToLower(strings.TrimSpace(strings.Split(ct, ";")[0]))
	return base == "text/html" ||
		base == "application/xhtml+xml" ||
		base == "image/svg+xml" ||
		base == "text/javascript" ||
		base == "application/javascript"
}

// SanitizeDownloadFilename normaliza o nome exibido em Content-Disposition
// removendo separadores de caminho e quebras de linha.
func SanitizeDownloadFilename(raw string) string {
	clean := strings.TrimSpace(strings.NewReplacer("\r", "", "\n", "", "\x00", "", "\\", "/").Replace(raw))
	if clean != "" {
		clean = filepath.Base(clean)
	}
	if clean == "" || clean == "." || clean == ".." || clean == "/" {
		return "documento"
	}
	return clean
}

// PrepareDownloadStream resolve Content-Type (storage -> metadado -> extensão
// -> magic bytes sem consumir o stream), bloqueia MIME scriptável inline e
// formata Content-Disposition seguro.
func PrepareDownloadStream(
	body io.ReadCloser,
	storageType string,
	hintType string,
	filename string,
	requestedDisposition string,
) (stream io.ReadCloser, contentType string, contentDisposition string, safeName string) {
	safeName = SanitizeDownloadFilename(filename)
	contentType = strings.TrimSpace(strings.Split(storageType, ";")[0])
	if isGenericContentType(contentType) {
		if candidate := strings.TrimSpace(strings.Split(hintType, ";")[0]); !isGenericContentType(candidate) {
			contentType = candidate
		}
	}
	if isGenericContentType(contentType) {
		if byExt := mime.TypeByExtension(filepath.Ext(safeName)); byExt != "" && !isGenericContentType(byExt) {
			contentType = strings.TrimSpace(strings.Split(byExt, ";")[0])
		}
	}

	stream = body
	if isGenericContentType(contentType) && body != nil {
		var head [512]byte
		n, _ := io.ReadFull(body, head[:])
		if n > 0 {
			detected := strings.TrimSpace(strings.Split(http.DetectContentType(head[:n]), ";")[0])
			if !isGenericContentType(detected) {
				contentType = detected
			}
			stream = multiReadCloser{
				Reader: io.MultiReader(bytes.NewReader(head[:n]), body),
				Closer: body,
			}
		}
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}

	disposition := "inline"
	if strings.EqualFold(strings.TrimSpace(requestedDisposition), "attachment") {
		disposition = "attachment"
	}
	if isUnsafeInlineContentType(contentType) {
		contentType = "application/octet-stream"
		disposition = "attachment"
	}

	contentDisposition = mime.FormatMediaType(disposition, map[string]string{"filename": safeName})
	if contentDisposition == "" {
		contentDisposition = disposition
	}
	return stream, contentType, contentDisposition, safeName
}
