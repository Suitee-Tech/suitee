# lang: pt-BR

Funcionalidade: Inteligência (IA / Insights)
Como gestor, operações, financeiro, marketing, auditor ou parceiro
Quero acessar uma assistente de IA com insights de negócio
Para tomar decisões orientadas por dados em linguagem natural

Contexto: Acessar o módulo Inteligência
Dado que estou autenticado e tenho acesso ao módulo "Inteligência & Expansão"
E acesso "https://app.suitee.com.br/inteligencia"
Então a página renderiza o componente `<AIChat isOpen={true} mode="page" />`
E o layout ocupa a página inteira (não é painel lateral)

# ────────────────────────────────────────────────────────────────────────────
# HEADER E IDENTIDADE VISUAL
# ────────────────────────────────────────────────────────────────────────────

@header
Cenário: Header tem ícone Sparkles e título principal
Dado que estou na página
Então vejo o ícone Sparkles (brilhante)
E vejo o título dinâmico "Pergunte qualquer coisa sobre seu negócio"

@close
Cenário: Botão de fechar volta à página anterior
Dado que estou em "/inteligencia"
Quando clico em "Fechar"
Então `navigate(-1)` é chamado e volto à rota anterior

# ────────────────────────────────────────────────────────────────────────────
# CONVERSAS
# ────────────────────────────────────────────────────────────────────────────

@conversa @historico
Cenário: Mensagens user e assistant alternam na área principal
Dado que iniciei uma conversa
Então vejo bubbles de mensagens com role `user` ou `assistant`
E vejo um indicador "digitando..." enquanto a IA responde (streaming)

@conversa @nova
Cenário: Iniciar nova conversa
Quando clico no botão "+" (Plus icon)
Então uma nova conversa em branco é criada
E a conversa anterior é salva no histórico

@conversa @historico-sheet
Cenário: Abrir histórico via Sheet sidebar
Quando clico em "Histórico"
Então abre o `Sheet` com a lista de conversas anteriores ordenadas por última atividade

@conversa @selecionar
Cenário: Selecionar conversa antiga
Quando clico em uma conversa no histórico
Então a conversa selecionada é carregada na área principal
E o `lastConversationId` é atualizado no localStorage

@conversa @clear @confirm
Cenário: Limpar conversas com confirmação
Quando clico em "Limpar Histórico"
Então o `AlertDialog` abre pedindo confirmação
Quando confirmo
Então todas as conversas são apagadas

@conversa @deletar @confirm
Cenário: Deletar conversa individual
Quando clico em "Excluir" em uma conversa
Então o `AlertDialog` abre
E ao confirmar, apenas aquela conversa é removida

# ────────────────────────────────────────────────────────────────────────────
# COMPOSER (INPUT DE PERGUNTAS)
# ────────────────────────────────────────────────────────────────────────────

@composer @textarea
Cenário: Textarea com auto-resize
Dado que digito texto
Então a área de texto cresce conforme o conteúdo (limite configurável)

@composer @slash
Cenário: Digitar `/` abre menu de comandos
Quando digito "/"
Então o `SlashMenu` abre com comandos disponíveis
E os comandos são filtrados conforme continuo digitando (`filterSlashCommands`)

@composer @enviar
Cenário: Enviar pergunta dispara streaming
Dado que digitei uma pergunta
Quando clico em "Enviar"
Então a mensagem do usuário é renderizada imediatamente
E a IA começa a responder em streaming

# ────────────────────────────────────────────────────────────────────────────
# TOOL CALLS E AÇÕES SUGERIDAS
# ────────────────────────────────────────────────────────────────────────────

@tools @badge
Cenário: ToolCallBadge mostra tools executadas em tempo real
Dado que a IA executa uma tool (ex.: busca em CRM)
Então vejo um badge com nome da tool e status (executando/concluído)

@actions @cards
Cenário: ActionCard sugere próximas ações
Dado que a IA terminou de responder
Então vejo `ActionCard`s com ações sugeridas
E posso clicar para: aprofundar, gerar relatório completo, disparar ação

@results @cards
Cenário: ResultCards estruturam insights tabulares
Dado que a resposta inclui dados estruturados
Então vejo `ResultCards` com tabelas ou listas formatadas

# ────────────────────────────────────────────────────────────────────────────
# SUGESTÕES INICIAIS
# ────────────────────────────────────────────────────────────────────────────

@sugestoes @inicial
Cenário: Conversa em branco mostra sugestões iniciais
Dado que iniciei uma nova conversa
Então vejo botões com perguntas sugeridas (ex.: "Quais leads tenho parados há mais de 15 dias?")
Quando clico em uma sugestão
Então o texto é inserido no composer e enviado

# ────────────────────────────────────────────────────────────────────────────
# CATEGORIAS DE INSIGHTS
# ────────────────────────────────────────────────────────────────────────────

@categorias @comercial
Cenário: Insights comerciais
Dado que pergunto sobre desempenho de vendas
Então a IA retorna análise sobre:
  | tema                              |
  | leads quentes / propensão         |
  | performance por corretor          |
  | gargalos no funil                 |
  | leads inativos para reativação    |

@categorias @portfolio
Cenário: Insights de portfólio
Dado que pergunto sobre imóveis
Então a IA aponta:
  | insight                              |
  | imóveis subprecificados               |
  | imóveis há > N dias sem visita        |
  | bairros com maior demanda recente     |

@categorias @financeiro
Cenário: Insights financeiros
Dado que pergunto sobre risco financeiro
Então a IA gera:
  | insight                          |
  | previsão de inadimplência         |
  | projeção de receita N meses       |
  | contratos com margem comprimida   |

@categorias @expansao
Cenário: Insights de expansão
Então a IA sugere:
  | insight                          |
  | parcerias potenciais              |
  | oportunidades de captação         |

# ────────────────────────────────────────────────────────────────────────────
# FEEDBACK
# ────────────────────────────────────────────────────────────────────────────

@feedback @util
Cenário: Marcar resposta como útil
Quando clico em 👍 abaixo de uma resposta
Então o feedback é registrado e a UI confirma visualmente

@feedback @nao-util
Cenário: Marcar resposta como não útil
Quando clico em 👎
Então um campo opcional aparece para comentário e o feedback é registrado

# ────────────────────────────────────────────────────────────────────────────
# PERSISTÊNCIA E ARMAZENAMENTO
# ────────────────────────────────────────────────────────────────────────────

@persistencia @localstorage
Cenário: Chaves específicas no localStorage
Dado que tenho sessão ativa
Então o `localStorage` contém:
  | chave                                              | uso                              |
  | suitee.ai.lastConversationId:{email}               | última conversa para restaurar   |
  | suitee.ai.historyCache:{tenant}:{email}            | cache de conversas por tenant    |

@persistencia @restaurar
Cenário: Restaurar última conversa ao reabrir
Dado que tenho `lastConversationId` salvo
Quando reabro "/inteligencia"
Então a última conversa é carregada automaticamente

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES
# ────────────────────────────────────────────────────────────────────────────

@permissoes @acesso
Cenário: Perfis com `module:intelligence` têm acesso
Dado que sou admin, gestor, operações, financeiro, marketing, auditor ou parceiro
Quando acesso "/inteligencia"
Então a página renderiza normalmente

@permissoes @corretor @cliente
Cenário: Corretor e cliente não têm acesso ao módulo
Dado que sou corretor ou cliente
Quando acesso "/inteligencia"
Então sou redirecionado para "/access-denied"

@permissoes @auditor
Cenário: Auditor vê insights em modo leitura
Dado que sou auditor
Então posso conversar e ver insights
E os ActionCards de "Disparar ação" ficam ocultos

# ────────────────────────────────────────────────────────────────────────────
# ERROS E FALLBACKS
# ────────────────────────────────────────────────────────────────────────────

@erro @ia
Cenário: Falha no serviço de IA usa fallback estatístico
Dado que o LLM retorna erro
Então a UI mostra fallback com dados de banco/estatística
E vejo mensagem indicando que houve degradação

@erro @rede
Cenário: Falha de rede preserva conversa local
Dado que perdi conexão durante o streaming
Então o pedaço já recebido fica visível
E posso re-enviar a pergunta sem perder o histórico
