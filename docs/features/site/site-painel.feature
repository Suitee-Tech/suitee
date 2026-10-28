# Feature: Painel do site de imóveis e integração com Toka

```gherkin
# language: pt
Funcionalidade: Configuração da vitrine e leitura dos resultados no painel
  Como administrador da imobiliária
  Quero configurar o site de imóveis e acompanhar o desempenho dos anúncios
  Para publicar meu estoque com a minha marca e gerar leads

  Contexto:
    Dado que estou autenticado no painel da imobiliária
    E tenho a permissão "sites:read"

  @site @rota
  Cenário: Menu e rota do site
    Então vejo o item "Site de imóveis" em Portfólio & Negócios
    E a rota "/site" é acessível com "module:portfolio" e "sites:read"
    E quem não tem "sites:read" não vê o item nem abre a rota

  @site @isolamento
  Cenário: Trocar de empresa isola a configuração do site
    Dado que tenho acesso a duas imobiliárias
    Quando troco de empresa no seletor do painel
    Então o slug, o nome, a identidade e os leads do site mudam para a empresa ativa
    E o cache da empresa anterior não é reutilizado
    E cada vitrine mantém seu próprio host público

  @site @configuracao
  Cenário: Ativar o site de imóveis e escolher a marca
    Dado que o site ainda não foi criado
    Quando informo o nome "Imobiliária Cariri"
    E escolho a marca "imobiliaria-cariri"
    Então vejo o preview "https://imobiliaria-cariri.imoveis.suitee.com.br"
    E nenhum texto do painel usa "sites.suitee"
    E ao salvar com "sites:write" o site fica ativo
    E o tenant correspondente é provisionado no Payload
    E o estoque já cadastrado é projetado no Payload em background

  @site @validacao
  Cenário: Marca inválida é recusada com feedback no campo
    Quando informo "admin"
    Então vejo "Essa marca é reservada."
    E o botão de salvar fica desabilitado
    Quando informo uma marca já usada por outra imobiliária
    Então o servidor responde 409 e vejo que a marca está em uso

  @site @payload
  Cenário: Falha ao provisionar o Payload não deixa o site "meio ligado"
    Dado que o Payload está indisponível
    Quando salvo com o site ativo
    Então vejo um erro
    E o site não fica ativo no banco

  @site @slug
  Cenário: Slug da vitrine é único e semântico
    Dado que informo "Imobiliária Cariri" como marca
    Então o painel sugere "imobiliaria-cariri"
    E o servidor recusa slug reservado, numérico ou malformado com 400
    E um slug já usado por outra imobiliária retorna 409 e aparece no campo
    E um slug derivado em conflito recebe sufixo numérico

  @site @branding @erro
  Cenário: Erro de identidade é validado antes do Payload
    Dado que informo uma cor primária fora do formato #RRGGBB
    Quando tento salvar a identidade
    Então vejo o erro no próprio painel
    E o botão de salvar fica desabilitado
    E o servidor responde 400 com o campo branding.primary_color, nunca 500
    E uma frase de destaque acima de 160 caracteres também é recusada
    E cores omitidas preservam as cores já publicadas

  @site @tls @publicacao
  Cenário: Painel só libera o site depois de TLS e publicação
    Dado que acabei de criar ou atualizar um site
    Quando abro a página do site no painel
    Então vejo "Publicando seu site com segurança"
    E os botões "Abrir site" e "Copiar link" ficam bloqueados
    E o painel consulta o certificado e a primeira resposta HTTP do host
    Quando o certificado está válido e a home responde 200
    Então vejo "Site publicado com HTTPS válido"
    E os botões de abrir/copiar são liberados automaticamente
    E não preciso recarregar a página

  @site @branding @logo
  Cenário: Logo da empresa é aplicado automaticamente quando a vitrine não tem logo
    Dado que a empresa tem logo em Configurações e a vitrine ainda não tem logo
    Quando abro o painel /site
    Então o logo da empresa é aplicado e persistido na vitrine
    E se a empresa não tiver logo, o site público usa a logo da Suitee
    E não há nome, contato, cor ou logo mockado da Cariri no código

  @site @tls @publicacao
  Cenário: Painel só libera o site depois de TLS e publicação
    Dado que acabei de criar ou atualizar um site
    Quando abro a página do site no painel
    Então vejo "Publicando seu site com segurança"
    E os botões "Abrir site" e "Copiar link" ficam bloqueados
    E o painel consulta o certificado e a primeira resposta HTTP do host
    Quando o certificado está válido e a home responde 200
    Então vejo "Site publicado com HTTPS válido"
    E os botões de abrir/copiar são liberados automaticamente
    E não preciso recarregar a página

  @site @branding @logo
  Cenário: Logo da empresa preenche a identidade do site
    Dado que a empresa tem logo em Configurações
    Quando abro "Identidade visual" do site
    Então o campo de logo vem preenchido com o logo da empresa
    E ao salvar o logo é publicado no cabeçalho, rodapé e favicon

  @site @branding
  Cenário: Reutilizar a identidade visual do painel
    Dado que configurei cores e logo em Configurações > Aparência
    Quando clico em "Usar identidade do painel"
    Então as cores, o logo e a frase de destaque são preenchidos
    E ao salvar, o branding é replicado no Payload

  @site @paginas
  Cenário: Editar as três páginas institucionais
    Quando abro a aba "Sobre"
    E informo título, subtítulo e conteúdo
    E clico em "Publicar página"
    Então a página "about" é gravada em "sites.pages"
    E o conteúdo é replicado no Payload
    E o cache ISR do host é revalidado

  @site @desligar
  Cenário: Desligar o site tira a vitrine do ar
    Quando desligo o site
    Então o tenant é desligado também no Payload
    E o host público responde 404
    E os anúncios deixam de ser publicados na projeção
    E as métricas históricas continuam disponíveis no painel

  @site @religar
  Cenário: Religar o site projeta o estoque atual
    Dado que o site estava desligado
    Quando ligo o site novamente
    Então o backfill pagina o estoque do toca-core
    E cada imóvel publicado é reprojetado
    E imóveis em rascunho continuam fora da vitrine

  @site @contato
  Cenário: Contato da empresa aparece no site
    Dado que Configurações da empresa tem e-mail, telefone, WhatsApp, endereço e CRECI
    Quando abro "Contato no site"
    Então os campos vêm preenchidos com esses dados
    E "Usar dados da empresa" restaura os valores canônicos
    E ao salvar, o contato é replicado em "tenants.contact" no Payload
    E o rodapé, o card do imóvel e o botão de WhatsApp exibem o CRECI e o contato

  @site @metricas
  Cenário: Painel mostra os agregados da vitrine
    Então vejo "Visualizações (7d)", "Leads (7d)", "Imóveis publicados" e "Imóveis na vitrine"

  @site @leads
  Cenário: Painel mostra os últimos leads do site
    Dado que a vitrine recebeu leads
    Quando abro "/site"
    Então vejo os cinco leads mais recentes
    E vejo o status "No CRM" para leads processados
    E consigo abrir o lead canônico em "/leads/{crm_lead_id}"

  @site @sincronizar
  Cenário: Reprojetar a vitrine sob demanda
    Quando clico em "Sincronizar"
    Então o toca-sites inicia o backfill em background
    E o painel confirma "Sincronização da vitrine iniciada"

  @site @link
  Cenário: Copiar e abrir o endereço do site
    Então "Copiar link" copia o host comercial
    E "Abrir site" abre a vitrine em nova aba

  @imovel @performance
  Cenário: Detalhe do imóvel mostra Performance Web real
    Dado que o imóvel está publicado no site
    Quando abro "/imoveis/{id}"
    Então vejo o card "Performance Web" com status "Ativo"
    E vejo "Visualizações (7d)" e "Leads gerados (7d)" lidos do toca-sites
    E vejo o CTA "Abrir anúncio no site"

  @imovel @performance @vazio
  Cenário: Imóvel não publicado mostra o card como rascunho
    Dado que o imóvel não está publicado no site
    Então o card mostra "Rascunho"
    E não existe link para uma URL que responderia 404

  @imovel @link
  Cenário: Link canônico no cabeçalho do imóvel
    Dado que o imóvel está publicado
    Então vejo o botão "Ver no site"
    E ele abre a URL do host comercial em uma nova aba
    E quem não tem "sites:read" não vê o botão

  @imovel @publicar
  Cenário: Mudar o status para Anunciado publica no site
    Quando altero o status do imóvel para "Anunciado"
    Então o painel grava status "published" e publication_status "published"
    E o toca-core emite "property.updated"
    E o toca-sites publica a projeção e emite "site.listing.published"
    E vejo o imóvel na vitrine sem passo extra

  @imovel @publicar
  Cenário: Controlar a publicação no site sem alterar o status comercial
    Dado que o imóvel está "Anunciado"
    Quando desligo "Publicar no site"
    Então publication_status volta para "draft"
    E o anúncio sai da vitrine, mas o imóvel continua no portfólio
    Quando ligo novamente
    Então o anúncio volta a aparecer na vitrine

  @portal @convite
  Cenário: Convidar o lead do site para o portal
    Dado que o lead do site tem e-mail
    Quando clico em "Convidar para Portal" no detalhe do lead
    Então o toca-crm garante a conta de cliente no toca-auth
    E o lead é vinculado ao account_id
    E o convite chega na caixa local do Mailpit em `http://localhost:54324`
    E o link abre `/portal/login` com o e-mail preenchido

  @portal @imoveis @backfill
  Cenário: Lead antigo do site recebe o contexto do imóvel
    Dado que o lead foi criado antes do snapshot de imóvel no CRM
    Quando a migration de backfill roda
    Então o CRM recebe property_interest e recommended_property_snapshot
    E o portal mostra o imóvel em "Imóveis do atendimento"

  @portal @imoveis
  Cenário: Imóveis do atendimento mostra o imóvel que gerou o lead
    Dado que o lead do site tem imóvel recomendado
    Quando abro "/portal/imoveis"
    Então vejo o imóvel com o selo "Sugestão do corretor"
    E vejo o link "Ver anúncio no site"
    E a falha da consulta de locações não substitui a lista por um erro 504
    E o comprador não dispara "/client-portal/rentals"

  @portal @otp
  Cenário: Entrar no portal com o código do lead do site
    Dado que o lead do site foi convidado
    Quando peço o código em `/portal/login` e informo o OTP recebido
    Então sou autenticado no portal
    E vejo o imóvel do site em "Sugestões do seu corretor"
    E o lead mantém o interesse e o corretor da imobiliária

  @portal @cartao
  Cenário: Portal identifica a imobiliária do deal
    Dado que a imobiliária do negócio tem site ativo
    Quando abro o deal no portal
    Então vejo o cartão "Site da imobiliária" com o nome e a cor da marca
    E "Visitar site" abre o host comercial da imobiliária do deal

  @portal @cta
  Cenário: Cliente vê o CTA no portal apenas para a imobiliária do deal
    Dado que o imóvel do meu negócio está publicado na vitrine da imobiliária do negócio
    Quando abro o detalhe do imóvel no portal
    Então vejo "Ver anúncio no site"
    E o link aponta para o host comercial da imobiliária
    E não vejo estoque de outra imobiliária

  @portal @cta @rascunho
  Cenário: Sem publicação não há CTA
    Dado que o imóvel não está publicado na vitrine da imobiliária do negócio
    Então o CTA "Ver anúncio no site" não aparece

  @seguranca @tenant
  Cenário: APIs do painel são tenant-scoped
    Dado que sou do tenant A
    Quando chamo "GET /api/v1/sites/me"
    Então recebo apenas o site do tenant A
    E nunca os dados do tenant B

  @seguranca @permissao
  Cenário: Papel cliente não acessa as rotas de gestão
    Dado que meu papel funcional é "cliente"
    Quando chamo "PUT /api/v1/sites/me"
    Então recebo 403
```
