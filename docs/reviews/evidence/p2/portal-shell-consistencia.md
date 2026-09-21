# Consistência das páginas internas do portal (cabeçalho, barra inferior e voltar)

**Data:** 2026-09-20 (relatado pelo usuário).
**Sintoma:** "algumas páginas internas do portal não têm header, menu inferior e
botão de voltar acessível, dificultando o retorno à página anterior; além disso
o visual não é consistente nas páginas internas".
**Módulo tocado:** `toka` (portal do cliente).

## 1. Diagnóstico

Não era uma página quebrada: era **cada tela montando o próprio arcabouço**. A
auditoria das 15 páginas internas mostrou:

| Problema | Onde |
| --- | --- |
| Sem cabeçalho nenhum (nem título, nem voltar) | Notificações, Suporte, Perfil, Meus interesses, Menu |
| Sem botão de voltar | Buscar, Mensagens (chat) |
| Voltar apontando sempre para `/portal` (nunca para a tela anterior) | Financeiro, Chamados, Informe de IR, Repasses |
| Contêiner próprio com `h-dvh`/`min-h-screen` — a barra inferior (4rem, `fixed`) ficava **atrás** do rodapé da página | Detalhe do imóvel, Mensagens, Chamados, Painel (estados), Negócio |
| Cor fixa `bg-[#fafafa]` em vez do token do tema | 13 arquivos, 21 ocorrências |
| Título repetido (cabeçalho **e** `<h1>`/`<h2>` no corpo) | Notificações, Suporte, Meus interesses, Detalhe do imóvel |

A barra inferior *existia* em todas elas (vive no `PortalLayout`); o que faltava
era o contêiner respeitar a altura útil e o padding dela — daí a percepção de
"página sem menu inferior".

## 2. Correção: um arcabouço só

Dois componentes novos em `toka/src/apps/portal/shell/`:

**`PortalPage`** — contêiner único das telas internas:

- `variant="scroll"` (padrão) ou `variant="full"` (altura útil, rolagem interna);
- **desconta a barra** (`h/min-h`: `calc(100dvh - 4rem - env(safe-area-inset-bottom))`)
  e mantém respiro no fim da rolagem — a barra nunca mais fica escondida;
- `width` (`lg` | `xl` | `wide`) para as telas que aproveitam o desktop;
- fundo e largura por **token** (`bg-background`), no lugar do `#fafafa`.

**`PortalPageHeader`** — cabeçalho único: título, subtítulo opcional, ações à
direita e **botão de voltar pelo histórico** (`aria-label="Voltar"`, `title`),
com destino de reserva para link direto/recarga via o hook `usePortalBack`.

Aplicado nas **15 páginas internas + `PortalRepassesView`** (componente de tela):

| Regra | Páginas |
| --- | --- |
| Cabeçalho com **voltar** | **todas** as telas internas: Financeiro, Informe de IR, Chamados, Negócio, Detalhe do imóvel, Meus imóveis, **Imóveis (Buscar)**, Locações, Detalhe da locação, Perfil, Suporte, Notificações, Meus interesses, **Mensagens (chat)**, Menu, Repasses |
| Única exceção | Início (raiz): cabeçalho próprio de saudação, sem "anterior" dentro do app |
| Fora do layout | Login e Política de privacidade (páginas públicas) |

**Ajuste pós-relato do usuário** ("em explorar imóveis e em chat ainda não é
possível voltar facilmente"): eu havia deixado Imóveis, Mensagens e Menu sem
botão de voltar por serem destinos da barra inferior. Não é o que o uso pede —
as três passaram a ter o mesmo botão:

- **Imóveis (Buscar)**: `PortalPageHeader` com voltar (chega-se pela barra, mas
  também por "Ver imóveis disponíveis" e por cards de lead).
- **Chat (Mensagens)**: botão Voltar no cabeçalho da conversa (`aria-label="Voltar"`,
  via `usePortalBack`), separado do botão "Ver conversas" que abre a lista de
  canais — sair do chat não exige mais passar pela lista.
- **Menu**: também com voltar, já que é alcançado de qualquer tela.

O invariante de CI foi endurecido junto: nenhuma tela interna pode desligar o
voltar (`showBack={false}` proibido), e a única exceção segue sendo a raiz.

Também: títulos duplicados removidos do corpo das páginas e o botão de voltar do
detalhe do negócio passou a voltar **para onde a pessoa estava** (antes ia sempre
para o início).

## 3. Invariante de CI (o defeito não volta)

`toka/src/apps/portal/shell/portalPageShell.test.ts` varre as páginas internas e
falha quando alguma:

1. não usa o contêiner `PortalPage`;
2. não tem cabeçalho com caminho de volta acessível (ou cabeçalho próprio com
   `aria-label="Voltar"`), com isenção **justificada** para a raiz do portal;
3. reintroduz cor fixa (`#fafafa`) ou altura que estoura a barra
   (`h-dvh`/`min-h-screen`).

O teste encontrou as 6 páginas que faltavam durante a própria migração — que é o
comportamento desejado: quem criar a próxima tela interna recebe o aviso na hora.

## 4. Verificação

| Camada | Resultado |
| --- | --- |
| `tsc --build --noEmit` (o comando do `lint:types`) | limpo |
| Suíte do frontend | **185 arquivos / 1338 testes ok**, 0 falhas |
| Invariante do shell | 51 asserções verdes (15 páginas × 3 regras + arcabouço), agora proibindo `showBack={false}` |
| Testes de retorno | `PortalMessages.test.tsx` (botão Voltar no cabeçalho da conversa convivendo com "Ver conversas") e `PortalBuscar.test.tsx` (botão Voltar no cabeçalho de Imóveis) |
| Auditoria final | 17 arquivos no shell; 0 `#fafafa` em páginas; `h-dvh`/`min-h-screen` só em Login e Política (fora do layout) |
| Runtime | imagem do frontend reconstruída e `healthy` |

**Hard refresh no portal** para ver o padrão novo.

## 5. Continuações registradas

1. **Voltar por gesto/teclado**: o botão cobre o caso de clique; atalho de
   teclado (Alt+←) e gesto de borda no iOS vêm do navegador — nada a fazer no app.
2. **Painel** mantém cabeçalho próprio (saudação + central de notificações) por
   decisão de produto: é a tela inicial e não tem "anterior" dentro do app. Se
   quiser o mesmo tratamento visual das outras, basta trocar por
   `PortalPageHeader title="Início" showBack={false}`.
