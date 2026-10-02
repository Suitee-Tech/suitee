package services

import (
	"strings"
	"testing"
)

// TestPDFDocTranslatesAccents garante o contrato do wrapper: os core fonts do
// gofpdf usam cp1252, então texto UTF-8 precisa ser traduzido antes de ir para
// o arquivo. Sem isso os recibos/informes exportados saem com mojibake
// ("Cobrança" → "CobranÃ§a"), que foi o defeito relatado no fluxo financeiro.
func TestPDFDocTranslatesAccents(t *testing.T) {
	doc := newPDFDoc()
	if doc == nil || doc.tr == nil {
		t.Fatal("newPDFDoc deveria configurar o tradutor")
	}

	cases := []struct {
		in   string
		want string // byte cp1252 esperado no lugar do caractere acentuado
	}{
		{"Cobrança", "\xE7"},                 // ç
		{"Administração", "\xE7"},            // ç
		{"Proprietário", "\xE1"},             // á
		{"Condomínio", "\xED"},               // ô
		{"Não", "\xE3"},                      // ã
		{"Comissão", "\xE3"},                 // ã
		{"Seguro Fiança — R$ 1.000", "\xE7"}, // ç + travessão
	}

	for _, tc := range cases {
		got := doc.tr(tc.in)
		if !strings.Contains(got, tc.want) {
			t.Errorf("tr(%q) = %q, esperado byte cp1252 %q", tc.in, got, tc.want)
		}
		// O mojibake clássico é o UTF-8 do acento interpretado como Latin-1:
		// "ç" vira "Ã§" (0xC3 0xA7). Não pode aparecer no resultado.
		if strings.Contains(got, "\xC3") {
			t.Errorf("tr(%q) manteve bytes UTF-8 (mojibake): %q", tc.in, got)
		}
	}
}
