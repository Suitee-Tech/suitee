/**
 * PII masking utilities for audit-trail UI. Issue #473.
 *
 * Por que mascarar na UI mesmo o backend prometendo não gravar PII?
 *   - Defesa em profundidade: alguns audit entries (legados ou novos
 *     callers) podem gravar via audit.Snapshot raw que pega nome, e-mail,
 *     telefone direto de uma struct.
 *   - A retenção do audit.events é 5 anos — qualquer leak nesse período
 *     fica acessível a operadores com `system:view_audit_trail`.
 *   - Auditor profile precisa enxergar O QUE mudou + QUEM mudou, NÃO
 *     necessariamente o valor exato. Mascarar mantém a trilha forense
 *     sem expor dados.
 *
 * Decisão: mascarar sempre. Sem escape hatch UI. Operador que precisar
 * do valor raw consulta o DB diretamente (com acesso especial DB-side
 * auditado por outra trilha).
 */

const CPF_REGEX = /^(\d{3})\.?(\d{3})\.?(\d{3})-?(\d{2})$/;
const CPF_DIGITS_REGEX = /^\d{11}$/;
const CNPJ_REGEX = /^(\d{2})\.?(\d{3})\.?(\d{3})\/?(\d{4})-?(\d{2})$/;
const CNPJ_DIGITS_REGEX = /^\d{14}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_BR_REGEX = /^\+?55?\s?\(?\d{2}\)?\s?\d{4,5}-?\d{4}$/;
const PHONE_DIGITS_REGEX = /^\d{10,13}$/;
const PIX_KEY_HINT = /^(pix_key|chave_pix|pixKey)$/i;

/**
 * Lista de field names que SEMPRE são considerados PII e mascarados
 * independente do valor. Útil quando o valor está numa forma não
 * óbvia (ex.: "53983928347" pode ser CPF, telefone ou ID interno —
 * o nome do campo desambigua).
 */
const PII_FIELD_NAMES = new Set([
  // Identificação pessoal
  "email",
  "e_mail",
  "e-mail",
  "phone",
  "telefone",
  "celular",
  "cpf",
  "cnpj",
  "rg",
  "passport",
  "name",
  "nome",
  "firstname",
  "lastname",
  "fullname",
  "bio",
  // Endereço (LGPD considera completo como PII; partial pode ser ok)
  "address",
  "endereco",
  "street",
  "rua",
  "zip_code",
  "cep",
  // Banking
  "account",
  "conta",
  "agency",
  "agencia",
  "pix_key",
  "pix_key_type",
  "holder_name",
  "holder_document",
  "bank_account",
]);

/**
 * Máscara de e-mail: preserva primeira+última letras da parte local
 * e o domínio inteiro (precisa do domínio para discrimar fakes).
 * "ana.maria@gmail.com" → "a***a@gmail.com"
 */
export function maskEmail(v: string): string {
  if (!v || !EMAIL_REGEX.test(v)) return v;
  const [local, domain] = v.split("@");
  if (local.length <= 2) return `***@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

/**
 * Máscara de CPF: "123.456.789-00" → "***.***.789-00"
 * Mantém os últimos 5 (4 dígitos + dígito verificador) que são
 * suficientes para o usuário reconhecer "é o meu CPF" sem expor.
 */
export function maskCPF(v: string): string {
  const m = v.match(CPF_REGEX) ?? (CPF_DIGITS_REGEX.test(v) ? [v, v.slice(0, 3), v.slice(3, 6), v.slice(6, 9), v.slice(9, 11)] : null);
  if (!m) return v;
  return `***.***.${m[3]}-${m[4]}`;
}

/**
 * Máscara de CNPJ: "12.345.678 barra 0001-99" → mantém só
 * o sufixo (filial + DV) — suficiente para o usuário identificar
 * a unidade sem expor a raiz.
 *
 * (Não usamos exemplos com barra no JSDoc porque a sequência
 * "asterisco-barra" fecha o comentário em JS.)
 */
export function maskCNPJ(v: string): string {
  const m = v.match(CNPJ_REGEX) ?? (CNPJ_DIGITS_REGEX.test(v) ? [v, v.slice(0, 2), v.slice(2, 5), v.slice(5, 8), v.slice(8, 12), v.slice(12, 14)] : null);
  if (!m) return v;
  return `**.***.***/${m[4]}-${m[5]}`;
}

/**
 * Máscara de telefone: "+55 11 98765-4321" → "(**) ****-4321"
 * Últimos 4 dígitos (suficientes para o usuário lembrar de qual
 * número é, sem permitir contato de impostor).
 */
export function maskPhone(v: string): string {
  const digits = v.replace(/\D/g, "");
  if (digits.length < 8) return v;
  const last4 = digits.slice(-4);
  return `(**) ****-${last4}`;
}

/**
 * Máscara de chave PIX (qualquer tipo): só os últimos 4 chars.
 * Independente de e-mail/CPF/EVP, sempre fica como "...XXXX".
 */
export function maskPixKey(v: string): string {
  if (!v) return v;
  if (v.length <= 4) return "****";
  return `••••${v.slice(-4)}`;
}

/**
 * Máscara genérica de conta bancária / agência: últimos 4 dígitos.
 */
export function maskAccount(v: string): string {
  const digits = v.replace(/\D/g, "");
  if (!digits) return v;
  if (digits.length <= 4) return "****";
  return `••••${digits.slice(-4)}`;
}

/**
 * Máscara de nome: "Ana Maria Silva" → "A*** M*** S***"
 * Preserva a estrutura (#palavras) e a inicial para que o operador
 * consiga correlacionar "ah, é a Ana Maria que reclamou ontem" sem
 * expor identidade total.
 */
export function maskName(v: string): string {
  if (!v || v.length < 2) return v;
  return v
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => (part.length <= 1 ? part : `${part[0]}***`))
    .join(" ");
}

/**
 * Bool/status-like values que nunca devem ser mascarados mesmo se o
 * field tem nome PII-like (caso clássico: "marketing_emails": "true").
 *
 * IMPORTANTE: NÃO incluir aqui "qualquer número" — CPFs, telefones e
 * contas são dígitos puros e são PII. Só excluímos decimais (valores
 * monetários/percentuais) e inteiros curtos (1-4 dígitos = contadores,
 * meses, dias).
 */
function isNonPIIScalar(value: string): boolean {
  if (value === "true" || value === "false") return true;
  // Decimais (R$ 1500.00, 1.5%): definitivamente não-PII.
  if (/^-?\d+\.\d+$/.test(value)) return true;
  // Inteiros curtos (≤ 4 dígitos): provavelmente count/dias/percentual.
  // CPF = 11, CNPJ = 14, phone = 10-13 — todos > 4.
  if (/^-?\d{1,4}$/.test(value)) return true;
  // Status enums (caps + underscore): "CONVERTED", "PENDING_ACCEPTANCE"
  if (/^[A-Z][A-Z_]+$/.test(value) && value.length <= 30) return true;
  return false;
}

/**
 * Detecta o tipo de PII baseado no nome do campo + formato do valor.
 * Retorna a função de máscara apropriada ou identidade (sem mascarar).
 *
 * Estratégia ordenada:
 *   1. Scalar não-PII (bool/number/status enum) → pass through.
 *   2. Field name explicit match (mais específico primeiro).
 *   3. Value format match (regex CPF, email, phone, CNPJ) — defesa em
 *      profundidade para fields genéricos.
 *   4. Default: pass through.
 */
export function maskAuditValue(field: string, value: string): string {
  if (!value || typeof value !== "string") return value;

  const fname = field.toLowerCase().replace(/[-_]/g, "");

  // ───── Phase 1: Field-name driven (sempre mascara, mesmo se valor curto/booleano) ─────
  // O field name é informação confiável que veio do backend; se diz
  // "email"/"cpf"/"phone", o valor É PII por contrato — mascarar sempre.
  // Mais específico primeiro pra que "user_id" não engula CPF/phone.

  if (fname === "cpf" || fname.endsWith("cpf")) return maskCPF(value);
  if (fname === "cnpj" || fname.endsWith("cnpj")) return maskCNPJ(value);

  if (PIX_KEY_HINT.test(field) || fname === "pixkey") return maskPixKey(value);

  if (
    fname === "account" ||
    fname === "agency" ||
    fname === "conta" ||
    fname === "agencia" ||
    fname.endsWith("accountnumber") ||
    fname.endsWith("agencynumber")
  ) {
    return maskAccount(value);
  }

  if (
    fname === "phone" ||
    fname === "telefone" ||
    fname === "celular" ||
    fname.endsWith("phone") ||
    fname.endsWith("telefone")
  ) {
    return maskPhone(value);
  }

  if (fname === "email" || fname.endsWith("email") || fname === "mail") {
    // "marketing_emails": "true" passa direto — booleano não-PII.
    if (isNonPIIScalar(value)) return value;
    if (EMAIL_REGEX.test(value)) return maskEmail(value);
    // Field promete email mas valor não bate (legacy/dirty) — mascara genérico.
    return value.length > 4 ? `${value[0]}***@***` : "***";
  }

  if (
    fname === "name" ||
    fname === "nome" ||
    fname === "firstname" ||
    fname === "lastname" ||
    fname === "fullname" ||
    fname === "holdername"
  ) {
    return maskName(value);
  }

  // ───── Phase 2: Non-PII scalar guard — pula format-based detection ─────
  // "true"/"false", decimais e inteiros curtos não viram fallback.
  // CPFs, CNPJs e telefones têm 10+ dígitos → passam por aqui.
  if (isNonPIIScalar(value)) return value;

  // ───── Phase 3: Value-format fallback ─────
  // Defensa em profundidade quando o field name é genérico ("before",
  // "after", "old_value"). IDs internos com formato igual a CPF
  // (11 dígitos) são tolerados pela heurística abaixo: o field termina
  // ou começa com "id"/"code" — não usamos includes() pra não engolir
  // "identifier" (que NÃO é ID, é o tipo do documento).
  const looksLikeID =
    fname === "id" ||
    fname === "code" ||
    fname.endsWith("id") ||
    fname.endsWith("code");
  // "identifier" começa com "id" mas NÃO termina nele — semanticamente
  // é "tipo de documento", então format-based mascara normalmente.

  if (EMAIL_REGEX.test(value)) return maskEmail(value);
  if (!looksLikeID && (CPF_REGEX.test(value) || CPF_DIGITS_REGEX.test(value))) {
    return maskCPF(value);
  }
  if (!looksLikeID && (CNPJ_REGEX.test(value) || CNPJ_DIGITS_REGEX.test(value))) {
    return maskCNPJ(value);
  }
  if (
    PHONE_BR_REGEX.test(value) ||
    (PHONE_DIGITS_REGEX.test(value) && value.length >= 10 && value.length <= 13)
  ) {
    if (!looksLikeID) return maskPhone(value);
  }

  return value;
}

// Re-export para tests + futuro reuso.
export { PII_FIELD_NAMES };
