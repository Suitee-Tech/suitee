/**
 * Constantes LGPD compartilhadas entre admin e portal. Issue #477.
 *
 * Quando atualizar a Política de Privacidade (toka/public/legal/
 * politica-privacidade.md), incrementar CURRENT_TERMS_VERSION aqui.
 * O TermsAcceptanceModal vai detectar o mismatch entre o que está
 * salvo em UserPreferences.Consent.TermsVersion e este valor, e
 * forçar re-aceite no próximo login do usuário.
 *
 * Convenção: SemVer-like simples (1.0, 1.1, 2.0). Major bump quando
 * mudanças materiais (escopo de coleta, finalidades, retenção);
 * minor bump pra correções de redação.
 */
export const CURRENT_TERMS_VERSION = "1.0";

/**
 * URL pública (servida pelo Vite/CDN) do markdown da política.
 * O PrivacyPage faz fetch dessa URL e renderiza. Mantemos como
 * arquivo markdown estático em vez de inline TSX porque:
 *   - Texto longo seria desconfortável em TSX (escape de chaves,
 *     diff polui PRs futuros de produto).
 *   - SEO / linkagem direta — outros sites podem linkar /legal/...
 *   - Versões antigas podem ser preservadas por nome de arquivo
 *     (politica-privacidade-v1.md, etc.) sem precisar de feature
 *     flag no código.
 */
export const PRIVACY_POLICY_URL = "/legal/politica-privacidade.md";

/**
 * Resumo curto exibido no modal de aceite (acima do botão "Li e
 * concordo"). Não substitui a Política — é só um TL;DR pra usuário
 * entender o que está aceitando antes de clicar.
 *
 * Atualizar junto com a versão sempre que mudar conteúdo material.
 */
export const TERMS_SUMMARY = [
  "Coletamos dados estritamente necessários para operar a plataforma.",
  "Nunca vendemos seus dados a terceiros.",
  "Você pode baixar tudo que temos sobre você ou excluir sua conta a qualquer momento (LGPD Art. 9 e 18).",
  "Marketing é opt-in explícito — você escolhe por canal (e-mail, SMS, WhatsApp).",
  "Audit trail de 5 anos para incidentes e fraude.",
];
