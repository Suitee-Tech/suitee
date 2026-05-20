# Política de Privacidade — Suitee

**Versão 1.0** · Vigente a partir de 19 de maio de 2026.

Esta Política descreve como a **Suitee** (plataforma imobiliária operada pela CUTIA Tech LTDA) coleta, usa, compartilha e protege seus dados pessoais. Está alinhada à Lei Geral de Proteção de Dados (Lei nº 13.709/2018, "LGPD").

Ao usar a Suitee, você confirma que leu, entendeu e concorda com esta Política. Caso não concorde, recomendamos que não use o serviço.

## 1. Quem somos

A **Suitee** é uma plataforma SaaS para imobiliárias, corretores autônomos, proprietários, inquilinos e compradores gerenciarem leads, contratos, repasses, cobranças, vistorias e comunicações de aluguel e venda.

- **Controlador**: CUTIA Tech LTDA, CNPJ XX.XXX.XXX/0001-XX.
- **Encarregado de Dados (DPO)**: `privacidade@suitee.com.br`.

## 2. Quais dados coletamos

### 2.1 Dados que você fornece
- **Identificação**: nome, e-mail, telefone, CPF/CNPJ.
- **Cadastro de imóvel**: endereço, características, valor, fotos.
- **Bancários (opcional)**: chave PIX, banco/agência/conta para recebimento de repasses.
- **Conteúdo**: mensagens, comentários, anexos em tickets.

### 2.2 Dados que coletamos automaticamente
- **Acesso**: IP, data e hora de login, navegador, sistema operacional.
- **Uso**: páginas visitadas, ações realizadas (cliques, buscas, filtros).
- **Cookies essenciais**: sessão de autenticação, preferências de exibição. Não usamos cookies de terceiros para publicidade.

### 2.3 Dados de terceiros
- **Receita Federal** (validação de CPF/CNPJ).
- **Provedores de assinatura digital** (Clicksign) — apenas o necessário para gerar/coletar assinaturas.
- **Provedor de pagamento** — apenas o necessário para processar cobranças.

## 3. Como usamos seus dados

| Finalidade | Base legal (LGPD Art. 7) |
|---|---|
| Operar a plataforma (cadastro, contratos, cobranças) | Execução de contrato (Art. 7, V) |
| Comunicar mudanças, lembretes, suporte | Legítimo interesse (Art. 7, IX) |
| Cumprir obrigações legais (DIMOB, Informe IR, fiscalização) | Cumprimento de obrigação legal (Art. 7, II) |
| Marketing (newsletter, ofertas) | Consentimento (Art. 7, I) — opt-in explícito |
| Auditoria de segurança e prevenção a fraude | Legítimo interesse (Art. 7, IX) |

## 4. Com quem compartilhamos

- **Imobiliárias parceiras** que você contratou (visíveis para você na plataforma).
- **Fornecedores essenciais**: hospedagem (Supabase / AWS), assinatura digital (Clicksign), envio de e-mail/SMS/WhatsApp (Resend, Zenvia, Meta Cloud API). Cada um sob contrato de confidencialidade e DPA (Data Processing Agreement).
- **Autoridades públicas** quando exigido por lei (Receita, Polícia, decisão judicial).

**Nunca vendemos seus dados a terceiros.**

## 5. Por quanto tempo guardamos

| Tipo de dado | Retenção |
|---|---|
| Cadastro ativo (enquanto sua conta existir) | Indefinido |
| Cadastro após exclusão da conta (LGPD Art. 18) | Anonimizado imediatamente; FKs preservadas para histórico de negócio |
| Contratos assinados, recibos, NFS-e | 5 anos após o fim do contrato (Receita) |
| Audit logs (incidentes, fraude) | 5 anos |
| Logs de acesso / IPs | 6 meses |
| Backups (sem identificação direta) | 12 meses |

## 6. Seus direitos (LGPD Art. 18)

Você pode, a qualquer momento, exercer os direitos abaixo via Portal → **Meu Perfil**:

- **Acesso aos seus dados** — botão *"Baixar meus dados (JSON)"* devolve tudo que mantemos sobre você.
- **Correção** — edite seus dados de cadastro diretamente no Portal.
- **Anonimização** — botão *"Excluir minha conta"* anonimiza PII em todos os sistemas (irreversível).
- **Revogação de consentimento** — toggles de marketing podem ser revogados a qualquer momento; não afeta comunicações operacionais.
- **Portabilidade** — o JSON exportado segue formato aberto, legível por máquina.

Para questões não atendidas pelos botões acima, fale com nosso DPO: `privacidade@suitee.com.br`. Resposta em até 15 dias corridos (Art. 18 §3º).

## 7. Segurança

- Senhas armazenadas com hash bcrypt + salt único por usuário.
- Comunicação TLS 1.3 (HTTPS) em todas as rotas.
- Banco com criptografia em repouso (Supabase / AWS RDS).
- Row-Level Security (RLS) garante isolamento entre tenants.
- Auditoria append-only de mudanças sensíveis (banking, contratos, exclusão).
- 2FA disponível em **Meu Perfil → Preferências**.

Em caso de incidente envolvendo seus dados, comunicaremos você em até 72h (Art. 48).

## 8. Cookies

Usamos **cookies essenciais** para manter sua sessão e preferências (idioma, tema). Nenhum cookie de rastreamento publicitário é setado.

## 9. Transferência internacional

Provedores de hospedagem e infraestrutura (Supabase, AWS) operam servidores nos EUA e UE. Esses países têm **nível adequado de proteção** segundo a ANPD para esses provedores específicos (cláusulas contratuais padrão + certificações ISO 27001/SOC 2). Sua autorização para essa transferência se dá pela aceitação desta Política.

## 10. Mudanças nesta Política

Esta Política pode ser atualizada. Quando houver mudança material, você receberá:

1. Notificação por e-mail.
2. Modal de re-aceite no próximo login (`TermsVersion` incrementada).
3. Histórico das versões anteriores disponível mediante solicitação ao DPO.

## 11. Contato

- **DPO**: `privacidade@suitee.com.br`
- **Suporte geral**: `suporte@suitee.com.br`
- **Endereço**: [a preencher quando registrado oficialmente]

---

*Esta Política foi escrita em linguagem clara, conforme orientação da ANPD. Em caso de dúvida sobre algum trecho, abra um chamado no Portal ou escreva pro DPO.*
