package pii

import (
	"encoding/json"
	"regexp"
	"sort"
	"strings"

	"github.com/oginoino/toca/pkg/validation"
)

// Match represents a PII or credential span discovered inside free text.
type Match struct {
	Kind  Kind
	Start int
	End   int
	Value string
}

var (
	reSignedURL     = regexp.MustCompile(`https?://[^\s<>"'` + "`" + `]+\?[^\s<>"'` + "`" + `]+`)
	reJWT           = regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b`)
	reEmail         = regexp.MustCompile(`\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b`)
	reCNPJFormatted = regexp.MustCompile(`\b\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}\b`)
	reCNPJDigits    = regexp.MustCompile(`\b\d{14}\b`)
	reCPFFormatted  = regexp.MustCompile(`\b\d{3}\.\d{3}\.\d{3}-\d{2}\b`)
	reCPFLabeled    = regexp.MustCompile(`(?i)\bcpf\s*[:#\-]?\s*(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b`)
	reCPFDigits     = regexp.MustCompile(`\b\d{11}\b`)
	rePhoneBR       = regexp.MustCompile(`(?:(?:\+55|\b55)[\s-]?(?:\(\d{2}\)|\d{2})|(?:\(\d{2}\)|\b\d{2}))[\s-]?9?\d{4}[-\s]?\d{4}\b`)
	reRGLabeled     = regexp.MustCompile(`(?i)\b(?:rg|identidade|cnh)\s*[:#\-]?\s*([0-9]{1,2}\.?[0-9]{3}\.?[0-9]{3}(?:-?[0-9Xx])?|[0-9]{9,11})\b`)
	reCEPLabeled    = regexp.MustCompile(`(?i)\bcep\s*[:#\-]?\s*([0-9]{5}-?[0-9]{3})\b`)
	rePIXLabeled    = regexp.MustCompile(`(?i)\b(?:chave\s+pix|pix_key|pix)\s*[:#\-=]\s*([^\s,;"'}\]]+)`)
	reBankLabeled   = regexp.MustCompile(`(?i)\b(?:ag[eê]ncia|ag\.?)\s*[:#\-]?\s*[0-9]{3,5}(?:-[0-9Xx])?\s*(?:[,;/\s]+(?:conta|c/c|cc)\s*[:#\-]?\s*[0-9]{4,12}(?:-[0-9Xx])?)`)
	reBirthLabeled  = regexp.MustCompile(`(?i)\b(?:data\s+de\s+nascimento|dt\.?\s*nasc\.?|nascimento|nascid[oa]\s+em)\s*[:#\-]?\s*(\d{2}/\d{2}/\d{4}|\d{4}-\d{2}-\d{2})\b`)
	reIncomeLabeled = regexp.MustCompile(`(?i)\b(?:renda(?:\s+(?:mensal|bruta|l[íi]quida|familiar|comprovada))?|sal[áa]rio(?:\s+(?:mensal|bruto|l[íi]quido))?|proventos)\s*(?:mensais|de)?\s*[:#\-=]?\s*(?:R\$\s*)?([0-9]{1,3}(?:\.[0-9]{3})+(?:,[0-9]{2})?|[0-9]+(?:[.,][0-9]{2})?)\b`)
	reAddrLabeled   = regexp.MustCompile(`(?i)\b(?:endere[çc]o(?:\s+(?:residencial|pessoal|completo))?|residente\s+(?:na|no|em|à)|reside\s+(?:na|no|em|à)|moro\s+(?:na|no|em)|domiciliad[oa]\s+(?:na|no|em)|logradouro)\s*[:#\-]?\s*([^\n.;!?|]{5,90})`)
)

var signedURLIndicators = []string{
	"X-Amz-Signature", "X-Amz-Credential", "X-Amz-Security-Token",
	"X-Goog-Signature", "X-Goog-Credential", "sig=", "se=", "sp=", "sv=",
	"token=", "access_token=", "apikey=",
}

// ScanText locates non-overlapping PII and credential spans in unstructured text.
// Longer / higher-precedence matches win when spans overlap.
func ScanText(text string) []Match {
	if text == "" {
		return nil
	}
	var candidates []Match

	for _, loc := range reSignedURL.FindAllStringIndex(text, -1) {
		val := text[loc[0]:loc[1]]
		if hasSignedURLIndicator(val) {
			candidates = append(candidates, Match{Kind: KindSecret, Start: loc[0], End: loc[1], Value: val})
		}
	}
	for _, loc := range reJWT.FindAllStringIndex(text, -1) {
		candidates = append(candidates, Match{Kind: KindSecret, Start: loc[0], End: loc[1], Value: text[loc[0]:loc[1]]})
	}
	for _, loc := range reEmail.FindAllStringIndex(text, -1) {
		if isAlreadyMaskedAt(text, loc[0]) {
			continue
		}
		candidates = append(candidates, Match{Kind: KindEmail, Start: loc[0], End: loc[1], Value: text[loc[0]:loc[1]]})
	}
	for _, loc := range reCNPJFormatted.FindAllStringIndex(text, -1) {
		val := text[loc[0]:loc[1]]
		if !allDigitsEqual(stripNonDigits(val)) {
			candidates = append(candidates, Match{Kind: KindCNPJ, Start: loc[0], End: loc[1], Value: val})
		}
	}
	for _, loc := range reCNPJDigits.FindAllStringIndex(text, -1) {
		val := text[loc[0]:loc[1]]
		if validation.IsValidCNPJ(val) {
			candidates = append(candidates, Match{Kind: KindCNPJ, Start: loc[0], End: loc[1], Value: val})
		}
	}
	for _, loc := range reCPFFormatted.FindAllStringIndex(text, -1) {
		val := text[loc[0]:loc[1]]
		if !allDigitsEqual(stripNonDigits(val)) {
			candidates = append(candidates, Match{Kind: KindCPF, Start: loc[0], End: loc[1], Value: val})
		}
	}
	for _, sub := range reCPFLabeled.FindAllStringSubmatchIndex(text, -1) {
		if len(sub) >= 4 && sub[2] >= 0 && sub[3] > sub[2] {
			val := text[sub[2]:sub[3]]
			if !allDigitsEqual(stripNonDigits(val)) {
				candidates = append(candidates, Match{Kind: KindCPF, Start: sub[2], End: sub[3], Value: val})
			}
		}
	}
	for _, loc := range reCPFDigits.FindAllStringIndex(text, -1) {
		val := text[loc[0]:loc[1]]
		if validation.IsValidCPF(val) {
			candidates = append(candidates, Match{Kind: KindCPF, Start: loc[0], End: loc[1], Value: val})
		}
	}
	for _, loc := range rePhoneBR.FindAllStringIndex(text, -1) {
		if isAlreadyMaskedAt(text, loc[0]) {
			continue
		}
		val := text[loc[0]:loc[1]]
		if _, err := validation.NormalizeBRPhone(val); err == nil {
			candidates = append(candidates, Match{Kind: KindPhone, Start: loc[0], End: loc[1], Value: val})
		}
	}
	for _, sub := range reRGLabeled.FindAllStringSubmatchIndex(text, -1) {
		if len(sub) >= 4 && sub[2] >= 0 && sub[3] > sub[2] {
			val := text[sub[2]:sub[3]]
			candidates = append(candidates, Match{Kind: KindRG, Start: sub[2], End: sub[3], Value: val})
		}
	}
	for _, sub := range reCEPLabeled.FindAllStringSubmatchIndex(text, -1) {
		if len(sub) >= 4 && sub[2] >= 0 && sub[3] > sub[2] {
			val := text[sub[2]:sub[3]]
			candidates = append(candidates, Match{Kind: KindAddress, Start: sub[2], End: sub[3], Value: val})
		}
	}
	for _, sub := range rePIXLabeled.FindAllStringSubmatchIndex(text, -1) {
		if len(sub) >= 4 && sub[2] >= 0 && sub[3] > sub[2] {
			val := text[sub[2]:sub[3]]
			candidates = append(candidates, Match{Kind: KindPIX, Start: sub[2], End: sub[3], Value: val})
		}
	}
	for _, loc := range reBankLabeled.FindAllStringIndex(text, -1) {
		val := text[loc[0]:loc[1]]
		candidates = append(candidates, Match{Kind: KindBankAccount, Start: loc[0], End: loc[1], Value: val})
	}
	for _, sub := range reBirthLabeled.FindAllStringSubmatchIndex(text, -1) {
		if len(sub) >= 4 && sub[2] >= 0 && sub[3] > sub[2] {
			val := text[sub[2]:sub[3]]
			candidates = append(candidates, Match{Kind: KindBirthDate, Start: sub[2], End: sub[3], Value: val})
		}
	}
	for _, sub := range reIncomeLabeled.FindAllStringSubmatchIndex(text, -1) {
		if len(sub) >= 4 && sub[2] >= 0 && sub[3] > sub[2] {
			if isAlreadyMaskedAt(text, sub[2]) {
				continue
			}
			val := text[sub[2]:sub[3]]
			candidates = append(candidates, Match{Kind: KindIncome, Start: sub[2], End: sub[3], Value: val})
		}
	}
	for _, sub := range reAddrLabeled.FindAllStringSubmatchIndex(text, -1) {
		if len(sub) >= 4 && sub[2] >= 0 && sub[3] > sub[2] {
			val := strings.TrimSpace(text[sub[2]:sub[3]])
			if val == "" || strings.HasPrefix(val, "<address-redacted>") || strings.HasPrefix(val, "«PII:") {
				continue
			}
			end := sub[2] + len(val)
			candidates = append(candidates, Match{Kind: KindAddress, Start: sub[2], End: end, Value: val})
		}
	}

	if len(candidates) == 0 {
		return nil
	}

	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].Start != candidates[j].Start {
			return candidates[i].Start < candidates[j].Start
		}
		if (candidates[i].End - candidates[i].Start) != (candidates[j].End - candidates[j].Start) {
			return (candidates[i].End - candidates[i].Start) > (candidates[j].End - candidates[j].Start)
		}
		return kindPrecedence(candidates[i].Kind) < kindPrecedence(candidates[j].Kind)
	})

	selected := make([]Match, 0, len(candidates))
	cursor := 0
	for _, m := range candidates {
		if m.Start < cursor {
			continue
		}
		selected = append(selected, m)
		cursor = m.End
	}
	return selected
}

// MaskText replaces all detected PII and secret spans in unstructured text
// with deterministic masked representations.
func MaskText(text string) string {
	matches := ScanText(text)
	if len(matches) == 0 {
		return text
	}
	var b strings.Builder
	b.Grow(len(text))
	last := 0
	for _, m := range matches {
		b.WriteString(text[last:m.Start])
		b.WriteString(MaskString(m.Kind, m.Value))
		last = m.End
	}
	b.WriteString(text[last:])
	return b.String()
}

// InferKindFromKey maps common Brazilian and English JSON field keys to PII kinds.
// Identifier keys such as *_id, display_id, status, or non-person labels are excluded.
func InferKindFromKey(key string) (Kind, bool) {
	raw := strings.ToLower(strings.TrimSpace(key))
	if raw == "" {
		return "", false
	}
	norm := strings.NewReplacer("-", "", "_", "").Replace(raw)
	if isExcludedNonPIIKey(raw, norm) {
		return "", false
	}

	switch {
	case norm == "cpf" || strings.HasSuffix(norm, "cpf"):
		return KindCPF, true
	case norm == "cnpj" || strings.HasSuffix(norm, "cnpj"):
		return KindCNPJ, true
	case norm == "document" || norm == "documento" || norm == "documentation" ||
		norm == "holderdocument" || norm == "recipientdocument":
		return KindDocument, true
	case norm == "rg" || norm == "cnh" || norm == "passport":
		return KindRG, true
	case norm == "email" || strings.HasSuffix(norm, "email") || norm == "mail":
		return KindEmail, true
	case norm == "phone" || norm == "telefone" || norm == "celular" ||
		norm == "phonenumber" || strings.HasSuffix(norm, "phone") || strings.HasSuffix(norm, "telefone"):
		return KindPhone, true
	case norm == "pixkey" || norm == "chavepix":
		return KindPIX, true
	case norm == "bankaccount" || norm == "agency" || norm == "agencia" ||
		norm == "account" || norm == "conta" || norm == "accountnumber" ||
		norm == "agencynumber" || norm == "contabancaria":
		return KindBankAccount, true
	case norm == "birthdate" || norm == "birthday" || norm == "datanascimento" || norm == "nascimento":
		return KindBirthDate, true
	case norm == "monthlyincome" || norm == "renda" || norm == "rendamensal" ||
		norm == "salary" || norm == "salario" || norm == "grossincome":
		return KindIncome, true
	case norm == "scoreserasa" || norm == "creditscore" || norm == "scorecredito" || norm == "score":
		return KindScore, true
	case norm == "address" || norm == "endereco" || norm == "street" || norm == "rua" ||
		norm == "logradouro" || norm == "complement" || norm == "complemento" ||
		norm == "formattedaddress" || norm == "referencepoint" || norm == "cep" ||
		norm == "zipcode" || norm == "postalcode":
		return KindAddress, true
	case norm == "name" || norm == "nome" || norm == "fullname" || norm == "firstname" ||
		norm == "lastname" || norm == "holdername" || norm == "payername" ||
		norm == "debtorname" || norm == "ownername" || norm == "recipientname" ||
		norm == "declarantenome" || norm == "inspectorname" || norm == "sendername" ||
		norm == "actorlabel" || norm == "agentname" || norm == "clientname" || norm == "client":
		return KindName, true
	case norm == "signedip" || norm == "evidence" || norm == "evidenceurl" ||
		norm == "authevidenceurl" || norm == "widgeteventlogurl" || norm == "proofurl":
		return KindSecret, true
	default:
		return "", false
	}
}

// MaskAnyStrict unconditionally masks PII across arbitrary JSON-compatible trees
// (maps, slices, strings, and structs), independent of APP_ENV.
func MaskAnyStrict(v any) any {
	if v == nil {
		return nil
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return v
	}
	var tree any
	if err := json.Unmarshal(raw, &tree); err != nil {
		return v
	}
	return maskAnyNode("", tree)
}

// MaskJSONBytes parses JSON payloads and returns a strictly masked JSON copy.
// Non-JSON text falls back to MaskText.
func MaskJSONBytes(raw []byte) []byte {
	var tree any
	if err := json.Unmarshal(raw, &tree); err != nil {
		return []byte(MaskText(string(raw)))
	}
	masked := maskAnyNode("", tree)
	out, err := json.Marshal(masked)
	if err != nil {
		return raw
	}
	return out
}

func maskAnyNode(key string, node any) any {
	switch val := node.(type) {
	case map[string]any:
		out := make(map[string]any, len(val))
		for k, child := range val {
			out[k] = maskAnyNode(k, child)
		}
		return out
	case []any:
		out := make([]any, len(val))
		for i, child := range val {
			out[i] = maskAnyNode(key, child)
		}
		return out
	case string:
		if val == "" {
			return val
		}
		if kind, ok := InferKindFromKey(key); ok {
			// Avoid masking technical UUIDs or canonical routes stored under ambiguous keys.
			if isTechnicalIdentifierOrPath(val) {
				return val
			}
			return MaskString(kind, val)
		}
		return MaskText(val)
	default:
		return node
	}
}

func isExcludedNonPIIKey(raw, norm string) bool {
	if norm == "id" || strings.HasSuffix(raw, "_id") || strings.HasSuffix(norm, "id") {
		return true
	}
	if strings.HasSuffix(raw, "_type") || strings.HasSuffix(raw, "_status") || norm == "status" {
		return true
	}
	switch norm {
	case "templatename", "toolname", "screenname", "filename", "stagename",
		"columnname", "eventname", "propertyname", "channelname", "planname",
		"rolename", "bankname", "documenttype", "pixkeytype", "accounttype",
		"openpath", "path":
		return true
	}
	return false
}

func isTechnicalIdentifierOrPath(val string) bool {
	if strings.HasPrefix(val, "/") {
		return true
	}
	// UUID v4-style 36 chars
	if len(val) == 36 && val[8] == '-' && val[13] == '-' && val[18] == '-' && val[23] == '-' {
		return true
	}
	return false
}

func hasSignedURLIndicator(s string) bool {
	for _, ind := range signedURLIndicators {
		if strings.Contains(s, ind) {
			return true
		}
	}
	return false
}

// isAlreadyMaskedAt prevents double-masking outputs produced by MaskString
// (e.g., "b***o@cariri.com.br" matching "o@cariri.com.br" or "***5432").
func isAlreadyMaskedAt(text string, start int) bool {
	if start <= 0 {
		return false
	}
	before := text[:start]
	return strings.Contains(lastNChars(before, 6), "***") || strings.Contains(lastNChars(before, 8), "••••")
}

func lastNChars(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[len(s)-n:]
}

func allDigitsEqual(digits string) bool {
	if digits == "" {
		return true
	}
	first := digits[0]
	for i := 1; i < len(digits); i++ {
		if digits[i] != first {
			return false
		}
	}
	return true
}

func kindPrecedence(k Kind) int {
	switch k {
	case KindSecret:
		return 1
	case KindEmail:
		return 2
	case KindCNPJ:
		return 3
	case KindCPF:
		return 4
	case KindBankAccount:
		return 5
	case KindPhone:
		return 6
	case KindPIX:
		return 7
	case KindRG:
		return 8
	case KindBirthDate:
		return 9
	case KindIncome:
		return 10
	case KindAddress:
		return 11
	default:
		return 12
	}
}
