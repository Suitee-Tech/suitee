package services

import (
	"fmt"
	"strings"

	"github.com/oginoino/toca/pkg/pii"
	"github.com/oginoino/toca/toca-ai/internal/domain"
)

// ExtractionPromptBuilder monta as mensagens da extração estruturada a partir do
// catálogo de campos (recebido do toca-deal) e do markdown do OCR. Segue o estilo
// da casa (pt-BR, direto, sem saudações/emojis — ver prompt_builder.go).
type ExtractionPromptBuilder struct{}

func NewExtractionPromptBuilder() *ExtractionPromptBuilder { return &ExtractionPromptBuilder{} }

// limite defensivo de tamanho do texto enviado ao LLM (caracteres).
const extractionMaxDocChars = 24000

// Build devolve [system, user]. O system contém a palavra "json" (requisito do
// JSON mode do DeepSeek) e fecha o espaço de saída no schema esperado.
func (b *ExtractionPromptBuilder) Build(docType string, ctx domain.DocumentContext, fields []domain.FieldSpec, markdown string) []DeepseekMessage {
	var sb strings.Builder
	sb.WriteString("Você é um extrator de dados de documentos brasileiros para uma plataforma imobiliária. ")
	sb.WriteString("Recebe o texto (markdown) de UM documento já processado por OCR e deve identificar APENAS os campos listados.\n\n")
	sb.WriteString("Regras:\n")
	sb.WriteString("- Responda SOMENTE com um objeto json válido, sem nenhum texto fora dele e sem cercas de código.\n")
	sb.WriteString("- Formato exato: {\"fields\":[{\"name\":\"<chave>\",\"value\":\"<valor>\",\"confidence\":<0..1>,\"evidence\":\"<trecho>\"}]}\n")
	sb.WriteString("- Use exatamente as chaves (name) da lista abaixo; não crie campos novos.\n")
	sb.WriteString("- Se um campo não aparecer no documento, retorne value \"\" e confidence 0.\n")
	sb.WriteString("- Formatos brasileiros: CPF 000.000.000-00, CNPJ 00.000.000/0000-00, datas DD/MM/AAAA, CEP 00000-000.\n")
	sb.WriteString("- confidence reflete sua certeza pela legibilidade e pelo contexto (não superestime).\n")
	sb.WriteString("- evidence é um trecho curto do texto onde o valor foi encontrado.\n")
	sb.WriteString("- Dados sensíveis no documento chegam protegidos com marcadores como «PII:CPF:1» ou «PII:NOME:1»; se o valor de um campo estiver representado por um marcador, devolva exatamente o marcador no value e na evidence sem inventar ou alterar.\n")
	if extHasField(fields, "monthly_income") {
		sb.WriteString("- Para monthly_income, informe apenas a renda mensal comprovada (salário líquido/bruto ou rendimento mensal equivalente) em reais (ex.: 4165); ignore contas de consumo, aluguel ou valor do imóvel.\n")
	}
	if extHasField(fields, "score_serasa") {
		sb.WriteString("- Para score_serasa, informe apenas a pontuação numérica (0 a 1000) quando explícita na consulta de crédito.\n")
	}
	if extHasField(fields, "cnd_status") {
		sb.WriteString("- Para cnd_status, resuma a situação da certidão (ex.: Negativa (Sem pendências), Positiva com efeito de negativa, Positiva (Com pendências) ou Em emissão).\n")
	}
	sb.WriteString("- Não inclua comentários nem campos extras no json.\n\n")

	if docType != "" {
		sb.WriteString(fmt.Sprintf("Tipo do documento: %s\n", docType))
	}
	if ctx.Category != "" {
		sb.WriteString(fmt.Sprintf("Categoria: %s\n", ctx.Category))
	}
	if ctx.PartyKind != "" {
		sb.WriteString(fmt.Sprintf("Natureza da parte: %s\n", ctx.PartyKind))
	}

	sb.WriteString("\nCampos a identificar:\n")
	for _, f := range fields {
		label := f.Label
		if label == "" {
			label = f.Name
		}
		sb.WriteString(fmt.Sprintf("- %s (tipo %s): %s\n", f.Name, f.Type, label))
	}

	user := pii.TruncateSafe(strings.TrimSpace(markdown), extractionMaxDocChars)

	return []DeepseekMessage{
		{Role: "system", Content: sb.String()},
		{Role: "user", Content: "Documento (markdown do OCR):\n\n" + user},
	}
}

func extHasField(fields []domain.FieldSpec, name string) bool {
	for _, f := range fields {
		if f.Name == name {
			return true
		}
	}
	return false
}
