// Package pdf — Certification page generator using pdfcpu (pure Go, no Chromium).
//
// generateCertPagePdfcpu builds a PDF certification page directly with pdfcpu's
// JSON-based content API, then returns the bytes. No external process (Gotenberg,
// Chromium, LibreOffice) is required.
package pdf

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
)

// mergePDFsPdfcpu merges mainPDF and certPDF using pdfcpu MergeRaw (pure Go).
// The cert page appears at the end.
func mergePDFsPdfcpu(ctx context.Context, mainPDF, certPDF []byte) ([]byte, error) {
	rsc := []io.ReadSeeker{
		bytes.NewReader(mainPDF),
		bytes.NewReader(certPDF),
	}
	var out bytes.Buffer
	conf := model.NewDefaultConfiguration()
	if err := api.MergeRaw(ctx, rsc, &out, false, conf); err != nil {
		return nil, fmt.Errorf("pdfcpu merge: %w", err)
	}
	return out.Bytes(), nil
}

// generateCertPagePdfcpu creates a PDF certification page from info and
// returns it as bytes. Pure Go, no CGO, no external process.
func generateCertPagePdfcpu(ctx context.Context, info CertInfo) ([]byte, error) {
	brt := time.FixedZone("BRT", -3*3600)

	// --- build JSON page content -------------------------------------------------

	type jsonFont struct {
		Name string `json:"name"`
		Size int    `json:"size,omitempty"`
		Col  string `json:"col,omitempty"`
	}
	type jsonMargin struct {
		Width int `json:"width"`
	}
	type jsonBorder struct {
		Width int    `json:"width"`
		Col   string `json:"col"`
	}
	type jsonTextEntry struct {
		Value  string     `json:"value"`
		Anchor string     `json:"anchor"`
		Dx     float64    `json:"dx,omitempty"`
		Dy     float64    `json:"dy,omitempty"`
		Font   *jsonFont  `json:"font,omitempty"`
		BgCol  string     `json:"bgCol,omitempty"`
		Col    string     `json:"col,omitempty"`
		Margin *jsonMargin `json:"margin,omitempty"`
		Border *jsonBorder `json:"border,omitempty"`
	}
	type jsonContent struct {
		Text []jsonTextEntry `json:"text"`
	}
	type jsonPage struct {
		Content jsonContent `json:"content"`
	}
	type jsonDoc struct {
		Paper   string               `json:"paper"`
		BgCol   string               `json:"bgcol,omitempty"`
		Pages   map[string]*jsonPage `json:"pages"`
	}

	boldFont := &jsonFont{Name: "Helvetica-Bold", Size: 14}
	normalFont := &jsonFont{Name: "Helvetica", Size: 10}
	smallFont := &jsonFont{Name: "Helvetica", Size: 8}
	monoFont := &jsonFont{Name: "Courier", Size: 8}
	labelFont := &jsonFont{Name: "Helvetica-Bold", Size: 10, Col: "#1a1a2e"}
	greenFont := &jsonFont{Name: "Helvetica-Bold", Size: 11, Col: "#1a7a4a"}

	var texts []jsonTextEntry

	// ── Header bar ──────────────────────────────────────────────────────────────
	texts = append(texts, jsonTextEntry{
		Value:  "CERTIFICADO DE ASSINATURA ELETRÔNICA",
		Anchor: "topCenter",
		Dy:     -30,
		Font:   boldFont,
		Col:    "#FFFFFF",
		BgCol:  "#1a1a2e",
		Margin: &jsonMargin{Width: 0},
	})

	// ── Section: Informações do Documento ───────────────────────────────────────
	yBase := -75.0
	texts = append(texts, jsonTextEntry{
		Value:  "INFORMAÇÕES DO DOCUMENTO",
		Anchor: "topLeft",
		Dx:     40,
		Dy:     yBase,
		Font:   labelFont,
		Col:    "#1a1a2e",
	})

	docLines := []string{}
	docLines = append(docLines, fmt.Sprintf("Documento: %s", safeStr(info.Title, "(sem título)")))
	docLines = append(docLines, fmt.Sprintf("ID do Contrato: %s", safeStr(info.ContractID, "(desconhecido)")))
	docLines = append(docLines, fmt.Sprintf("ID do Envelope: %s", safeStr(info.EnvelopeID, "")))
	if !info.CompletedAt.IsZero() {
		docLines = append(docLines, fmt.Sprintf("Concluído em: %s BRT", info.CompletedAt.In(brt).Format("02/01/2006 15:04:05")))
	}
	docLines = append(docLines, fmt.Sprintf("SHA-256: %s", safeStr(info.Hash, "(calculando...)")))

	texts = append(texts, jsonTextEntry{
		Value:  strings.Join(docLines, "\n"),
		Anchor: "topLeft",
		Dx:     40,
		Dy:     yBase - 18,
		Font:   normalFont,
	})

	// ── Section: Signatários ─────────────────────────────────────────────────────
	yBase -= 110
	if len(info.Signers) > 0 {
		texts = append(texts, jsonTextEntry{
			Value:  "SIGNATÁRIOS",
			Anchor: "topLeft",
			Dx:     40,
			Dy:     yBase,
			Font:   labelFont,
			Col:    "#1a1a2e",
		})
		yBase -= 18
		for i, s := range info.Signers {
			status, col := signerPdfcpuStatus(s)
			name := safeStr(s.Name, s.Email)
			role := safeStr(s.Role, "Signatário")
			line := fmt.Sprintf("%d. %s <%s> — %s", i+1, name, s.Email, role)
			texts = append(texts, jsonTextEntry{
				Value:  line,
				Anchor: "topLeft",
				Dx:     40,
				Dy:     yBase,
				Font:   normalFont,
			})
			yBase -= 14
			statusLine := fmt.Sprintf("   Status: %s", status)
			if !s.SignedAt.IsZero() && status == "✓ Assinado" {
				statusLine += fmt.Sprintf(" em %s BRT", s.SignedAt.In(brt).Format("02/01/2006 15:04:05"))
			}
			if s.IPAddress != "" {
				statusLine += fmt.Sprintf(" | IP: %s", s.IPAddress)
			}
			texts = append(texts, jsonTextEntry{
				Value:  statusLine,
				Anchor: "topLeft",
				Dx:     40,
				Dy:     yBase,
				Font:   &jsonFont{Name: "Helvetica", Size: 9, Col: col},
			})
			yBase -= 16
			_ = greenFont
		}
	}

	// ── Section: Trilha de Auditoria ─────────────────────────────────────────────
	yBase -= 10
	if len(info.AuditEvents) > 0 {
		texts = append(texts, jsonTextEntry{
			Value:  "TRILHA DE AUDITORIA",
			Anchor: "topLeft",
			Dx:     40,
			Dy:     yBase,
			Font:   labelFont,
			Col:    "#1a1a2e",
		})
		yBase -= 18
		for _, ev := range info.AuditEvents {
			ts := ev.Timestamp.In(brt).Format("02/01/2006 15:04:05")
			actor := ev.Name
			if actor == "" {
				actor = ev.Email
			}
			label := auditLabelShort(ev.Type)
			line := fmt.Sprintf("[%s] %s — %s", ts, label, actor)
			texts = append(texts, jsonTextEntry{
				Value:  line,
				Anchor: "topLeft",
				Dx:     40,
				Dy:     yBase,
				Font:   smallFont,
			})
			yBase -= 12
			if yBase < -750 {
				break // prevent overflow on very long audit trails
			}
		}
	}

	// ── Footer: Verificação ───────────────────────────────────────────────────────
	texts = append(texts, jsonTextEntry{
		Value:  "Verificar autenticidade em: " + info.VerifyURL,
		Anchor: "bottomCenter",
		Dy:     40,
		Font:   monoFont,
		Col:    "#1a1a2e",
	})
	texts = append(texts, jsonTextEntry{
		Value:  "Documento gerado automaticamente pelo sistema Suitee. Validade jurídica conforme Lei nº 14.063/2020 (ICP-Brasil).",
		Anchor: "bottomCenter",
		Dy:     28,
		Font:   &jsonFont{Name: "Helvetica", Size: 7, Col: "#888888"},
	})
	texts = append(texts, jsonTextEntry{
		Value:  fmt.Sprintf("Gerado em: %s BRT", time.Now().In(brt).Format("02/01/2006 15:04:05")),
		Anchor: "bottomCenter",
		Dy:     18,
		Font:   &jsonFont{Name: "Helvetica", Size: 7, Col: "#aaaaaa"},
	})

	// ── Assemble JSON ────────────────────────────────────────────────────────────
	doc := jsonDoc{
		Paper: "A4",
		Pages: map[string]*jsonPage{
			"1": {Content: jsonContent{Text: texts}},
		},
	}

	jsonBytes, err := json.Marshal(doc)
	if err != nil {
		return nil, fmt.Errorf("cert page: marshal json: %w", err)
	}

	// ── Create PDF via pdfcpu ────────────────────────────────────────────────────
	var out bytes.Buffer
	conf := model.NewDefaultConfiguration()
	if err := api.Create(ctx, nil, bytes.NewReader(jsonBytes), &out, conf); err != nil {
		return nil, fmt.Errorf("cert page: pdfcpu create: %w", err)
	}
	return out.Bytes(), nil
}

func signerPdfcpuStatus(s SignerInfo) (string, string) {
	switch strings.ToUpper(strings.TrimSpace(s.Status)) {
	case "REJECTED", "REFUSED", "DECLINED":
		return "✗ Recusado", "#b91c1c"
	case "SIGNED":
		if !s.SignedAt.IsZero() {
			return "✓ Assinado", "#1a7a4a"
		}
		return "⏳ Pendente", "#b45309"
	case "":
		if !s.SignedAt.IsZero() {
			return "✓ Assinado", "#1a7a4a"
		}
	}
	return "⏳ Pendente", "#b45309"
}

// safeStr returns s if non-empty, otherwise def.
func safeStr(s, def string) string {
	if s != "" {
		return s
	}
	return def
}

// auditLabelShort maps audit event types to short Portuguese labels.
func auditLabelShort(evType string) string {
	m := map[string]string{
		"DOCUMENT_COMPLETED":           "Documento concluído",
		"DOCUMENT_RECIPIENT_COMPLETED": "Signatário concluído",
		"DOCUMENT_FIELD_INSERTED":      "Campo preenchido",
		"DOCUMENT_OPENED":              "Documento aberto",
		"DOCUMENT_VIEWED":              "Documento visualizado",
		"DOCUMENT_SENT":                "Enviado para assinatura",
		"DOCUMENT_CREATED":             "Documento criado",
		"DOCUMENT_CANCELLED":           "Documento cancelado",
	}
	if l, ok := m[evType]; ok {
		return l
	}
	return evType
}
