# Onda 0 — implementação e validação (21/10/2026)

Complemento executável do [diagnóstico de UX](2026-10-21-consistencia-qualidade-ux.md).
Escopo: os cinco achados P1 da Onda 0. **Nenhuma funcionalidade existente foi removida**;
as mudanças adicionam estados de segurança, confirmações e um contrato de layout.

Premissa de release: **beta primeiro**. O beta foi publicado em 21/10/2026 (ver
“Deploy em beta”); nenhum deploy de produção foi executado. O roteiro está no fim deste
documento.

---

## Entregas

| ID | Mudança | Arquivos principais | O que foi preservado |
| --- | --- | --- | --- |
| P1-01 | Trocar de aba em Configurações com edição pendente abre “Descartar alterações não salvas?”. Cancelar mantém a aba e os dados; descartar limpa o badge e desabilita Salvar. `beforeunload` protege recarga/fechamento. | `shared/pages/Settings.tsx` | Salvar por aba, badge de alterações, permissões e todas as abas |
| P1-05 | Comissões passou a *fail-closed*: as duas leituras precisam concluir para o formulário existir; falha mostra erro + “Tentar novamente” e `save()` rejeita. | `shared/pages/Settings/CommissionTab.tsx` | Formulário, cálculo de distribuição, validação de 100% e gravação dos dois recursos |
| P1-02 | Exclusões de negócio, documento (Central e aba do contrato), modelo de contrato e regra da régua passam por `ConfirmDialog`. “Arquivar Negócio” virou “Excluir Negócio” (a operação sempre foi DELETE). O lint agora detecta `confirm(` sem `window.`. | `Esteira.tsx`, `EsteiraDealPipelineContext.tsx`, `Documents.tsx`, `DocumentsTab.tsx`, `ContractTemplates.tsx`, `Regua.tsx`, `scripts/check-design-system.mjs` | Mesmos endpoints, mesmos filtros, mesmos toasts de erro; apenas a confirmação e o rótulo mudaram |
| P1-03 | Leads expõe `leadsLoading`/`leadsError`; a tela mostra skeleton, erro com retry e só então vazio. Contratos e detalhe de imóvel distinguem falha de “não encontrado”; o detalhe de imóvel ganhou retry. | `LeadsContext.tsx`, `Leads.tsx`, `Contracts.tsx`, `PropertyDetails.tsx`, `shared/ui/load-error.tsx` | Busca, filtros, board/lista, paginação e navegação intactos |
| P1-04 | Cabeçalho de Imóveis reorganizado em duas linhas: título + CTA e, abaixo, busca/filtros. Sem corte de CTA e sem título em 3 linhas. | `shared/pages/Properties.tsx` | Busca, segmentado Venda/Locação, Lista/Mapa, Recarregar, Novo Cadastro e abas de status |

### Decisões de implementação

- **Confirmação em vez de rascunhos por aba.** A troca de aba continua desmontando a aba,
  como antes; a diferença é que a decisão de descartar é explícita. Isso evita reter oito
  formulários montados e manter o comportamento de carregamento atual.
- **`save()` rejeita quando a leitura falhou.** O `ConfirmDialog`/`useConfirmAction` só fecha
  depois que a operação conclui; em erro, o diálogo permanece aberto e o toast contextual
  continua sendo emitido pelo serviço.
- **Skeleton em vez de “Carregando…” em Leads.** A tabela/board não “pula” mais do vazio para
  o conteúdo.
- **“Arquivar” era um nome falso para DELETE.** Como não existe endpoint de arquivamento, o
  rótulo foi corrigido para “Excluir Negócio” em vez de inventar uma operação que o backend
  não oferece.
- **Sem mudança de contrato de API.** Nenhum endpoint, payload ou permissão foi alterado.

---

## Validação

Ambiente: macOS, Node 26.3.1 (o projeto fixa 24.18.0; ver pendências), Chrome/Playwright
com API isolada/mockada. O deploy em beta foi executado; não houve migration pendente nem
alteração de backend.

| Verificação | Resultado |
| --- | --- |
| `pnpm lint` (types, boundaries, quality, design, tooling) | **Passou** |
| `vitest run` completo | **281 arquivos / 2.176 testes** passaram |
| Testes novos de Configurações | troca de aba com confirmação, cancelamento, descarte e Salvar desabilitado |
| Teste novo de Comissões | GET 500 → erro, sem formulário/defaults, `save()` rejeita; retry carrega e grava |
| `playwright` — Leads | 2 cenários: carga não mostra vazio; 500 mostra erro + retry; retry bem-sucedido mostra vazio |
| `playwright` — Imóveis | 3 cenários (1024/1280/1440): título em 1 linha (32 px) e CTA inteiro; sem overflow |
| `pnpm build:ci` | **Passou**; 308,8 KiB gzip iniciais, 91 chunks, limite agregado de 400 KiB |
| Navegador manual | Configurações: diálogo, cancelar preserva edição, descartar limpa badge e Salvar; Comissões: erro sem formulário e retry; Leads: erro sem vazio |
| `git diff --check` | Sem erros de whitespace |

### Evidência de comportamento

- `evidence/2026-10-21-ux/behavior-checks.txt` — medições de configurações, títulos e menu.
- `evidence/2026-10-21-ux/screenshots/properties-header-fixed-1280.png` — cabeçalho após a correção em 1280 px.
- `evidence/2026-10-21-ux/screenshots/beta-login.png` — login público do beta pós-deploy.
- Os testes de navegador desta entrega estão em `toka/e2e/leads.spec.ts`
  (“Leads — estados de leitura”) e `toka/e2e/properties-header.spec.ts`.

---

## Deploy em beta — 21/10/2026

| Item | Resultado |
| --- | --- |
| Host SSH | `cloud-beta.suitee.com.br` |
| Aplicação pública | <https://app-beta.suitee.com.br> |
| API pública | <https://api-beta.suitee.com.br> |
| Release promovida | `790dc4d2ff6bc674ff2efcbfb6d6abd9bf16df7c` |
| `current-sha` remoto | Igual à release |
| Migrations | 0 pendentes no preflight e no verify |
| Imagens | 25 imagens por digest no manifesto |
| Rollout | 15 serviços trocados com gêmeo pronto; infraestrutura reconciliada |
| Smoke do pipeline | gateway 200, core via gateway 200, frontend 200 |
| `env.js` | `VITE_APP_VERSION=790dc4d2...-beta`; API apontando para `api-beta` |
| Frontend no build Docker | 309,6 KiB gzip iniciais, 91 chunks, dentro do limite |
| Smoke público adicional | `/login` respondeu 200, `h1` “Bem-vindo de volta!”, sem erros de console |
| Validação de bundle publicado | chunk `Leads` contém “A leitura dos leads falhou” e “Carregando leads”; `Settings` contém “Descartar alterações não salvas?” |

O host de SSH (`cloud-beta`) é diferente do host público da aplicação (`app-beta`); o
pipeline usa o primeiro para operar e valida o segundo no smoke.

Ainda não foram exercitadas jornadas autenticadas no beta (login real, edição em
Configurações, exclusões e Comissões). O roteiro abaixo é a matriz mínima para essa
validação; ela deve ser feita por quem tem credenciais de beta.

## Rollout em beta

Pré-condições do pipeline `make deploy-beta`: árvore limpa, tag igual ao `HEAD`,
`HOSTINGER_BETA_HOST` configurado e `.env.beta` na VPS.

1. Confirmar que a árvore está limpa e usar o commit de release atual (`git rev-parse HEAD`).
2. `make deploy-beta` (sem `MIGRATION_APPROVAL_SHA`; não há migration nesta entrega).
3. Smoke em beta:
   - Configurações: editar → trocar de aba → cancelar (edição preservada) → trocar →
     descartar (badge some, Salvar desabilitado); salvar uma aba sem trocar.
   - Comissões: bloquear a rota `/financial-settings` (DevTools) → erro + retry; nenhum
     `PUT /financial-settings` ou `/commission-rules` com defaults.
   - Leads: atrasar `/leads` e forçar 500 → skeleton/erro, nunca “base vazia”; retry volta
     ao estado normal.
   - Esteira/Documentos/Modelos/Régua: abrir exclusão → cancelar não faz requisição;
     confirmar faz uma; erro mantém o diálogo aberto.
   - Imóveis em 1024, 1280 e 1440: título em uma linha e CTA inteiro.
4. Rollback: o pipeline mantém a release anterior; nenhuma migration foi aplicada.

## Pendências e limites

- A troca de aba está protegida, mas **navegar para outra rota** ainda desmonta a aba com
  alterações (o `beforeunload` cobre recarga/fechamento, não navegação interna). Um
  `useBlocker` do React Router é o próximo incremento, com teste de navegação.
- A remoção de item de checklist na aba de documentação da esteira continua imediata; é
  menor que as exclusões cobertas e ficou fora do escopo para não alterar o fluxo de
  aprovação nesta rodada.
- A validação foi com API mockada; não houve jornada real contra o backend beta, leitor de
  tela, dispositivo físico, Safari ou zoom 200%.
- Node local 26.3.1 ≠ 24.18.0 fixado; repetir a suíte no runtime do CI/beta.
