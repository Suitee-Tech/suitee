package dimob

import (
	_ "embed"
	"strings"
	"sync"
)

//go:embed municipios_tom.tsv
var municipiosTOMRaw string

var (
	tomOnce       sync.Once
	tomByUFCity   map[string]string
	tomByIBGECode map[string]string
)

func initTOMTables() {
	tomOnce.Do(func() {
		lines := strings.Split(municipiosTOMRaw, "\n")
		tomByUFCity = make(map[string]string, len(lines))
		tomByIBGECode = make(map[string]string, len(lines))
		for _, line := range lines {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			parts := strings.Split(line, "\t")
			if len(parts) != 4 {
				continue
			}
			ibge := strings.TrimSpace(parts[0])
			tom := strings.TrimSpace(parts[1])
			uf := strings.ToUpper(strings.TrimSpace(parts[2]))
			city := sanitizeASCII(parts[3])
			if len(tom) != 4 || len(uf) != 2 || city == "" {
				continue
			}
			if ibge != "" {
				tomByIBGECode[ibge] = tom
			}
			tomByUFCity[uf+"|"+city] = tom
		}
	})
}

// LookupMunicipioTOM resolve o código de município de 4 dígitos utilizado pela
// RFB/DIMOB (Anexo A / tabela TOM) a partir da UF e nome da cidade. Retorna ""
// quando não encontrado.
func LookupMunicipioTOM(uf, city string) string {
	ufNorm := strings.ToUpper(strings.TrimSpace(uf))
	cityNorm := sanitizeASCII(city)
	if len(ufNorm) != 2 || cityNorm == "" {
		return ""
	}
	initTOMTables()
	if code, ok := tomByUFCity[ufNorm+"|"+cityNorm]; ok {
		return code
	}
	return ""
}

// LookupMunicipioTOMByIBGE converte o código IBGE (7 dígitos) para o código
// TOM de 4 dígitos usado no PGD DIMOB.
func LookupMunicipioTOMByIBGE(ibge string) string {
	digits := onlyDigits(ibge)
	if digits == "" {
		return ""
	}
	initTOMTables()
	return tomByIBGECode[digits]
}
