# lang: pt-BR

Funcionalidade: Jornada E2E — Portal Cliente Completo (do convite à operação)
Como locatário em onboarding no Portal Cliente
Quero aceitar convite, autenticar via OTP, acompanhar minha transação e pagar
Para validar a experiência de cliente final do começo ao fim

Contexto: Personagens
Dado que "Gabriela Lima" foi convidada para o Portal pela "Imobiliária Lar Bom"
E recebeu link de convite em "gabriela@example.com"
E o deal dela está em estágio "PROPOSAL" na esteira

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — JORNADA COMPLETA DO CLIENTE
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-portal @auth @portal @contratos @financeiro
@cliente
Cenário: Cliente acessa Portal, assina contrato e paga primeira parcela

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Receber convite por email
  # ──────────────────────────────────────────────────────────────────────
  Dado que Gabriela recebeu email com link "/invite?token={token}"
  Quando clica no link
  E o `getInvitation(token)` carrega os dados
  Então vejo o título "Você foi convidado!"
  E como `is_registered = false`, vejo o subtítulo "Crie sua conta para acessar como Cliente."

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: Aceitar convite criando senha
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela preenche:
    | campo            | valor                   |
    | Nome             | Gabriela                |
    | Sobrenome        | Lima                    |
    | Crie uma Senha   | (senha válida)          |
  E clica em "Criar conta e Acessar"
  Então `acceptPublicInvitation(token, payload)` é chamado
  E `setAccessToken(data.access_token)` salva o token
  E `window.location.href = '/'` recarrega o app

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Detecção de cliente → redirect ao Portal
  # ──────────────────────────────────────────────────────────────────────
  Dado que Gabriela tem `functional_role = "cliente"`
  Quando o app recarrega
  Então o `ProtectedRoute` redireciona para "/portal/login"
  E Gabriela vê a tela de login do Portal

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Login no Portal via OTP
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela seleciona método "E-mail" e digita "gabriela@example.com"
  E clica em "Enviar Código"
  Então `POST /auth/otp/request` é chamado
  E vejo o toast "Código enviado via e-mail para gabriela@example.com"
  Quando ela digita o código OTP de 8 dígitos recebido
  E o submit auto-dispara após o 8º dígito
  E `POST /auth/otp/verify` retorna sucesso
  Então vejo o toast "Identidade verificada com sucesso!"
  E sou redirecionada para "/portal" (dashboard)

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: Dashboard do Portal
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela visualiza o dashboard
  Então vejo a saudação "Olá Gabriela, seu novo lar está quase pronto."
  E vejo o `DealStageStepper` em 5 estágios com PROPOSAL ativo
  E vejo o card do imóvel com badge "Em andamento" (dot verde)
  E vejo o badge de papel "Inquilino"
  E vejo o lembrete "Proposta disponível para análise"
  E vejo o botão primário "Ver proposta" (label dinâmico do estágio)

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Aceitar a proposta no detalhe do deal
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela clica em "Ver proposta" → navega para "/portal/deals/{id}"
  Então vejo o card "Proposta Atual" com valor R$ 3.500/mês + status "SENT"
  E vejo os botões "Aceitar" e "Contraproposta"
  Quando clica em "Aceitar"
  Então `portalService.acceptProposal(dealId, proposalId)` é chamado
  E vejo o toast "Proposta aceita! A imobiliária será notificada."
  E o estágio do deal passa para "ANALYSIS"
  E o evento `proposal_update` é disparado

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Upload de documentos para análise
  # ──────────────────────────────────────────────────────────────────────
  Dado que o deal está em "ANALYSIS"
  Então o checklist mostra itens pending por categoria
  Quando Gabriela faz upload de:
    | item                              | categoria |
    | RG.pdf                            | pessoal   |
    | comprovante_de_renda.pdf          | financeiro|
    | comprovante_de_residencia.pdf     | pessoal   |
  Para cada item, `portalService.uploadChecklistItem(dealId, itemId, file)` é chamado
  E vejo o toast "Documento enviado com sucesso!"
  E o status do item passa para "uploaded"
  Quando o operador aprova cada documento (do lado admin)
  Então os itens ficam "approved" (verde)
  E o estágio do deal avança para "CONTRACT"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 8: Assinatura do contrato via Clicksign
  # ──────────────────────────────────────────────────────────────────────
  Dado que o estágio do deal é "CONTRACT"
  E o `signerKey` está disponível para Gabriela
  Então o `ClicksignWidget` é renderizado no `ClientSignaturePanel`
  Quando Gabriela completa o fluxo de assinatura via Clicksign
  Então o evento `signature_update` é disparado via WebSocket
  E o `ClicksignWidget` é re-renderizado via `signatureRealtimeNonce`
  E vejo o toast "Assinatura registrada! Aguardando os demais signatários."

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 9: Contrato totalmente assinado
  # ──────────────────────────────────────────────────────────────────────
  Quando Fábio (proprietário) também assina
  E Carla (testemunha) também assina
  Então o status do envelope vira "FINISHED"
  E o contrato vira "SIGNED" → "ACTIVE"
  E Gabriela vê "Sua assinatura foi registrada. O contrato foi finalizado."
  E vejo o link "Baixar contrato assinado"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 10: Primeira parcela disponível para pagamento
  # ──────────────────────────────────────────────────────────────────────
  Dado que parcelas foram geradas pelo admin
  Quando Gabriela acessa "/portal/finance"
  Então vejo o card "Próximo vencimento" com:
    | bloco       | conteudo                                 |
    | título      | Próximo vencimento                       |
    | amount      | R$ 3.500,00 (36px bold)                  |
    | due_date    | "Vence em 7 dias — 05/06/2026"           |
    | botões      | "Pagar via PIX" + "Ver boleto"            |

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 11: Pagar via PIX
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela clica em "Pagar via PIX"
  Então `openPayment(payment_url)` abre nova aba com QR Code Pix
  E após pagamento, o webhook do banco confirma
  E `chargeService.markPaid()` é executado
  E a cobrança vira "PAID"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 12: Cliente acompanha histórico
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela acessa "/portal/finance" e clica no filtro "Pagos"
  Então vejo a parcela paga com badge verde
  E vejo a próxima parcela como "Em aberto"
  E posso baixar 2ª via via botão "2ª via"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 13: Abrir chamado pelo portal
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela precisa de manutenção (chuveiro quebrado)
  E acessa "/portal/chamados" aba "Manutenção"
  E preenche formulário + 2 fotos
  Então o ticket é criado e vejo "Solicitação de manutenção enviada!"
  E Diego (operações) é notificado e a Jornada 06 começa

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 14: Conversar com a imobiliária
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela acessa "/portal/mensagens"
  Então vejo os canais vinculados ao contrato
  Quando digita "Posso falar com a Carla?" no canal de suporte
  Então a mensagem é entregue com status "Enviando..." → "Entregue"
  E Carla recebe em "/mensagens"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 15: Atualizar perfil
  # ──────────────────────────────────────────────────────────────────────
  Quando Gabriela acessa "/portal/perfil" e clica em "Editar dados"
  E altera o telefone para "(11) 91234-5678"
  E clica em "Salvar"
  Então `PATCH /auth/me` é chamado
  E vejo o toast "Perfil atualizado!"

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — CLIENTE JÁ REGISTRADO RECEBE NOVO CONVITE
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-portal @variacao @ja-registrado
Cenário: Variante — Gabriela já tem conta e é convidada para 2ª locação
  Dado que Gabriela já tem conta (`is_registered = true`)
  Quando acessa link de novo convite "/invite?token={token2}"
  Então vejo o subtítulo "Aceite o convite para acessar a empresa como Cliente."
  E vejo apenas o campo "Sua Senha"
  Quando digita a senha existente
  Então `acceptPublicInvitation` valida e adiciona vínculo
  E ao logar via OTP, vejo agora 2 deals/contratos via `DealSwitcher`

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — CONTRAPROPOSTA EM VEZ DE ACEITAR
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-portal @variacao @contraproposta
Cenário: Variante — Gabriela envia contraproposta antes de aceitar
  Dado que o deal está em "PROPOSAL"
  Quando Gabriela clica em "Contraproposta" no detalhe do deal
  Então abre dialog com campos "Valor da contraproposta" (R$ 0,00 placeholder) e "Motivo/contraproposta"
  Quando preenche valor R$ 3.200 + motivo "Aluguel um pouco alto para a região"
  E submete
  Então `portalService.rejectProposal(dealId, proposalId, reason, counterValue)` é chamado
  E vejo o toast "Contraproposta enviada com sucesso."
  E o status da proposta muda para "COUNTER_OFFER"

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — DOCUMENTO REJEITADO PELO ADMIN
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-portal @variacao @documento-rejeitado
Cenário: Variante — operador rejeita documento e cliente reenvia
  Dado que Gabriela fez upload de comprovante de renda
  Quando o operador rejeita com motivo "Comprovante muito antigo (>3 meses)"
  Então o item volta para status "rejected"
  E Gabriela vê "Recusado: Comprovante muito antigo (>3 meses)"
  Quando faz novo upload com comprovante recente
  Então o item volta para "uploaded" e segue para revisão
