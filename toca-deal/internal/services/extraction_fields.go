package services

import (
	"strings"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
)

var fieldFold = strings.NewReplacer(
	"á", "a", "à", "a", "â", "a", "ã", "a", "ä", "a",
	"é", "e", "è", "e", "ê", "e", "ë", "e",
	"í", "i", "ì", "i", "î", "i", "ï", "i",
	"ó", "o", "ò", "o", "ô", "o", "õ", "o", "ö", "o",
	"ú", "u", "ù", "u", "û", "u", "ü", "u",
	"ç", "c", "ñ", "n",
)

// ExtractionFieldCatalog estende PartyFieldCatalog com campos de Due Diligence
// quando o contexto do documento (nome, categoria ou tags) conversa com Renda,
// CND ou Score — evitando extrair renda em contas de consumo ou certidões civis.
func ExtractionFieldCatalog(kind deal.PartyKind, doc *document.Document) []clients.AIFieldSpec {
	fields := PartyFieldCatalog(kind)
	if doc == nil {
		return fields
	}
	haystack := normalizeExtractionContext(doc)
	if isIncomeDocumentContext(doc, haystack) && kind != deal.PartyKindCompany {
		fields = append(fields, clients.AIFieldSpec{
			Name:   "monthly_income",
			Label:  "Renda mensal (R$)",
			Type:   "currency",
			Target: "party.due_diligence.monthly_income",
		})
	}
	if isCNDDocumentContext(doc, haystack) {
		fields = append(fields, clients.AIFieldSpec{
			Name:   "cnd_status",
			Label:  "Situação da CND",
			Type:   "text",
			Target: "party.due_diligence.cnd_status",
		})
	}
	if isScoreDocumentContext(haystack) && kind != deal.PartyKindCompany {
		fields = append(fields, clients.AIFieldSpec{
			Name:   "score_serasa",
			Label:  "Score de crédito",
			Type:   "score",
			Target: "party.due_diligence.score_serasa",
		})
	}
	return fields
}

func normalizeExtractionContext(doc *document.Document) string {
	parts := make([]string, 0, len(doc.Tags)+2)
	parts = append(parts, doc.Name, doc.Notes)
	parts = append(parts, doc.Tags...)
	return fieldFold.Replace(strings.ToLower(strings.Join(parts, " ")))
}

func hasAnyKeyword(haystack string, needles ...string) bool {
	for _, needle := range needles {
		if needle != "" && strings.Contains(haystack, needle) {
			return true
		}
	}
	return false
}

func isIncomeDocumentContext(doc *document.Document, haystack string) bool {
	if doc.Category == document.CategoryFinanceiro {
		return true
	}
	if hasAnyKeyword(haystack, "renda", "holerite", "contracheque", "irpf", "imposto de renda", "declaracao de ir", "proventos", "salario", "pro labore", "pro-labore", "faturamento", "balanco", "decore") {
		return true
	}
	return hasAnyKeyword(haystack, "extrato", "fgts") && !hasAnyKeyword(haystack, "residencia", "endereco")
}

func isCNDDocumentContext(doc *document.Document, haystack string) bool {
	if doc.Category == document.CategoryFiscal {
		return true
	}
	return hasAnyKeyword(haystack, "cnd", "certidao negativa", "certidoes negativas", "certidao de debitos", "regularidade fiscal", "cndt", "debitos", "receita federal", "sefaz")
}

func isScoreDocumentContext(haystack string) bool {
	return hasAnyKeyword(haystack, "score", "serasa", "spc", "boa vista", "consulta de credito", "cadastro positivo", "registrato")
}

// PartyFieldCatalog devolve o catálogo de campos mapeáveis da party — "tudo que
// for campo mapeado na plataforma" para o alvo do documento. O toca-ai extrai
// exatamente estes campos; Target diz onde cada valor é gravado (party.* direto
// ou party.custom_fields.*). É a fonte única do que a IA tenta identificar.
func PartyFieldCatalog(kind deal.PartyKind) []clients.AIFieldSpec {
	common := []clients.AIFieldSpec{
		{Name: "name", Label: partyNameLabel(kind), Type: "text", Target: "party.name", Required: true},
		{Name: "document", Label: partyDocLabel(kind), Type: "cpf_cnpj", Target: "party.document", Required: true},
		{Name: "email", Label: "E-mail", Type: "email", Target: "party.email"},
		{Name: "phone", Label: "Telefone", Type: "phone", Target: "party.phone"},
		// Endereço -> custom_fields (a party não tem campos de endereço dedicados).
		{Name: "cep", Label: "CEP", Type: "cep", Target: "party.custom_fields.cep"},
		{Name: "logradouro", Label: "Logradouro", Type: "text", Target: "party.custom_fields.logradouro"},
		{Name: "numero", Label: "Número", Type: "text", Target: "party.custom_fields.numero"},
		{Name: "complemento", Label: "Complemento", Type: "text", Target: "party.custom_fields.complemento"},
		{Name: "bairro", Label: "Bairro", Type: "text", Target: "party.custom_fields.bairro"},
		{Name: "cidade", Label: "Cidade", Type: "text", Target: "party.custom_fields.cidade"},
		{Name: "uf", Label: "UF", Type: "uf", Target: "party.custom_fields.uf"},
	}

	if kind == deal.PartyKindCompany {
		return append(common,
			clients.AIFieldSpec{Name: "razao_social", Label: "Razão social", Type: "text", Target: "party.custom_fields.razao_social"},
			clients.AIFieldSpec{Name: "nome_fantasia", Label: "Nome fantasia", Type: "text", Target: "party.custom_fields.nome_fantasia"},
			clients.AIFieldSpec{Name: "inscricao_estadual", Label: "Inscrição estadual", Type: "text", Target: "party.custom_fields.inscricao_estadual"},
		)
	}

	// Pessoa física.
	return append(common,
		clients.AIFieldSpec{Name: "birth_date", Label: "Data de nascimento", Type: "date", Target: "party.birth_date"},
		clients.AIFieldSpec{Name: "rg", Label: "RG", Type: "text", Target: "party.custom_fields.rg"},
		clients.AIFieldSpec{Name: "nacionalidade", Label: "Nacionalidade", Type: "text", Target: "party.custom_fields.nacionalidade"},
		clients.AIFieldSpec{Name: "estado_civil", Label: "Estado civil", Type: "text", Target: "party.custom_fields.estado_civil"},
		clients.AIFieldSpec{Name: "profissao", Label: "Profissão", Type: "text", Target: "party.custom_fields.profissao"},
	)
}

func partyNameLabel(kind deal.PartyKind) string {
	if kind == deal.PartyKindCompany {
		return "Razão social"
	}
	return "Nome completo"
}

func partyDocLabel(kind deal.PartyKind) string {
	if kind == deal.PartyKindCompany {
		return "CNPJ"
	}
	return "CPF"
}
