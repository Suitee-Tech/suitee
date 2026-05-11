package pdf

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"time"
)

// GotenbergRenderer turns HTML strings into PDF bytes using a Gotenberg v8
// instance (https://gotenberg.dev). Configure GOTENBERG_URL in the env to
// enable; otherwise the service falls back to DefaultRenderer-only.
//
// We use the Chromium HTML route because it accepts a single index.html and
// renders it the way a browser would. The form field name MUST be "files"
// (per the Gotenberg API) and the file MUST be named index.html.
type GotenbergRenderer struct {
	BaseURL    string
	HTTPClient *http.Client
}

func NewGotenbergRenderer(baseURL string) *GotenbergRenderer {
	return &GotenbergRenderer{
		BaseURL:    strings.TrimRight(baseURL, "/"),
		HTTPClient: &http.Client{Timeout: 60 * time.Second},
	}
}

func (r *GotenbergRenderer) Render(ctx context.Context, contractID, content string) ([]byte, error) {
	if r.BaseURL == "" {
		return nil, fmt.Errorf("gotenberg base url not configured (contract=%s)", contractID)
	}

	body, contentType, err := buildHTMLForm(content)
	if err != nil {
		return nil, fmt.Errorf("build gotenberg form: %w", err)
	}

	url := r.BaseURL + "/forms/chromium/convert/html"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", contentType)
	// Gotenberg honors a custom trace header for log correlation.
	req.Header.Set("Gotenberg-Trace", contractID)

	resp, err := r.HTTPClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("gotenberg request: %w", err)
	}
	defer resp.Body.Close()

	pdf, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("gotenberg read: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("gotenberg status=%d body=%s", resp.StatusCode, truncate(string(pdf), 200))
	}
	return pdf, nil
}

func buildHTMLForm(html string) ([]byte, string, error) {
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	fw, err := w.CreateFormFile("files", "index.html")
	if err != nil {
		return nil, "", err
	}
	if _, err := fw.Write([]byte(html)); err != nil {
		return nil, "", err
	}
	if err := w.Close(); err != nil {
		return nil, "", err
	}
	return buf.Bytes(), w.FormDataContentType(), nil
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}
