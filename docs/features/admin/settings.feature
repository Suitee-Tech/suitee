# lang: pt-BR

Funcionalidade: Configurações
Como admin, gestor ou operações
Quero configurar perfil, empresa, aparência, permissões, notificações, integrações e geral
Para personalizar a plataforma ao meu fluxo e ao da imobiliária

Contexto: Acessar configurações
Dado que estou autenticado e tenho acesso ao módulo Administração
E acesso "https://app.suitee.com.br/configuracoes"
Então vejo a sidebar vertical com 7 abas
E cada aba aparece conforme minha permissão específica

# ────────────────────────────────────────────────────────────────────────────
# ESTRUTURA E GATING POR PERMISSÃO
# ────────────────────────────────────────────────────────────────────────────

@estrutura @abas
Esquema do Cenário: Cada aba é controlada por permissão
Dado que sou perfil com permissão "<permissao>"
Então a aba "<aba>" fica visível
Exemplos:
  | aba                       | permissao                       |
  | Meu Perfil                | (sempre disponível)             |
  | Empresa & Equipe          | company:manage_members          |
  | Aparência (White-label)   | settings:manage_appearance      |
  | Permissões & Acessos      | settings:manage_permissions     |
  | Notificações              | settings:manage_notifications   |
  | Integrações & APIs        | settings:manage_integrations    |
  | Geral & Sistema           | settings:manage_general         |

@estrutura @salvar
Cenário: Botão "Salvar" global aciona `.save()` em cada aba
Dado que estou em qualquer aba
Quando clico em "Salvar"
Então o `handleSave` global é chamado
E cada aba ref expõe seu próprio `.save()`
E vejo o toast "Configurações salvas com sucesso!"

@estrutura @erro @rede
Cenário: Falha de rede ao salvar mostra mensagem específica
Dado que cliquei em "Salvar"
E a requisição falha por erro de rede
Então vejo o toast "Sem conexão com o servidor. Verifique sua internet e tente novamente."

@estrutura @erro @servidor
Cenário: Erro 5xx ao salvar mostra mensagem genérica
Dado que o backend retorna 500
Então vejo o toast "Não conseguimos salvar as configurações agora. Tente novamente em alguns instantes."

# ────────────────────────────────────────────────────────────────────────────
# ABA "MEU PERFIL"
# ────────────────────────────────────────────────────────────────────────────

@perfil @avatar @upload
Cenário: Upload de foto de perfil
Dado que estou na aba "Meu Perfil"
Quando faço upload de imagem
Então `settingsService.uploadAvatar()` é chamado
E vejo o toast "Foto de perfil atualizada!"

@perfil @avatar @erro
Cenário: Falha no upload da foto
Dado que o upload falha
Então vejo o toast "Erro ao fazer upload da foto."

@perfil @dados
Cenário: Campos do perfil
Então vejo:
  | campo       | editavel    |
  | Nome        | sim         |
  | Sobrenome   | sim         |
  | Email       | NÃO (disabled) |
  | Telefone    | sim         |
  | Bio         | sim         |

@perfil @senha @abrir
Cenário: Abrir modal de troca de senha
Quando clico em "Trocar senha"
Então o modal abre com campos:
  | campo            |
  | Senha Atual      |
  | Nova Senha       |
  | Confirmar Nova   |

@perfil @senha @validacao
Cenário: Senhas divergentes bloqueiam submit
Dado que "Nova Senha" e "Confirmar" são diferentes
Quando clico em "Salvar Senha"
Então vejo o toast "As novas senhas não coincidem."

@perfil @senha @sucesso
Cenário: Trocar senha com sucesso
Dado que senha atual está correta e nova senha bate
Quando submeto
Então vejo o toast "Senha alterada com sucesso!"

@perfil @corretor @especialidades
Cenário: Corretor configura especialidades e regiões
Dado que tenho permissão "brokers:write"
Então vejo multi-select para especialidades e regiões
E vejo o configurador de horário comercial (timezone, janelas por dia)

# ────────────────────────────────────────────────────────────────────────────
# ABA "EMPRESA & EQUIPE"
# ────────────────────────────────────────────────────────────────────────────

@empresa @dados
Cenário: Editar dados da empresa
Dado que estou na aba "Empresa & Equipe"
Então vejo os campos:
  | campo               | obrigatorio |
  | Razão Social        | sim         |
  | Nome Fantasia       | sim         |
  | CNPJ                | sim         |
  | Email               | sim         |
  | Telefone            | sim         |
  | Rua / Número / Bairro / Cidade / Estado / CEP | sim |

@empresa @logo @upload
Cenário: Upload do logo da empresa
Quando faço upload do logo
Então vejo o toast "Logo carregado com sucesso!"

@empresa @logo @erro
Cenário: Falha no upload do logo
Dado que o upload falha
Então vejo o toast "Erro ao fazer upload do logo."

@empresa @membros @listar
Cenário: Listagem de membros ativos e convites pendentes
Então vejo `teamMembers` (ativos) e `invitations` (pendentes) em listas separadas

@empresa @membros @convidar
Cenário: Convidar novo membro
Dado que tenho permissão "company:manage_members"
Quando preencho email + role (padrão "corretor") e clico em "Convidar"
Então vejo o toast "Convite enviado para {email}"

@empresa @membros @reenviar
Cenário: Reenviar convite pendente
Quando clico em "Reenviar" em um convite
Então uma nova requisição é feita e vejo confirmação

@empresa @membros @cancelar
Cenário: Cancelar convite pendente
Quando clico em "Cancelar" em um convite
Então o convite é removido da lista

@empresa @membros @remover
Cenário: Remover membro ativo pede confirmação
Dado que tenho permissão "company:manage_members"
Quando clico em "Remover" em um membro
Então um dialog de confirmação aparece
E ao confirmar, o membro é desligado

@empresa @grupos @crud
Esquema do Cenário: Operações com grupos da empresa
Dado que tenho permissão "company:manage_groups"
Quando "<acao>" um grupo
Então vejo o toast "<mensagem>"
Exemplos:
  | acao       | mensagem                            |
  | crio       | Grupo criado com sucesso!            |
  | atualizo   | Grupo atualizado com sucesso!        |
  | excluo     | Grupo excluído com sucesso!          |

@empresa @grupos @erro
Cenário: Falha ao salvar grupo
Dado que a operação falha
Então vejo o toast "Erro ao salvar grupo"

@empresa @grupos @mover
Cenário: Mover membro entre grupos
Dado que tenho permissão "company:manage_group_members"
Quando seleciono `targetGroupId` para um membro
Então vejo o toast "Membro movido com sucesso!"

# ────────────────────────────────────────────────────────────────────────────
# ABA "APARÊNCIA (WHITE-LABEL)"
# ────────────────────────────────────────────────────────────────────────────

@aparencia @cor-primaria
Cenário: Trocar cor primária
Dado que tenho permissão "settings:manage_appearance"
Quando seleciono "Indigo" no preset de cor primária
Então `updateTheme()` aplica a cor imediatamente (preview ao vivo)

@aparencia @cor-secundaria
Cenário: Cores secundárias disponíveis
Então vejo presets: "Green Flag", "Teal AI" e outras

@aparencia @fonte
Cenário: Trocar tipografia
Quando seleciono "DM Sans" no dropdown
Então a tipografia muda no preview

@aparencia @tema
Esquema do Cenário: Selecionar tema padrão
Quando seleciono "<tema>"
Então o tema aplica em modo "<modo>"
Exemplos:
  | tema     | modo                       |
  | Claro    | sempre claro               |
  | Escuro   | sempre escuro              |
  | Sistema  | segue preferência do SO    |

@aparencia @logo-portal
Cenário: Upload de logo do portal
Quando faço upload do logo do portal
Então a imagem fica visível no preview

@aparencia @dominio
Cenário: Verificar domínio custom
Dado que preencho um domínio próprio
Quando clico em "Verificar Domínio"
Então vejo o toast "Domínio verificado com sucesso!"

@aparencia @restaurar
Cenário: Restaurar padrão
Quando clico em "Restaurar Padrão"
Então vejo o toast "Configurações de aparência restauradas para o padrão."

# ────────────────────────────────────────────────────────────────────────────
# ABA "PERMISSÕES & ACESSOS"
# ────────────────────────────────────────────────────────────────────────────

@permissoes @matriz @admin
Cenário: Visualizar matriz RBAC
Dado que tenho permissão "settings:manage_permissions"
Então vejo a matriz com colunas = Perfis (Owner, Admin, Gestor, Corretor, etc.)
E linhas = Permissões granulares
E cada célula é um checkbox

@permissoes @editar @admin
Cenário: Marcar/desmarcar permissão
Quando alterno o checkbox de uma célula
Então a alteração fica em estado pendente até salvar

@permissoes @restaurar @admin
Cenário: Restaurar matriz default
Quando clico em "Restaurar Padrões"
Então a matriz volta aos defaults definidos em catalog.ts

@permissoes @bypass @admin
Cenário: Linha "Admin" sempre tem todas as permissões
Dado que sou admin
Então os checkboxes da linha "Admin" ficam todos marcados e desabilitados

@permissoes @audit
Cenário: Alterações na matriz aparecem na audit trail
Dado que salvei mudanças na matriz
Então as entries aparecem em "/audit-trail" com `entityType="permission"`

# ────────────────────────────────────────────────────────────────────────────
# ABA "NOTIFICAÇÕES"
# ────────────────────────────────────────────────────────────────────────────

@notificacoes @canais
Esquema do Cenário: Toggle de canais por tipo de evento
Dado que tenho permissão "settings:manage_notifications"
Quando alterno o toggle "<canal>"
Então o canal é habilitado/desabilitado
Exemplos:
  | canal     |
  | Email     |
  | Push      |
  | In-App    |
  | WhatsApp  |

@notificacoes @eventos
Cenário: 14 tipos de evento configuráveis
Dado que estou na aba "Notificações"
Então vejo eventos como:
  | evento                     |
  | Novo lead                  |
  | Lead atribuído             |
  | Lead sem interação         |
  | Proposta aceita            |
  | (e outros 10)              |

@notificacoes @templates
Cenário: Editar templates de email
Quando clico em "Editar Template" de um evento
Então abre editor com placeholders disponíveis

@notificacoes @teste
Cenário: Enviar email de teste
Quando clico em "Enviar Teste"
Então vejo o toast "Notificação de teste enviada! Verifique seus canais."

# ────────────────────────────────────────────────────────────────────────────
# ABA "INTEGRAÇÕES & APIs"
# ────────────────────────────────────────────────────────────────────────────

@integracoes @status
Esquema do Cenário: Cada integração tem status visual
Dado que estou na aba "Integrações & APIs"
Então vejo cada integração com badge "<status>"
Exemplos:
  | status        |
  | Connected     |
  | Disconnected  |
  | Error         |

@integracoes @disponiveis
Cenário: Lista de integrações
Então vejo integrações como:
  | integracao        |
  | Slack             |
  | Clicksign         |
  | Google Calendar   |
  | RD Station        |
  | Conta Azul        |

@integracoes @conectar @slack
Cenário: Conectar Slack via OAuth
Dado que tenho permissão "settings:manage_integrations"
Quando clico em "Conectar" no card do Slack
Então o fluxo OAuth abre

@integracoes @desconectar
Cenário: Desconectar integração
Quando clico em "Desconectar"
Então a integração passa para "Disconnected"

@integracoes @sincronizar
Cenário: Sincronizar integração
Quando clico em "Sincronizar"
Então um job de sync é disparado

@integracoes @webhooks @adicionar
Cenário: Adicionar webhook
Dado que preenchi URL e eventos
Quando clico em "Adicionar Webhook"
Então vejo o toast "Webhook adicionado!"

@integracoes @webhooks @erro
Cenário: Falha ao criar webhook
Dado que a API rejeita o webhook
Então vejo o toast "Erro ao criar webhook"

@integracoes @api-key @copiar
Cenário: Copiar chave de API
Quando clico em "Copiar" em uma chave
Então vejo o toast "Chave API copiada!"

@integracoes @api-key @gerar
Cenário: Gerar nova chave de API
Quando clico em "Gerar Nova Chave"
Então uma nova chave é criada
E vejo o toast "Nova chave API gerada: {key}"

# ────────────────────────────────────────────────────────────────────────────
# ABA "GERAL & SISTEMA"
# ────────────────────────────────────────────────────────────────────────────

@geral @timezone
Cenário: Configurar fuso horário
Dado que tenho permissão "settings:manage_general"
Quando seleciono "America/Sao_Paulo" no dropdown
Então o fuso é aplicado

@geral @idioma
Esquema do Cenário: Selecionar idioma padrão
Quando seleciono "<idioma>"
Então a interface é traduzida
Exemplos:
  | idioma     |
  | Português  |
  | English    |
  | Español    |

@geral @moeda
Esquema do Cenário: Selecionar moeda padrão
Quando seleciono "<moeda>"
Então valores monetários usam o símbolo correspondente
Exemplos:
  | moeda |
  | R$    |
  | USD   |
  | EUR   |

@geral @focus-mode
Cenário: Ativar focus mode simplifica interface
Quando ligo o toggle "Focus Mode"
Então elementos não-essenciais (KPIs, sidebars) ficam ocultos

@geral @auto-save
Cenário: Ativar auto-save em formulários
Quando ligo o toggle "Auto-save"
Então alterações são persistidas automaticamente

@geral @compacto
Cenário: Ativar modo compacto reduz espaçamentos
Quando ligo o toggle "Modo Compacto"
Então o padding/margin global reduz

# ────────────────────────────────────────────────────────────────────────────
# PERMISSÕES (RESUMO)
# ────────────────────────────────────────────────────────────────────────────

@permissoes @sem-acesso
Esquema do Cenário: Perfil sem permissão específica vê apenas Perfil
Dado que sou perfil "<perfil>"
Então as abas com permissão "<requer>" ficam ocultas
Exemplos:
  | perfil      | requer                          |
  | corretor    | settings:manage_*                |
  | financeiro  | settings:manage_appearance       |
  | marketing   | settings:manage_permissions      |
  | cliente     | (acesso à página redirecionado)  |
  | parceiro    | (acesso à página redirecionado)  |

@audit @historico
Cenário: Mudanças em configurações geram entries no audit trail
Dado que salvei qualquer aba
Então as alterações ficam disponíveis em "/audit-trail" com `entityType="setting"`
