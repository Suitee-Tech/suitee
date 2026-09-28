# Implementação do fluxo de parcerias

Implementação local de 27/09/2026 do [plano de revisão](2026-09-27-parcerias-compartilhamento.md). O diagnóstico original e seus probes foram preservados como evidência histórica; os novos testes de regressão verificam o comportamento corrigido.

## Comportamento implementado

| Área | Resultado |
|---|---|
| Consentimento | Cada empresa altera somente as concessões dos próprios dados. Contatos de proprietários e de leads têm consentimentos separados. |
| Convite | Empresa diferente e ativa, bloqueio de duplicidade nos dois sentidos, identidade mínima da contraparte e revisão dos termos antes de aceitar. |
| Permissões | As duas rotas de portfólio exigem `shared_content:read`. Operar exige `shared_content:operate`, concessão do proprietário e autorização do item. |
| Elegibilidade | Imóveis precisam de opt-in, ausência de exclusividade e compatibilidade com tipos/regiões. Leads precisam de opt-in. |
| Condições financeiras | Alterações geram proposta; somente a outra empresa aceita. A versão aceita continua em vigor enquanto há proposta pendente. |
| Concorrência | Um comando versionado grava acordo, histórico e outbox na mesma transação. Edição desatualizada retorna conflito; falha mantém os dados editados na tela. |
| Histórico | Registra usuário, empresa, versão, motivo e estados anterior/posterior. A atualização preserva registros de acesso acrescentados durante a edição. |
| Encerramento | Convite pode ser cancelado/recusado. Parceria pode ser suspensa/encerrada com motivo; deixa de disponibilizar novas leituras/operações. |
| Negócios | Criação revalida acordo e recursos com bloqueios de leitura dentro da transação. Novos negócios guardam os termos aceitos para não depender de alterações futuras. Esse registro é interno à persistência e não aparece nas respostas gerais da API de negócios. |
| Identidade e UX | Nomes vêm de projeção mínima do parceiro. A tela separa dados recebidos/concedidos, mostra contagens reais, erros recuperáveis, rótulos acessíveis e estados sem dados. |
| Atualização | Evento `partnership.changed` atualiza ambas as empresas; portfólio aberto é reconsultado e fechado quando a concessão é revogada. |
| Notificações | Links de convite/aceite usam `/parceiros?acordo=...&empresa=...`. A tela explica quando é necessário selecionar outra empresa. |

## Contrato de atualização

`PUT /api/v1/partnerships/:id/agreement`, protegido por `partnerships:write`:

```json
{
  "expected_version": 3,
  "action": "save",
  "grant": {
    "permissions": [{"scope": "shared_portfolio", "access_level": "view"}],
    "sharing_config": {
      "share_owner_contact": false,
      "share_lead_contact": false,
      "allow_co_brokering": true,
      "shared_property_types": ["house"],
      "shared_regions": ["Recife"]
    }
  }
}
```

Ações: `save`, `accept`, `reject`, `cancel`, `accept_financial`, `reject_financial`, `suspend`, `terminate`. A versão revisada é obrigatória, inclusive no aceite de convite/proposta. Os endpoints antigos de mutação retornam conflito e pedem atualização do cliente, evitando gravação parcial por clientes antigos.

## Compatibilidade e publicação

- Sem nova migração: concessões, versões, propostas e termos dos negócios usam os metadados JSON existentes; eventos usam a outbox existente.
- Acordos legados preservam as concessões existentes até a primeira alteração, que as fixa por direção. Consentimento antigo de proprietário **não** libera contato de lead.
- Divisões financeiras legadas como `60/40` são mantidas. Materializar valores padrão equivalentes não gera proposta financeira artificial.
- Negócios antigos de parceria sem termos registrados ficam **a apurar**, com conflito 409 na prévia. Não usam o acordo vigente como substituto do histórico. A conferência dos documentos originais e a reconciliação retroativa continuam sendo necessárias; nenhum histórico foi fabricado.
- Publicar `toca-core`, `toca-crm`, `toca-deal`, `toca-financial`, `toca-comm` e frontend em janela coordenada. Serviços antigos não interpretam concessões direcionais. Antes de liberar o tráfego, verificar o consumidor da outbox e a assinatura de `partnership.changed`.
- A deduplicação dos convites é garantida pelo bloqueio transacional por par de empresas no repositório; não foi criada restrição que altere duplicidades históricas preexistentes.

## Validação realizada

- Go: serviços/handlers/repositórios de core, serviços/repositórios de deal, CRM e financeiro, consumidores de comunicação, política compartilhada e eventos passaram.
- PostgreSQL local descartável: convites simultâneos opostos, conflito de versão, preservação do histórico concorrente e rollback de acordo quando a outbox falha.
- PostgreSQL local descartável: criação de negócio válida, recusa após revogação, mudança de versão financeira, exclusividade do imóvel e retirada do opt-in do lead.
- Regressão de serialização: termos financeiros preservados na criação/leitura/atualização do negócio e omitidos da resposta pública.
- PostgreSQL local descartável: termos aceitos resolvidos sem acordo vigente e recusa de empresa proprietária/destinatária incorreta.
- Frontend: 14 testes Vitest; 7 cenários Chromium isolados, cobrindo convite revisado, erro/conflito preservando edição, suspensão com motivo em 390/1440 px e confirmação de proposta financeira.
- TypeScript e build de produção aprovados. Bundle inicial: 345,0 KiB gzip, abaixo do limite de 400 KiB.
- Qualidade e design system sem aumento das violações legadas; fronteiras de módulos e classificação E2E aprovadas.
- Graphify executado em modo AST. O extrator avisa que 42 arquivos auxiliares não produziram nós; o HTML é omitido porque o grafo excede 5.000 nós. Esses avisos não são validação de comportamento da aplicação.
- Capturas da interface final: [celular](evidence/2026-09-27-parcerias/acordo-validado-390.png) e [desktop](evidence/2026-09-27-parcerias/acordo-validado-1440.png).

Os testes de navegador usam API simulada e não comprovam entrega real por RabbitMQ/WebSocket/e-mail. Não houve envio externo, deploy, alteração de dados da aplicação ou homologação com duas empresas reais. Os bancos de teste são descartáveis. Runtime frontend disponível: Node 26.3.1; versão fixada no projeto: 24.18.0.


## Complemento financeiro — 28/09/2026

- A origem financeira passa a ser o parceiro registrado no negócio. Leads de parceiros com imóveis locais usam o mesmo caminho de divisão e termos aceitos que imóveis compartilhados. A consulta valida a empresa do fechamento e os participantes do registro histórico.
- O assistente de cobrança reconhece essa origem e aguarda o fluxo de assinatura para materializar a divisão entre empresas. Recebimentos sem composição não inventam uma distribuição exclusivamente local para negócios de parceria.
- Taxa administrativa e taxa por negócio são valores fixos em reais. O acordo exige a escolha explícita entre `closing_pays_source` e `source_pays_closing`; alterações exigem aceite da contraparte. Nenhuma regra foi selecionada automaticamente para acordos existentes. As taxas são provisionadas uma vez por negócio na assinatura, separadas da comissão e dos valores do proprietário.
- A prévia mostra o sentido e o valor das taxas; os lançamentos identificam taxa administrativa, taxa por negócio e royalty. A categoria agregada foi nomeada “Parcerias”.
- As taxas usam obrigações e ordens vinculadas por identidade estável de acordo, negócio e tipo. Aprovação, baixa manual com comprovante e cancelamento seguem a transação e o controle de revisão existentes, atualizando também o registro da empresa recebedora. Isso não representa transferência bancária automática.
- A comissão entre empresas usa identidade por negócio/beneficiário e consulta os registros históricos, inclusive contratos anteriores do negócio. Reentregas e aditivos com os mesmos valores reutilizam o provisionamento. Valores divergentes ou duplicidades históricas impedem nova provisão até a reconciliação.
- Acordos antigos com taxas sem responsável e negócios de parceria sem termos aceitos registrados retornam estado de revisão, sem tratar uma pendência comercial como erro operacional passível de repetição.

### Evidência complementar

- Go: serviços, repositórios e handlers financeiros; serviços, handlers e domínio de parcerias do core; política compartilhada.
- Vitest: 42 testes em quatro arquivos, incluindo indicação de revisão, taxas a pagar/a receber, preservação dos valores do proprietário e classificação dos lançamentos.
- Chromium isolado: oito cenários de acordos, em telas de 390/1440 px, incluindo seleção obrigatória de quem paga as taxas.
- PostgreSQL descartável: origem por lead com imóvel local, isolamento por empresa, termos preservados após revogação e bloqueio dos negócios legados sem histórico.
- PostgreSQL descartável com repositórios reais: taxas nos dois sentidos, ordem da empresa pagadora e registro da recebedora, aprovação, baixa, cancelamento, reentrega de evento, aditivo e reutilização de comissão antiga sem `deal_id` no lançamento. O teste também injeta falha para verificar rollback da comissão e das taxas e rejeita aditivo de valor divergente.
- TypeScript, build de produção, orçamento de bundle, design system e fronteiras de módulos aprovados; qualidade sem aumento das 461 ocorrências legadas.

### Limites da conclusão

A validação acima é local. O teste SQL usa um banco descartável com role de serviço e não constitui auditoria das políticas RLS do ambiente de publicação. Os testes de interface usam API simulada; não comprovam o percurso real entre convite, CRM, criação do negócio, assinatura externa, RabbitMQ e liquidação bancária. Não houve publicação, assinatura externa nem movimentação real de dinheiro.

Os acordos históricos sem evidência continuam dependendo de conferência e reconciliação; esta entrega não cria uma importação automática do acordo atual para esses negócios. O ciclo de franquia com royalties percentuais e os relatórios consolidados de recebíveis da contraparte requerem homologação própria. As provas de idempotência deste complemento cobrem taxas fixas e comissão entre empresas.
