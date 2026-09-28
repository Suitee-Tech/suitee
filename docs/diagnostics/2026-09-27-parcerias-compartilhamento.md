# Revisão do fluxo de parcerias e compartilhamento

> Implementação posterior: [alterações, validações e limites](2026-09-27-parcerias-implementacao.md). O restante deste documento descreve o diagnóstico anterior às correções.

Revisão de 27/09/2026 sobre o checkout local. Escopo: interface de parceiros, convite, aceite/recusa, acordo, portfólio, leads compartilhados, autorização de co-corretagem e notificações. Trata-se de diagnóstico: nenhuma regra de produção foi alterada nesta etapa.

## Resultado

O fluxo possui convite e aceite, seleção explícita de imóveis/leads para a rede e projeções de privacidade. Entretanto, o acordo não preserva a autonomia de cada empresa: o destinatário pode ampliar seu próprio acesso alterando regras bilaterais. Há também divergência entre autorização de leitura e de operação, aceite sem revisão dos termos, gravação parcial e falta de encerramento acessível.

## Fluxo encontrado

1. O administrador pesquisa uma empresa pelo CNPJ e envia um convite com regras financeiras e permissão de leitura do portfólio.
2. A parceria nasce `pending`. Apenas a empresa convidada pode aceitar ou recusar; o aceite muda para `active`.
3. Imóveis entram na rede quando `partnership_portfolio=true`, exceto captações exclusivas. Leads usam `partnership_shared=true`.
4. A leitura exige parceria ativa e escopo correspondente; a consulta de imóveis também aplica filtros de tipo e região. O retorno reduz localização e remove parte dos dados internos.
5. O cadastro do acordo mantém uma única configuração financeira, uma única configuração de compartilhamento e uma lista de permissões para ambas as empresas.
6. Criar um negócio com recurso externo passa por uma autorização própria em `toca-deal`.

## Achados prioritários

### P1-01 — O destinatário pode conceder acesso a si próprio

**Cenário:** A compartilha imóveis com B, mantendo proprietários ocultos e leads desabilitados. Um usuário de B com `partnerships:write` altera `share_owner_contact`, `allow_co_brokering` e `permissions`. A API só verifica se B participa do acordo e aplica imediatamente a configuração bilateral; não exige decisão de A.

**Efeito:** B pode ampliar o que recebe de A. No CRM, a mesma opção `share_owner_contact` controla também nome, telefone e e-mail de leads, apesar de a interface descrevê-la apenas como contato do proprietário. A autorização por item continua necessária para a listagem; esta falha não torna automaticamente todos os registros da empresa visíveis.

**Evidência:** [alteração das regras](/Users/macbookair/toca/toca-core/internal/services/partnership_service.go:225), [alteração das permissões](/Users/macbookair/toca/toca-core/internal/services/partnership_service.go:253), [uso da opção nos leads](/Users/macbookair/toca/toca-crm/internal/service/lead_service.go:939). Reprodução local confirma que B habilita a identidade do proprietário, leads/view e co-corretagem sem novo aceite.

**Correção:** concessões direcionais, identificando empresa proprietária e destinatária. Cada empresa altera somente o que concede. Separar contato de proprietários e contato de leads; mudanças contratuais bilaterais precisam de proposta versionada e aceite.

### P1-02 — A operação aceita recursos que a listagem não compartilharia

**Cenário:** um usuário autorizado a operar conteúdo compartilhado informa o ID de um imóvel ou lead da parceira. A autorização de co-corretagem consulta a empresa proprietária e a parceria, mas não verifica a autorização do item, exclusividade, tipo ou região.

**Efeito:** um ID conhecido pode ser usado na autorização de negócio mesmo que o recurso esteja fora do portfólio compartilhado. A falha é na autorização do recurso, não uma leitura anônima nem uma prova de acesso a qualquer empresa sem parceria.

**Evidência:** [autorização de imóvel](/Users/macbookair/toca/toca-deal/internal/services/deal_service.go:336), [autorização de lead](/Users/macbookair/toca/toca-deal/internal/services/deal_service.go:367), [consultas que retornam apenas o tenant](/Users/macbookair/toca/toca-deal/internal/repositories/cross_postgres.go:559). O teste sintético reproduz a aprovação na camada de autorização sem qualquer consulta à elegibilidade do recurso. Não foi criado negócio real.

**Correção:** usar a mesma política de elegibilidade em leitura e operação, validada no servidor com os dados atuais do recurso. Definir explicitamente o tratamento dos negócios já existentes após revogação.

### P1-03 — A rota individual ignora a permissão de leitura do usuário

`GET /partnerships/shared/properties` exige `shared_content:read`, mas `GET /partnerships/:id/shared-portfolio` exige apenas autenticação, participação da empresa e autorização do acordo.

**Efeito:** alguém da empresa participante, sem a permissão funcional de leitura, pode contornar a restrição usando o endpoint por acordo.

**Evidência:** [registro das rotas](/Users/macbookair/toca/toca-core/internal/handlers/router.go:134). Teste com o roteador real, principal de serviço autenticado sem privilégios root e todas as permissões desse papel desabilitadas: agregado retorna **403**, individual retorna **200**. Repositórios e credenciais do teste são sintéticos.

**Correção:** aplicar a permissão funcional em todas as entradas equivalentes e manter as verificações de acordo e empresa.

### P1-04 — Aceite sem identificação confiável e sem revisão dos termos

Os nomes dos parceiros são obtidos por `GET /companies/:id`. Esse endpoint, corretamente, só expõe o cadastro completo a membros da própria empresa; uma relação de parceria não concede esse vínculo. A interface cai em **“Empresa não identificada”**. Para convites recebidos, os cartões com “Gerenciar Acordo” são excluídos da listagem, e a área de convites exibe somente nome, tipo, localização, Aceitar e Recusar — sem divisão de comissão, taxas ou permissões.

**Evidência:** [enriquecimento da listagem](/Users/macbookair/toca/toka/src/shared/pages/Partners.tsx:111), [restrição da API de empresas](/Users/macbookair/toca/toca-auth/internal/service/company_service.go:114), [convites recebidos](/Users/macbookair/toca/toka/src/shared/pages/Partners.tsx:388). Reproduzido no Chromium em 390 e 1440 px com a resposta 404 prevista pelo contrato da API.

**Correção:** retornar uma projeção mínima da contraparte junto do acordo, sem abrir o cadastro privado da empresa. Exibir uma revisão da proposta antes do aceite, com origem, destinatário, escopos, dados expostos, regras financeiras e versão aceita.

### P1-05 — Regras financeiras podem mudar sem nova validação ou aceite

`UpdateFinancialConfig` verifica a participação, substitui a configuração e grava. Não chama a validação usada na criação. O DTO usa `binding` e os limites do domínio usam `validate`; o binding JSON não executa a validação de domínio. Qualquer participante com permissão de gestão pode também mudar unilateralmente os termos já aceitos.

**Evidência:** [serviço](/Users/macbookair/toca/toca-core/internal/services/partnership_service.go:195), [DTO](/Users/macbookair/toca/toca-core/internal/handlers/partnership_requests.go:15), [binding](/Users/macbookair/toca/pkg/validation/gin.go:12). Teste de serviço aceita royalty de 200%, taxa negativa e divisão de 80/80. Não foi gerado lançamento financeiro.

**Correção:** validar limites, base e soma em criação e atualização; manter a versão aceita enquanto uma alteração financeira aguarda aceite. Negócios devem referenciar a versão aplicável, em vez de herdar silenciosamente mudanças futuras.

### P2-06 — Salvar acordo pode aplicar só parte das mudanças

O botão faz três requisições sequenciais: financeiro, compartilhamento e permissões. Se a segunda falha, a primeira já respondeu sucesso; a interface mostra um erro genérico e não identifica a aplicação parcial.

**Evidência:** [sequência de gravação](/Users/macbookair/toca/toka/src/shared/components/PartnerModals.tsx:462). Reprodução no navegador com financeiro respondendo 200 e compartilhamento 503: permissões não são enviadas e o painel permanece aberto.

**Correção:** comando transacional de atualização/proposta com versão esperada. Uma falha não deve aplicar um subconjunto do acordo; um conflito concorrente deve pedir recarga/revisão.

### P2-07 — A gravação sobrescreve o registro de auditoria recém-inserido

Os três métodos de atualização carregam o acordo, executam `AddAuditLog` no banco e depois `Update` com o objeto anterior. `Update` substitui todo o JSON de metadados, que ainda não contém o novo registro. O histórico adicionado é removido.

**Evidência:** [serviço](/Users/macbookair/toca/toca-core/internal/services/partnership_service.go:240), [persistência do histórico](/Users/macbookair/toca/toca-core/internal/repositories/partnership_postgres.go:157). Reprodução com repositório simulado que copia objetos e reproduz a sequência de substituição do JSON; não é teste de persistência PostgreSQL nesta revisão.

**Correção:** alteração, histórico e evento na mesma transação; registrar usuário real, empresa, versão, valores anteriores e novos. A criação atualmente usa a empresa como `UserID`.

### P2-08 — Não há encerramento operacional da parceria

As rotas e o cliente oferecem criação, aceite, recusa e configuração. Recusar só funciona no estado pendente e apenas para o destinatário. Não há comando exposto para cancelar convite enviado, suspender ou encerrar parceria ativa. Remover permissões bilateralmente não resolve a revogação: a contraparte pode recolocá-las pelo problema P1-01.

**Evidência:** [rotas de ciclo de vida](/Users/macbookair/toca/toca-core/internal/handlers/router.go:129), [cliente da interface](/Users/macbookair/toca/toka/src/shared/services/partnership.service.ts:114).

**Correção:** estados e comandos explícitos para cancelamento, suspensão e encerramento, com confirmação, motivo, autoria e revogação imediata de novos acessos. Preservar o histórico e tratar separadamente os negócios em curso.

### P2-09 — Convites duplicados e para a própria empresa não são bloqueados

A criação não confere se as duas empresas são distintas, se o alvo existe/está ativo ou se já existe parceria pendente/ativa para o par. O serviço permite convite para si mesmo e repetição; o esquema versionado não define restrição de unicidade do par. Agregações deduplicam por ID do acordo, enquanto a co-corretagem seleciona apenas o acordo ativo mais recente, o que pode produzir resultados divergentes.

**Evidência:** [criação](/Users/macbookair/toca/toca-core/internal/services/partnership_service.go:50), [seleção de acordo na operação](/Users/macbookair/toca/toca-deal/internal/repositories/cross_postgres.go:591). Convite para si e repetição reproduzidos na camada de serviço; a inexistência de restrição foi verificada nas migrations locais, não no esquema de produção.

**Correção:** validar contraparte e unicidade bidirecional; idempotência e proteção contra convites simultâneos, além de um caminho claro para retomar relação encerrada.

### P2-10 — Notificações apontam para um caminho diferente da página

Convite, aceite e negócio em parceria geram links `/parcerias`. A página registrada é `/parceiros`, sem alias `/parcerias` encontrado no frontend.

**Evidência:** [consumidor de notificações](/Users/macbookair/toca/toca-comm/internal/service/event_consumer.go:1276), [rota](/Users/macbookair/toca/toka/src/apps/admin/adminRouteRegistry.tsx:112).

**Correção:** unificar o link e incluir o acordo de destino e contexto da empresa. Não foi enviado e-mail nem testado o broker real.

## Consistência de UX e interface

- Separar claramente **“O que compartilho”** de **“O que recebo”**. A configuração atual não deixa evidente a reciprocidade nem o efeito sobre contatos de leads.
- O aviso do portfólio sempre afirma que o proprietário está oculto, mesmo quando a regra exibida indica contato visível (`SharedPortfolioModal.tsx`).
- Falhas nas consultas de contagem viram zero; “Corretores em Rede” é calculado sobre `agentCount: 0`, sem consulta real. Usar estado indisponível ou retirar o indicador até existir fonte confiável.
- O botão “Ver Portfólio” só testa status ativo, não as permissões efetivas do acordo e do usuário.
- A página usa uma leitura inicial com `useEffect([])`, sem assinar as atualizações de parcerias usadas pelos contextos de imóveis/leads. Não há atualização explícita dessa lista ao receber eventos enquanto ela permanece montada.
- A identificação visual de conteúdo compartilhado existe, mas deve vir acompanhada das ações realmente autorizadas, explicação de restrições e indicação do parceiro responsável.
- Os switches de contato/co-corretagem e alguns campos financeiros não têm associação de rótulo programática. O layout usa Sheet/Switch/Button compartilhados, mas precisa padronizar mensagens, estados vazios, consentimento e foco — só reutilizar componentes não garante consistência do fluxo.

## Plano de ação e critérios de aceite

| Ordem | Entrega | Critério verificável |
|---|---|---|
| 1 | Concessões direcionais; permissão de leitura em todas as rotas; elegibilidade por recurso | B não aumenta o acesso a dados de A; usuário sem permissão recebe 403 em ambas as rotas; imóvel/lead não compartilhado não autoriza negócio |
| 2 | Identificação mínima da contraparte; revisão e versionamento do aceite; validação financeira | Ambos veem a empresa correta e os mesmos termos; valores inválidos são recusados; alteração dos termos não muda silenciosamente a versão aceita |
| 3 | Atualização transacional, histórico e concorrência | Falha intermediária não altera parte do acordo; autoria/histórico permanecem; atualização concorrente não sobrescreve a outra silenciosamente |
| 4 | Cancelar/suspender/encerrar; bloquear duplicidade; corrigir notificações | Revogação impede novos acessos dos dois lados; convite duplicado é idempotente/conflito claro; links abrem o acordo correto |
| 5 | Contagens, estados, acessibilidade e operação nas telas consumidoras | Falha não aparece como zero; ações refletem permissões efetivas; atualização chega à página; navegação por teclado funciona em celular e desktop |

Matriz mínima de regressão: empresa A, B e C; administrador, leitor e usuário sem escopo; convite pendente/ativo/suspenso/encerrado; imóvel permitido/exclusivo/fora da região; lead com/sem autorização; contato visível/oculto; erro parcial, edição concorrente, evento repetido e revogação com negócio existente.

## Evidências e limites

- Seis testes diagnósticos Go reproduziram as falhas: quatro no serviço de parcerias, um na autorização de co-corretagem e um no roteador real. **PASS nesses testes significa falha reproduzida, não funcionalidade segura ou corrigida.**
- Quatro cenários Chromium com APIs simuladas reproduziram aceite sem revisão/identificação e gravação parcial, em 390 e 1440 px.
- Fontes dos testes, logs e capturas estão em [evidence/2026-09-27-parcerias](/Users/macbookair/toca/docs/diagnostics/evidence/2026-09-27-parcerias). Os probes foram executados temporariamente dentro dos pacotes e removidos depois; cópias `.txt` foram mantidas para reprodução sem integrar comportamento incorreto à suíte normal.
- Não houve alteração de regras de produção, banco real, envio de convite, notificação externa ou deploy. Esta revisão não afirma validação ponta a ponta com duas contas reais, RabbitMQ, comissões ou encerramento de negócios.
- Runtime frontend local: Node 26.3.1; o projeto fixa Node 24.18.0.
