package services

import (
	"bytes"
	"fmt"
	"strings"
	"time"

	"github.com/jung-kurt/gofpdf"
)

// OwnerStatementPDFContext acrescenta nomes ao MonthlyStatement antes da
// renderização — handler enriquece via crmClient/dealClient (best-effort)
// e renderer cai de volta no ID quando ausente.
type OwnerStatementPDFContext struct {
	Statement     *MonthlyStatement
	OwnerName     string
	OwnerDocument string
	OrgName       string
}

// RenderMonthlyOwnerStatementPDF é o demonstrativo consolidado do mês para
// um único proprietário. Mostra header com o owner, agregação do mês (gross
// → admin → deductions → líquido), e uma tabela com cada Transfer
// individual. Útil para owners com mais de um imóvel em locação na mesma
// imobiliária.
func RenderMonthlyOwnerStatementPDF(ctx OwnerStatementPDFContext) ([]byte, error) {
	if ctx.Statement == nil {
		return nil, fmt.Errorf("statement is required")
	}
	st := ctx.Statement

	pdf := gofpdf.New("P", "mm", "A4", "")
	pdf.SetMargins(15, 15, 15)
	pdf.AddPage()

	// Header
	pdf.SetFont("Arial", "B", 18)
	pdf.SetTextColor(31, 41, 55)
	pdf.CellFormat(0, 10, "Demonstrativo Mensal de Repasses", "", 1, "L", false, 0, "")

	pdf.SetFont("Arial", "", 10)
	pdf.SetTextColor(100, 116, 139)
	org := strings.TrimSpace(ctx.OrgName)
	if org == "" {
		org = "Toca"
	}
	pdf.CellFormat(0, 6, fmt.Sprintf("Emitido por %s em %s", org, time.Now().Format("02/01/2006 15:04")), "", 1, "L", false, 0, "")
	pdf.Ln(4)

	// Reference block
	pdf.SetDrawColor(226, 232, 240)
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

	kv("Proprietário:", firstNonEmpty(ctx.OwnerName, st.OwnerLeadID))
	if ctx.OwnerDocument != "" {
		kv("CPF/CNPJ:", ctx.OwnerDocument)
	}
	kv("Mês de referência:", st.ReferenceMonth)
	kv("Repasses no período:", fmt.Sprintf("%d", len(st.Transfers)))

	pdf.Ln(4)
	pdf.Line(15, pdf.GetY(), 195, pdf.GetY())
	pdf.Ln(6)

	// Totals block
	pdf.SetFont("Arial", "B", 12)
	pdf.SetTextColor(31, 41, 55)
	pdf.CellFormat(0, 8, "Resumo do Mês", "", 1, "L", false, 0, "")
	pdf.Ln(2)

	row := func(label string, amount float64, negative bool) {
		pdf.SetFont("Arial", "", 11)
		pdf.SetTextColor(31, 41, 55)
		pdf.CellFormat(120, 7, label, "", 0, "L", false, 0, "")
		text := formatBRL(amount)
		if negative {
			text = "-" + text
			pdf.SetTextColor(220, 38, 38)
		}
		pdf.CellFormat(0, 7, text, "", 1, "R", false, 0, "")
	}

	row("Aluguel Bruto Recebido", st.GrossRent, false)
	row("Taxa de Administração", st.AdminFeeAmount, true)
	if st.MaintenanceDeductions > 0 {
		row("Deduções de Manutenção", st.MaintenanceDeductions, true)
	}
	if st.OtherDeductions > 0 {
		row("Outras Deduções", st.OtherDeductions, true)
	}
	if st.BalanceCoveredCount > 0 {
		row("Total destinado ao proprietário", st.OwnerBalanceTotal, false)
		row("Reservado para encargos", st.ReservedAmount, true)
		if st.BlockedAmount > 0 {
			row("Bloqueado", st.BlockedAmount, true)
		}
		row("Disponível para repasse", st.AvailableAmount, false)
	}

	pdf.Ln(2)
	pdf.SetDrawColor(31, 41, 55)
	pdf.SetLineWidth(0.4)
	pdf.Line(15, pdf.GetY(), 195, pdf.GetY())
	pdf.Ln(3)

	pdf.SetFont("Arial", "B", 13)
	pdf.SetTextColor(15, 118, 110)
	pdf.CellFormat(120, 9, "Total Líquido dos Repasses", "", 0, "L", false, 0, "")
	pdf.CellFormat(0, 9, formatBRL(st.NetAmount), "", 1, "R", false, 0, "")

	pdf.Ln(8)

	// Per-transfer table
	if len(st.Transfers) > 0 {
		pdf.SetFont("Arial", "B", 12)
		pdf.SetTextColor(31, 41, 55)
		pdf.CellFormat(0, 8, "Detalhamento por Locação", "", 1, "L", false, 0, "")
		pdf.Ln(2)

		// Table header
		pdf.SetFillColor(248, 250, 252)
		pdf.SetFont("Arial", "B", 9)
		pdf.SetTextColor(71, 85, 105)
		pdf.CellFormat(75, 7, "Contrato/Imóvel", "", 0, "L", true, 0, "")
		pdf.CellFormat(35, 7, "Bruto", "", 0, "R", true, 0, "")
		pdf.CellFormat(35, 7, "Taxa Adm.", "", 0, "R", true, 0, "")
		pdf.CellFormat(35, 7, "Líquido", "", 1, "R", true, 0, "")

		pdf.SetFont("Arial", "", 9)
		pdf.SetTextColor(31, 41, 55)
		for _, t := range st.Transfers {
			label := t.ContractID
			if label == "" {
				label = t.PropertyID
			}
			pdf.CellFormat(75, 6, truncate(label, 36), "", 0, "L", false, 0, "")
			pdf.CellFormat(35, 6, formatBRL(t.GrossRent), "", 0, "R", false, 0, "")
			pdf.CellFormat(35, 6, formatBRL(t.AdminFeeAmount), "", 0, "R", false, 0, "")
			pdf.CellFormat(35, 6, formatBRL(t.NetAmount), "", 1, "R", false, 0, "")
		}
	}

	// Footer
	pdf.SetY(-25)
	pdf.SetFont("Arial", "I", 8)
	pdf.SetTextColor(148, 163, 184)
	pdf.MultiCell(0, 4, "Documento informativo. Os valores aqui consolidados refletem as ordens de repasse do mês de referência; o status individual indica se cada ordem já foi processada. Para questões fiscais, consulte o Informe de Rendimentos anual.", "", "L", false)
	pdf.CellFormat(0, 4, fmt.Sprintf("Statement ID: %s-%s", st.OwnerLeadID, st.ReferenceMonth), "", 1, "L", false, 0, "")

	var buf bytes.Buffer
	if err := pdf.Output(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max-1] + "…"
}
