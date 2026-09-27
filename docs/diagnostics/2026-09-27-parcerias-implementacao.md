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
- Negócios antigos sem termos registrados continuam usando a consulta financeira legada. Não foi fabricado histórico nem feita reconciliação retroativa. A preservação independente do acordo vigente vale para negócios criados com `partnership_snapshot`.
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
