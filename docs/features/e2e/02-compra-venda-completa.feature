# lang: pt-BR

Funcionalidade: Jornada E2E — Compra e Venda Completa
Como imobiliária com operação de venda
Quero captar um imóvel, receber lead comprador, fechar venda e emitir fiscal
Para validar o ciclo completo de venda incluindo comissão e NFS-e

Contexto: Personagens
Dado que "Imobiliária Lar Bom" está ativa
E "Ana", "Bruno (gestor)", "Carla (corretora)", "Diego (operações)", "Eliane (financeiro)" são membros
E "Fábio" é o proprietário (vendedor)
E "Helena" é a compradora em potencial

# ════════════════════════════════════════════════════════════════════════════
# CENÁRIO PRINCIPAL — VENDA COMPLETA COM COMISSÃO E NFS-e
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-venda @captacao @imoveis @leads @esteira @contratos @financeiro @fiscal
@admin @gestor @corretor @operacoes @financeiro @cliente
Cenário: Venda fechada com comissão paga e NFS-e emitida

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 1: Captação do imóvel para venda
  # ──────────────────────────────────────────────────────────────────────
  Dado que Carla cadastra o lead "Fábio Souza" como proprietário em "/leads"
  E executa o `CaptacaoWizard` com:
    | campo               | valor                          |
    | tipo                | apartment                       |
    | listing_type        | sale                            |
    | valor               | R$ 850.000,00                   |
    | comissão            | 6% (40% imobiliária / 60% corretor) |
  Então o imóvel é criado e Fábio vira cliente
  E o imóvel aparece em "/captacoes"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 2: Publicação do imóvel
  # ──────────────────────────────────────────────────────────────────────
  Quando Bruno promove para "Em Portfólio" e em seguida "Anunciado"
  Então o imóvel fica visível em "/imoveis" tab "Anunciado"
  E é publicado em portais externos

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 3: Chega lead de compra (Helena)
  # ──────────────────────────────────────────────────────────────────────
  Quando Helena demonstra interesse via "/portal/buscar" (cliente cadastrado)
  Ou Carla cria manualmente o lead em "/leads" tipo "Compra e venda"
  Então um lead com `role = "buyer"` é criado
  E o budget mínimo/máximo é registrado (R$ 800k a R$ 900k)

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 4: Visitas + Match no CRM
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla agenda visita em "/agenda" com lead=Helena + property=Apto
  E a visita é realizada
  Então em "/imoveis/{id}" sidebar "CRM: Leads Ativos" Helena aparece como match
  E Carla pode acessar perfil 360° de Helena pelo link

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 5: Criação do deal de venda
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla cria um deal pelo botão "Nova Proposta" em "/esteira"
  E vincula lead=Helena + property=Apto + type="Venda"
  Então o deal aparece em "/esteira" coluna "Em Negociação"
  E o valor inicial é R$ 850.000,00

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 6: Negociação com contraproposta
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla envia proposta com valor de R$ 830.000,00
  Então Helena recebe a proposta em "/portal/deals/{id}"
  Quando Helena envia contraproposta de R$ 800.000,00
  Então o status da proposta vira "COUNTER_OFFER"
  E o card no Kanban exibe alerta de contraproposta pendente
  Quando Carla aceita a contraproposta após aprovação interna
  Então o valor final fica em R$ 800.000,00

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 7: Análise de crédito e documentação
  # ──────────────────────────────────────────────────────────────────────
  Quando Carla arrasta o card para "Análise"
  E Helena envia documentos no portal (RG, CPF, comprovante de renda, score Serasa)
  Quando Diego aprova a análise
  Então o estágio passa para "approved" e o deal avança para "Contrato"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 8: Aprovação de gestor para venda alta
  # ──────────────────────────────────────────────────────────────────────
  Dado que vendas acima de R$ 500k exigem aprovação adicional
  Quando Bruno (com "deals:approve") confirma a transição
  Então o deal pode avançar para "Contrato"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 9: Contrato de compra e venda
  # ──────────────────────────────────────────────────────────────────────
  Quando Diego acessa "/contratos/{id}" gerado a partir do modelo "Compra e Venda"
  E configura signatários:
    | signatario        | role     | auth_method      |
    | Fábio (vendedor)  | OWNER    | icp_brasil       |
    | Helena (compradora)| BUYER   | icp_brasil       |
    | Carla (testemunha)| WITNESS | email             |
  E envia para assinatura
  Quando todos assinam via Clicksign
  Então o status do contrato vira "SIGNED" → "ACTIVE"
  E o deal na esteira avança para "Concluído"

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 10: Comissão calculada e paga
  # ──────────────────────────────────────────────────────────────────────
  Dado que a venda fechou em R$ 800.000,00 com 6% de comissão
  Então a comissão total = R$ 48.000,00
  E é dividida: 40% imobiliária (R$ 19.200) + 60% corretor (R$ 28.800)
  Quando Eliane registra o recebimento de R$ 800k em "/financeiro" aba "Lançamentos"
  E gera comissão de Carla
  Então `transferService.create()` cria um repasse de comissão a Carla

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 11: Repasse do valor da venda a Fábio
  # ──────────────────────────────────────────────────────────────────────
  Quando Eliane cria repasse a Fábio com:
    | item                | valor              |
    | bruto               | R$ 800.000,00      |
    | comissão imobiliária| R$ 19.200,00       |
    | comissão corretor   | R$ 28.800,00       |
    | IRRF                | (se aplicável)     |
    | líquido             | R$ 752.000,00      |
  Quando Bruno aprova e Eliane processa
  Então Fábio recebe a transferência
  E recebe comprovante em PDF

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 12: Emissão de NFS-e da comissão
  # ──────────────────────────────────────────────────────────────────────
  Quando Eliane acessa "/fiscal" e clica em "Ir para Emissão" (NFS-e)
  E configura serviço = "Intermediação Imobiliária", valor = R$ 48.000
  Então `POST /fiscal/nfse` é chamado
  E a nota é emitida com sucesso
  E vejo o toast "Redirecionando para emissão de NFS-e..."

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 13: Atualização do status do imóvel
  # ──────────────────────────────────────────────────────────────────────
  Quando Bruno acessa "/imoveis/{id}" e muda status para "Vendido"
  Então o badge fica vermelho (`status-critical`)
  E o imóvel é removido das listas públicas (portais)

  # ──────────────────────────────────────────────────────────────────────
  # Etapa 14: DIMOB anual reflete a venda
  # ──────────────────────────────────────────────────────────────────────
  Quando ao final do ano, Eliane acessa "/fiscal" e clica em "Gerar DIMOB"
  Então o relatório anual inclui a venda do imóvel
  E `POST /fiscal/dimob/generate` é executado
  E vejo o toast "DIMOB gerada com sucesso!"

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — VENDA FINANCIADA (CRÉDITO IMOBILIÁRIO)
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-venda @variacao @financiamento
Cenário: Variante — venda financiada com aguardar liberação do banco
  Dado que Helena financia parte da compra
  Quando a análise inclui aprovação de crédito junto ao banco
  Então o estágio "Análise" fica em loop até receber confirmação
  E o contrato só avança quando o banco libera o financiamento
  E a comissão é paga apenas após liberação do valor

# ════════════════════════════════════════════════════════════════════════════
# VARIAÇÃO — VENDA COM CÔNJUGE OBRIGATÓRIO
# ════════════════════════════════════════════════════════════════════════════

@e2e @jornada-venda @variacao @conjuge
Cenário: Variante — vendedor casado sem cônjuge cadastrado bloqueia
  Dado que Fábio é casado em regime de comunhão
  E o cônjuge não está cadastrado no lead
  Quando Carla tenta avançar o deal de "Análise" para "Contrato"
  Então o backend retorna erro de validação
  E vejo o toast "É necessário cadastrar o cônjuge…"
  E o card volta para "Análise"
