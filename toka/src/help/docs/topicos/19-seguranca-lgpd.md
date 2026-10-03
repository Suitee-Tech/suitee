---
title: Privacidade e LGPD
summary: Privacidade, exclusão e exportação de dados (LGPD).
tags: [lgpd, privacidade, exclusão, exportação, consentimento]
roles: [admin, gestor, operacoes, auditor]
---

# Privacidade e LGPD

## O que é

A Suitee trata dados pessoais de clientes, inquilinos, proprietários e da
equipe. Este tópico resume os fluxos de privacidade: consentimento de
marketing, exportação de dados do titular e pedidos de exclusão, conforme a
LGPD.

## Onde fica

- **Titular (portal)**: card **Privacidade — Lei Geral de Proteção de Dados**
  em `/portal/perfil`, com o botão **Baixar meus dados (JSON)**.
- **Operador**: pedidos chegam por e-mail (`lgpd@suitee.com.br`) ou como
  chamados; a trilha fica em **Administração → Audit Trail**.

## Consentimento de marketing

- O titular controla a autorização de receber comunicações de marketing nas
  preferências do perfil do portal.
- A imobiliária só deve enviar campanhas para quem consentiu; a revogação vale
  a partir do momento em que é registrada.

## Exportação de dados do titular

1. O titular abre `/portal/perfil` e clica em **Baixar meus dados (JSON)**.
2. O arquivo é gerado na hora, com os dados pessoais e o histórico que a
   plataforma mantém sobre ele.
3. Se o pedido chegar por e-mail ou chamado, o operador orienta o titular a
   usar esse botão ou gera o relatório equivalente e envia no prazo.

## Passo a passo: atender um pedido de exclusão

1. Receba o pedido por canal validado: formulário do portal ou e-mail
   `lgpd@suitee.com.br`.
2. Confirme a identidade do titular antes de qualquer ação.
3. Valide com o responsável legal se o pedido se enquadra no direito de
   eliminação — em contratos vigentes, parte dos dados pode ter que
   permanecer.
4. Execute a exclusão (anonimização) dos dados pessoais do titular na
   plataforma.
5. Verifique que os dados pessoais foram removidos nas áreas afetadas
   (conta, CRM e comunicação).
6. Responda ao titular confirmando a ação.

## Prazos e trilha de auditoria

- **Prazo**: confirme a ação ao titular em até **15 dias úteis**.
- **Trilha**: cada pedido gera registros no Audit Trail — recebimento e
  conclusão — com número do chamado e data, para auditoria.
- **O que permanece**: contratos assinados e registros fiscais são retidos por
  obrigação legal (mínimo de 5 anos), com os dados pessoais anonimizados.

## Dicas

- Nunca exclua dados com base apenas em ticket genérico: confirme a
  identidade do titular primeiro.
- Dados sensíveis aparecem mascarados no Audit Trail e nas exportações.
- Em caso de dúvida, registre o pedido e consulte o responsável legal antes de
  executar.

## Perfis e permissões

| Perfil | O que pode |
|---|---|
| `admin`, `gestor` | Acompanhar pedidos de privacidade e a trilha de auditoria. |
| `operacoes` | Receber e executar pedidos de exportação e exclusão. |
| `auditor` | Conferir a trilha e as evidências do atendimento. |
| `cliente`, `parceiro` | Exportar os próprios dados e revogar consentimento no portal. |

## Veja também

- [Portal do Cliente](./18-portal-cliente.md)
- [Equipe, Permissões e Auditoria](./15-equipe.md)
- [Perguntas frequentes](./20-faq.md)
