# Perfis de acesso e grupos de usuários — unificação (2026-09-21)

**Pedido:** "Na funcionalidade de Permissões e Acesso implemente corretamente e
unifique as funções de Novo Grupo de Usuários e Perfis Personalizados
(Configurações → Empresa e Equipe → Grupos de Usuários → Novo Grupo; e
Configurações → Permissões de Acesso → Perfis Personalizados). Faça funcionar de
maneira integrada e segura, com a melhor UX e integração com as permissões e
controle."

**Módulos tocados:** `toca-core` (dono da matriz de permissões), `toca-auth`
(dono dos vínculos e grupos), `toka` (frontend das duas telas), `pkg/auth`
(papéis atribuíveis).

## 1. O que existia (e por que não funcionava)

| Peça | Estado antes |
| --- | --- |
| `PermissionsTab` → "Perfis Personalizados" | Criava `{id: "cr-<timestamp>", name, baseRole, color}` e salvava no JSON de settings. **Nada consultava esses perfis**: a autorização saía sempre do `functional_role` do membro na matriz dos 9 papéis. O botão de editar não tinha ação; o texto de exclusão prometia "usuários serão reatribuídos ao perfil padrão" e nada acontecia. |
| `toca-auth` (grupos) | O grupo é quem atribui papel: `AddMemberToGroup` grava `functional_role = group.RoleID` no vínculo. Mas `CreateGroup` só aceitava **papel do catálogo** — um perfil personalizado não podia ser atribuído. |
| `GroupsSection` (frontend) | O diálogo "Novo Grupo" pedia **apenas nome e descrição** (não escolhia o que o grupo concede). A exclusão só aparecia para grupos com `role_id` começando por `custom_` — id que o backend deixou de gerar — então **todo grupo criado pela tela ficava sem poder ser editado (nome travado) nem excluído**. |
| Enforcement | `settings.EffectivePermissionsForRole(stored, role)` = `matrix[perm][role]`. Perfil personalizado não existia para ele. |

Ou seja: as duas telas eram independentes e uma delas (perfis) era decorativa.

## 2. Modelo unificado

> **Perfil de acesso** = a unidade de AUTORIZAÇÃO (papel do catálogo ou perfil
> personalizado do tenant, com conjunto próprio de permissões).
> **Grupo de usuários** = a unidade de ATRIBUIÇÃO (aponta para um perfil; os
> membros recebem o id dele como `functional_role`).

- `CustomRole` (`toca-core`) passa a ter `description` e **`permissions`**
  (conjunto efetivo, ids do catálogo) além de nome/cor/papel base.
  `baseRole` virou apenas a semente do editor e o rótulo "Baseado em" — quem
  decide é o conjunto explícito.
- Id com **prefixo reservado `cr_`** (`pkg/auth.AccessProfilePrefix`): um perfil
  nunca colide com — nem se passa por — um papel do catálogo (`admin` continua
  sendo só `admin`; a validação de matriz recusa id sem o prefixo).
- `pkg/auth.IsAssignableRole` = papel do catálogo **ou** perfil `cr_…`. Aplicado
  nos pontos de ATRIBUIÇÃO: grupo (`RoleID`), membro da empresa
  (`functional_role`), convite e perfil padrão da matriz. As checagens de
  catálogo (gerador de catálogo, defaults) continuam estritas.

### Decisão de autorização (uma só, A5)

`settings.RoleGrantsPermission` / `RolePermissionsFor`:

- papel do catálogo → linha salva pelo tenant, senão default do catálogo (como antes);
- **perfil `cr_…` → exatamente o conjunto do perfil** (nem mais, nem menos);
- perfil que não existe mais → **nega tudo** (fail-closed, nunca herda o `baseRole`).

Consumidores da MESMA função: `GET /me/permissions` (o que todos os serviços
consultam) e o `PermissionAdapter` do próprio core.

## 3. API e segurança

| Rota | Guarda | Notas |
| --- | --- | --- |
| `GET /company-settings/access-profiles` | `settings:manage_permissions` | lista os perfis do tenant |
| `POST /company-settings/access-profiles` | idem | id gerado **no servidor** (`cr_<uuid>`); sem `permissions` no payload, semeia do papel base **efetivo do tenant** |
| `PUT /company-settings/access-profiles/:id` | idem | edita metadados e/ou o conjunto; id nunca muda |
| `DELETE /company-settings/access-profiles/:id` | idem | remove o perfil e, com ele, o acesso (fail-closed imediato) |

- Toda escrita é **auditada** (`settings.access_profile_created/updated/deleted`,
  com antes/depois) e **invalida o cache de permissões** do tenant (A5) — sem
  isso o perfil novo só valeria depois do TTL.
- `PUT /company-settings/permissions` (matriz) **não grava perfis**: o documento
  é um replace e um cliente que salvasse só a matriz — ou uma versão antiga da
  tela, que mandava perfis sem permissões — apagaria o acesso de quem os usa. O
  servidor preserva os perfis persistidos e deixa rastro do payload ignorado.
- Validação estrita (400 com a lista do que não bate): id sem prefixo, perfil
  duplicado, nome vazio, papel base desconhecido, permissão fora do catálogo.
- Papel padrão de novos usuários aceita perfil, mas só um que exista.

## 4. Frontend (as duas telas, um fluxo)

- **`AccessProfileEditor`** (novo, compartilhado): nome, descrição, papel base
  (semeia/repõe o conjunto), cor, busca e marcação por módulo, contadores
  ("N de 65") e aviso quando o conjunto está vazio. Grava **na hora** pelo
  endpoint do perfil (não depende do "Salvar" da matriz) e mostra quantas
  pessoas usam o perfil ao editar.
- **Permissões de Acesso → "Perfis de Acesso Personalizados"**: lista com
  permissões concedidas, uso real (usuários e grupos) e ações de editar/excluir.
  A exclusão mostra o impacto e **reatribui** usuários e grupos antes de remover
  o perfil (fail-closed sem lockout silencioso).
- **Grupos de Usuários**: o diálogo "Novo Grupo" agora escolhe o **Perfil de
  acesso** (perfis padrão + personalizados) com atalho "Novo perfil" que abre o
  MESMO editor e já deixa o perfil selecionado. A tabela mostra o perfil de cada
  grupo, a exclusão aparece para todo grupo não-padrão (`is_default`) com o
  número de membros afetados, e um grupo apontando para perfil apagado aparece
  como **"Perfil removido"**.
- **Equipe**: convite e vínculo aceitam perfis personalizados; a lista mostra o
  nome do perfil e sinaliza em amarelo quem ficou com perfil removido.

## 5. Testes

| Suíte | Casos |
| --- | --- |
| `toca-core/internal/services` (+ `middleware`) | perfil concede exatamente o seu conjunto; **/me/permissions == decisão do adapter** também para perfis (A5 estendido); perfil apagado nega tudo; criação semeia do papel base efetivo do tenant; edição preserva id e conjunto ausente; exclusão zera acesso e conserta o papel padrão; `PUT /permissions` nunca apaga perfis; perfil não pode se passar por papel do catálogo |
| `toca-auth/internal/service` | grupo aponta para perfil (`cr_…`) e o vínculo recebe o id + revogação A15; `CreateGroup` aceita perfil e continua recusando `custom_123`/`cr_`/`super_admin`; reparo de grupo legado para perfil |
| `toka` (vitest) | editor cria perfil com o conjunto marcado; lista mostra conjunto e uso; excluir perfil em uso reatribui usuários e grupos antes; grupo criado já com o perfil; editar/excluir grupo custom e proteção dos padrão; aviso de "Perfil removido" |

Suíte completa: **backend verde** (`toca-core`, `toca-auth`, `pkg/auth`,
`make check` com as invariantes de permissão) e **frontend 192 arquivos / 1416
testes** + `pnpm lint` (types + boundaries) limpos.

## 6. Verificação de runtime

`scripts/review/access_profiles_probe.sh` (transcrição:
`access-profiles-probe.txt`) executa o fluxo real na stack local, com a empresa
de teste:

| Passo | Resultado |
| --- | --- |
| A) cria o perfil concedendo só `properties:read` | `cr_a1dffff8…` com `permissions: ["properties:read"]` |
| B) cria o grupo de usuários que concede o perfil | `role_id: cr_a1dffff8…` |
| C) membro se cadastra (`/auth/register`) e entra na empresa **já com o perfil** | 201 + banco: `functional_role = cr_a1dffff8…` |
| D) membro entra (login + switch-context) e o enforcement decide | `/me/permissions` = `["properties:read"]`; `GET /properties` **200** (concedida); `GET /leads` **403** (o papel base `corretor` TEM essa permissão — prova de que o conjunto do perfil manda); `GET /company-settings/permissions` **403** |
| E) perfil apagado | `/me/permissions` = `[]`; `GET /properties` **403** (fail-closed imediato) |

Estado do tenant conferido depois da limpeza: nenhum perfil personalizado, só o
proprietário como membro, os 9 grupos padrão intactos.

## 7. Continuação registrada

- **Grupo de papel vs. perfil**: como o vínculo tem UM `functional_role`, um
  membro pertence a um grupo-perfil por vez (é o modelo atual, e a tela deixa
  isso explícito ao reatribuir). Grupos como agrupamento *organizacional*
  independente de permissão exigiria separar "grupo" de "papel" no schema do
  `toca-auth` — mudança de modelo, não de tela.
- **Troca de papel revoga o vínculo por até 1h** (P1/A15: a marca de revogação
  tem TTL igual ao do access token, e o middleware recusa tokens novos também).
  Foi por isso que o probe atribui o perfil no *cadastro do membro* em vez de
  trocar o papel depois. Vale revisar: o usuário legítimo que acabou de ter o
  papel alterado fica sem acesso até a marca expirar.
- Perfil excluído enquanto alguém o usa agora é impossível pela tela (a exclusão
  reatribui antes); um membro que fique com `cr_` órfão por outra via aparece
  como "Perfil removido" na Equipe e no Grupo, com acesso zero.

## 8. Refino visual (mesmo dia, a partir das capturas)

Quatro ajustes pedidos depois de ver as telas em uso:

| Pedido | O que foi feito |
| --- | --- |
| "exibir a label personalizada no papel da equipe e empresa" | Novo `RoleChip` no `TeamSection` resolve o papel do **membro** E do **convite** pelo nome do perfil (`roleDisplayName`). Antes o convite mostrava o id cru (`cr_36339ef5-…`) com `capitalize` por cima; perfil apagado agora aparece como **"Perfil removido"** em amarelo, com tooltip explicando o que fazer. Coberto por `TeamSection.test.tsx` (2 casos). |
| "contraste suficiente aos selects de permissões quando não selecionados" | O estado DESMARCADO era `bg-muted` — que some sobre a linha em `hover:bg-muted` e no modo noturno. Agora o affordance é a **borda** (`border-muted-foreground/45`, 2px) com hover para o primary, nos três lugares: matriz desktop, matriz mobile e editor de perfil. Teste trava o invariante (toggle desmarcado precisa ter a borda e **não** pode voltar ao `bg-muted`). |
| "revise o modo noturno nesse select" | Além do contraste acima, o `<select>` NATIVO abria a lista de opções com o `color-scheme` do sistema — tema escuro do app com popup claro e texto claro = ilegível (e o tema claro herdava o escuro de quem usa o SO em dark). `tailwind.css` passou a declarar `color-scheme: dark` em `.dark` e `light` em `:root`; invariante novo em `src/styles/darkModeColorScheme.test.ts`. |
| "em editar perfil de acesso use o menu lateral direito … Alert só para confirmar ações críticas" | O editor de perfil virou `Sheet` lateral direito (`AccessProfileEditor`), e o formulário de Grupo também — os dois eram modais. As **confirmações** seguem em alerta: excluir perfil (com impacto + reatribuição) e excluir grupo (com número de membros). Testes garantem o painel (`[data-slot="sheet-content"]`) nos dois formulários e o `alertdialog` na exclusão. |

### 8.1 Correção do refino: comentário impresso no painel

O comentário que explicava o contraste do toggle foi escrito com `//` em posição de
**filho de JSX** — que não é comentário, é texto. Ele apareceu impresso na lista de
permissões do painel ("// Contraste do estado NÃO marcado: `bg-muted` sumia…"), uma
vez por permissão renderizada. Movido para cima do `return` (posição de código) e
travado por teste que olha o **texto renderizado** do painel (sem `//`, sem
`bg-muted`, sem `{/*`). Varredura heurística em todos os `.tsx` de `src` não achou
outro caso. No mesmo ajuste: o painel passou a `sm:max-w-3xl` e o contador
("48 de 65") e o rótulo não quebram mais em duas linhas.
