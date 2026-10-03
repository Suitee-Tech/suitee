# language: pt
Funcionalidade: Assinatura da plataforma com AbacatePay em beta
  Como administrador da imobiliária
  Quero contratar e gerenciar planos com dados confirmados pelo provedor
  Para acompanhar meus pagamentos e minha capacidade

  Cenário: Catálogo canônico
    Dado que consulto a assinatura
    Então Starter mensal custa R$ 497,00
    E Pro mensal custa R$ 2.297,00
    E Starter anual cobra R$ 4.771,20 por ano
    E Pro anual cobra R$ 22.051,20 por ano
    E Enterprise exige proposta comercial

  Cenário: Checkout pendente
    Quando confirmo o plano e o preço da cobrança
    Então um checkout de assinatura é criado no AbacatePay
    E a assinatura permanece pendente até a confirmação do pagamento
    E tentativas repetidas recuperam o mesmo checkout
    E uma resposta perdida pode ser recuperada ao atualizar

  Cenário: Ativação e renovação
    Quando recebo subscription.completed ou subscription.renewed autenticado
    Então o pagamento é registrado uma única vez
    E o plano e o período pago são atualizados atomicamente
    E uma reentrega não duplica o pagamento
    E eventos atrasados não reativam uma assinatura cancelada

  Cenário: Mudança de plano
    Dado que existe uma assinatura ativa
    Quando confirmo outro plano e ciclo
    Então a mudança é agendada para a próxima renovação
    E o plano atual permanece até o novo pagamento confirmado
    E mudanças para um plano abaixo do uso atual são recusadas no servidor

  Cenário: Falha e cancelamento
    Quando a cobrança recorrente falha
    Então a assinatura mostra pagamento pendente
    E o AbacatePay realiza as retentativas configuradas
    Quando o administrador confirma cancelar a renovação
    Então novas cobranças são interrompidas
    E o período pago permanece registrado até seu fim
    E uma nova contratação exige outro checkout após esse período

  Cenário: Segurança e permissões
    Dado que a página exige module:admin
    Então somente quem possui settings:manage_general pode contratar ou cancelar
    E o tenant vem da autenticação
    E a API Supabase não permite ao usuário forjar pagamentos ou estado da assinatura
    E webhooks exigem secret, HMAC válido e o ambiente correto

  Cenário: Dados e falhas visíveis
    Então o consumo considera todos os leads e imóveis não excluídos e membros ativos
    E o histórico mostra até 100 pagamentos confirmados com comprovantes disponíveis
    E erros de consulta oferecem atualização
    E a página de beta identifica pagamentos de sandbox
