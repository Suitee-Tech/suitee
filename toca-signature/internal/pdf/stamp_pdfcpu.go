// Package pdf — pdfcpu-based footer stamp for all pages of a PDF.
//
// stampFooterPdfcpu adds a subtle single-line footer to every page of the
// given PDF bytes using pdfcpu's watermark/stamp API (pure Go, no CGO).
// If pdfcpu fails for any reason it returns the original bytes so the caller
// can apply graceful degradation.
package pdf

import (
	"bytes"
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/types"
)

// stampFooterPdfcpu writes a footer stamp on every page of pdfBytes.
// The stamp text reads:
//
//	Assinado digitalmente | ID: <short-id> | <date> BRT | Verificar: <url>
func stampFooterPdfcpu(ctx context.Context, pdfBytes []byte, info CertInfo) ([]byte, error) {
	brt := time.FixedZone("BRT", -3*3600)
	dateStr := "Pendente"
	if !info.CompletedAt.IsZero() {
		dateStr = info.CompletedAt.In(brt).Format("02/01/2006 15:04") + " BRT"
	}

	shortID := info.ContractID
	if len(shortID) > 8 {
		shortID = shortID[:8]
	}

	text := fmt.Sprintf("Assinado digitalmente | ID: %s | %s | Verificar: %s",
		shortID, dateStr, info.VerifyURL)

	// pdfcpu watermark description string syntax (second arg to TextWatermark):
	// "points:7, pos:bc, off:0 14, font:Helvetica, opacity:0.5, color:#444444, scale:1 abs"
	// pos:bc = bottom center; off:0 14 = 14 points above the very bottom edge.
	wmDesc := "points:7, pos:bc, off:0 14, font:Helvetica, opacity:0.5, color:#444444, scale:1 abs"

	// TextWatermark(ctx, text, desc string, onTop, update bool, unit DisplayUnit, conf *model.Configuration)
	// onTop=false → stamp goes behind content (subtle); update=false → new stamp.
	wm, err := api.TextWatermark(ctx, escapeWatermarkText(text), wmDesc, false, false, types.POINTS, nil)
	if err != nil {
		return pdfBytes, fmt.Errorf("pdfcpu: create watermark descriptor: %w", err)
	}

	in := bytes.NewReader(pdfBytes)
	var out bytes.Buffer
	// "1-" means all pages.
	if err := api.AddWatermarks(ctx, in, &out, []string{"1-"}, wm, nil); err != nil {
		return pdfBytes, fmt.Errorf("pdfcpu: add watermark: %w", err)
	}
	return out.Bytes(), nil
}

// escapeWatermarkText escapes characters that break the pdfcpu description
// string parser (commas inside the text value must be escaped).
func escapeWatermarkText(s string) string {
	// pdfcpu separates the text from the description string with a comma.
	// Replace literal commas in the text with the Unicode fullwidth comma (，)
	// so they don't confuse the parser.
	return strings.ReplaceAll(s, ",", "，")
}
