package services

import (
	"bytes"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
)

// RenderInformePDF builds a one-page "Informe de Rendimentos" — o
// documento que o proprietário usa na declaração de Imposto de Renda,
// com os totais anuais de aluguel bruto, taxa de administração e valor
// líquido repassado. Uses gofpdf (pure Go, no system fonts) — mesmo
// motor do demonstrativo de repasse, builda em qualquer host.
func RenderInformePDF(inf *fiscal.Informe) ([]byte, error) {
	if inf == nil {
		return nil, fmt.Errorf("informe is required")
	}

	pdf := newPDFDoc()
	pdf.SetMargins(15, 15, 15)
	pdf.AddPage()

	// Header
	pdf.SetFont("Arial", "B", 18)
	pdf.SetTextColor(31, 41, 55) // slate-800
	pdf.CellFormat(0, 10, "Informe de Rendimentos", "", 1, "L", false, 0, "")

	pdf.SetFont("Arial", "", 10)
	pdf.SetTextColor(100, 116, 139) // slate-500
	pdf.CellFormat(0, 6, fmt.Sprintf("Ano-calendário %d — emitido em %s", inf.Year, time.Now().Format("02/01/2006")), "", 1, "L", false, 0, "")
	pdf.Ln(4)

	// Reference block
	pdf.SetDrawColor(226, 232, 240) // slate-200
	pdf.SetLineWidth(0.2)
	pdf.Line(15, pdf.GetY(), 195, pdf.GetY())
	pdf.Ln(3)

	kv := func(label, value string) {
		if value == "" {
			value = "—"
		}
		pdf.SetFont("Arial", "", 9)
		pdf.SetTextColor(100, 116, 139)
		pdf.CellFormat(45, 6, label, "", 0, "L", false, 0, "")
		pdf.SetFont("Arial", "B", 10)
		pdf.SetTextColor(31, 41, 55)
		pdf.CellFormat(0, 6, value, "", 1, "L", false, 0, "")
	}

	kv("Proprietário:", firstNonEmpty(inf.OwnerName, inf.OwnerID))
	kv("Ano-calendário:", fmt.Sprintf("%d", inf.Year))
	if inf.GeneratedAt != nil {
		kv("Gerado em:", inf.GeneratedAt.Format("02/01/2006"))
	}

	pdf.Ln(4)
	pdf.Line(15, pdf.GetY(), 195, pdf.GetY())
	pdf.Ln(6)

	// Breakdown block
	pdf.SetFont("Arial", "B", 12)
	pdf.SetTextColor(31, 41, 55)
	pdf.CellFormat(0, 8, "Rendimentos do Ano", "", 1, "L", false, 0, "")
	pdf.Ln(2)

	row := func(label string, amount float64, negative bool) {
		pdf.SetFont("Arial", "", 11)
		pdf.SetTextColor(31, 41, 55)
		pdf.CellFormat(120, 7, label, "", 0, "L", false, 0, "")
		text := formatBRL(amount)
		if negative {
			text = "-" + text
			pdf.SetTextColor(220, 38, 38) // red-600
		}
		pdf.CellFormat(0, 7, text, "", 1, "R", false, 0, "")
	}

	row("Aluguel Bruto Recebido", inf.TotalGross, false)
	row("Taxa de Administração", inf.TotalAdminFee, true)
	// T-05: linha de intermediação imobiliária — a comissão retida dos
	// repasses explica, junto com a taxa de administração, o líquido menor
	// que o bruto. Aparece mesmo zerada para que o documento feche a
	// equação em qualquer ano (inclusive informes antigos).
	row("Intermediação Imobiliária", inf.TotalIntermediation, true)

	pdf.Ln(2)
	pdf.SetDrawColor(31, 41, 55)
	pdf.SetLineWidth(0.4)
	pdf.Line(15, pdf.GetY(), 195, pdf.GetY())
	pdf.Ln(3)

	pdf.SetFont("Arial", "B", 13)
	pdf.SetTextColor(15, 118, 110) // teal-700
	pdf.CellFormat(120, 9, "Valor Líquido Repassado", "", 0, "L", false, 0, "")
	pdf.CellFormat(0, 9, formatBRL(inf.TotalNet), "", 1, "R", false, 0, "")

	// Footer fixed at the bottom.
	pdf.SetY(-30)
	pdf.SetFont("Arial", "I", 8)
	pdf.SetTextColor(148, 163, 184) // slate-400
	pdf.MultiCell(0, 4, "Documento informativo dos rendimentos de locação administrados no período. Confira os valores com seu contador antes de utilizá-los na declaração de Imposto de Renda.", "", "L", false)
	pdf.CellFormat(0, 4, fmt.Sprintf("Informe ID: %s", inf.ID), "", 1, "L", false, 0, "")

	var buf bytes.Buffer
	if err := pdf.Output(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
