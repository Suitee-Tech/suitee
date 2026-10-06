# language: pt
Funcionalidade: Assinatura da plataforma com AbacatePay em beta
  Como administrador da imobiliária
  Quero contratar e gerenciar planos com dados confirmados pelo provedor
  Para acompanhar meus pagamentos e minha capacidade

  Cenário: Catálogo canônico
    Dado que consulto a assinatura
    Então Starter mensal custa R$ 497,00
    E Pro mensal custa R$ 987,00
    E Starter anual cobra R$ 4.771,20 por ano
    E Pro anual cobra R$ 9.475,20 por ano
    E cada plano pago oferece 15 dias grátis antes da primeira cobrança
    E o período de teste é concedido uma única vez por imobiliária
    E Enterprise exige proposta comercial

  Cenário: Período de teste
    Dado que ainda não usei o período de teste
    Quando o pagamento é autorizado no checkout
    Então o provedor confirma a assinatura em teste sem cobrar nada
    E a página mostra os dias restantes e a data da primeira cobrança
    E a primeira cobrança exibida segue o catálogo atual, não o preço do dia em que o teste começou
    E nenhum pagamento é registrado enquanto o teste durar
    E o plano pode ser alterado antes da primeira cobrança
    E a primeira cobrança confirmada ativa a assinatura

  Cenário: Teste não se repete
    Dado que já usei o período de teste
    Quando faço um novo checkout, inclusive trocando o cartão
    Então o novo checkout não concede outros 15 dias
    E os dias que ainda restam do meu teste continuam valendo
    E a contratação é cobrada na hora quando não resta nenhum dia
    E a página diz o que será cobrado em vez de prometer teste grátis

  Cenário: Indicador de plano no menu lateral
    Dado que estou no menu da área administrativa
    Quando o meu plano está em dia
    Então o indicador mostra o plano ativo e o que ele libera, não uma nova venda do mesmo plano
    E quando há um plano acima, o indicador aponta o upgrade
    E em período de teste o indicador mostra quantos dias restam
    E com pagamento pendente o indicador pede a regularização
    E sem plano o indicador leva para a assinatura

  Cenário: Convite para assinar
    Dado que não tenho assinatura
    Então o botão do plano convida a começar os 15 dias grátis
    E o convite não cita o nome do provedor de pagamento
    E o preço, o ciclo e o que o plano libera aparecem no cartão

  Cenário: Incentivo ao upgrade
    Dado que uso pelo menos 80% de um recurso do plano
    Então a página sugere o próximo plano com os novos limites
    E posso confirmar o upgrade sem sair da página
    E os benefícios são liberados imediatamente para todos os membros da empresa
    E o plano atual continua sendo cobrado até a próxima renovação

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
    Quando confirmo um upgrade no meio do período atual
    Então os benefícios do novo plano são liberados imediatamente para todos os membros da empresa
    E o novo valor é cobrado a partir da próxima renovação
    E posso desfazer o upgrade antes da renovação
    E mudanças para um plano abaixo do uso atual são recusadas no servidor

  Cenário: Falha e cancelamento
    Quando a cobrança recorrente falha
    Então a assinatura mostra pagamento pendente
    E o provedor realiza as retentativas configuradas
    Quando o administrador pede para cancelar a renovação
    Então vejo o que muda, incluindo até quando mantenho o acesso
    E vejo que nada é apagado
    E escolho um motivo entre as opções oferecidas
    E recebo a oferta de um plano menor que ainda cobre meu uso
    Quando confirmo o cancelamento
    Então novas cobranças são interrompidas
    E o motivo fica registrado na assinatura
    E o período pago permanece registrado até seu fim
    E posso voltar a assinar antes do fim do período pago
    E a cobrança da nova assinatura só começa quando esse período terminar

  Cenário: Segurança e permissões
    Dado que a página exige module:admin
    Então somente quem possui settings:manage_general pode contratar ou cancelar
    E o tenant vem da autenticação
    E a API Supabase não permite ao usuário forjar pagamentos ou estado da assinatura
    E webhooks exigem secret, HMAC válido e o ambiente correto

  Cenário: Downgrade
    Dado que tenho um plano ativo
    Quando peço um plano menor
    Então vejo quanto cada limite encolhe e o que eu uso hoje
    E vejo o que deixa de estar incluído
    E sou avisado quando o meu uso não cabe no plano escolhido
    E a mudança só vale na próxima renovação
    E posso desfazer a alteração agendada enquanto ela não valer

  Cenário: Forma de pagamento
    Dado que tenho assinatura
    Então vejo o cartão usado nas cobranças, com bandeira e final
    E vejo a data e o valor da próxima cobrança
    E posso trocar o cartão durante o teste e durante um período já pago
    E a cobrança no cartão novo é adiada para o fim do que eu já tenho
    Quando a cobrança falha
    Então posso cadastrar um cartão novo sem perder a assinatura
    Quando escolho outro cartão
    Então uma nova assinatura é criada e a anterior é encerrada
    E nenhuma cobrança acontece no período de teste

  Cenário: Momento de boas-vindas
    Dado que volto do pagamento confirmado
    Então vejo um destaque de que o plano foi liberado
    E vejo os recursos que passei a ter
    E o aviso desaparece quando começo a usar

  Cenário: Dados e falhas visíveis
    Então o consumo considera todos os leads e imóveis não excluídos e membros ativos
    E o histórico mostra até 100 pagamentos confirmados
    E cada pagamento confirmado tem comprovante em PDF emitido pela plataforma
    E o comprovante de outra imobiliária não é acessível
    E erros de consulta oferecem atualização
    E a página de beta identifica pagamentos de sandbox
