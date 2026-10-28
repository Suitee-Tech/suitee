# Feature: Site público de imóveis (vitrine)

```gherkin
# language: pt
Funcionalidade: Vitrine pública da imobiliária
  Como comprador
  Quero abrir o site de imóveis da imobiliária pelo endereço dela
  Para encontrar anúncios com preço, fotos e um canal direto de contato

  Contexto:
    Dado que a imobiliária "Imobiliária Cariri" tem tenant "11111111-1111-4111-8111-111111111111"
    E a marca do site dela é "imobiliaria-cariri"
    E o site de imóveis está ativo

  @tls @automatico
  Cenário: Novo site ganha router TLS sem lista manual
    Dado que crio uma imobiliária e habilito o site pelo painel
    Quando o sincronizador do toca-sites roda
    Então o file provider do Traefik recebe um router com Host literal do slug
    E o Traefik emite o certificado do host automaticamente
    E ao desabilitar/remover o site o router é removido no próximo ciclo
    E nenhum comando de deploy é necessário por imobiliária

  @beta @seo @noindex
  Cenário: Beta não é indexado
    Dado que o ambiente é beta com SITE_NOINDEX=true
    Quando um buscador abre qualquer página da vitrine
    Então recebe X-Robots-Tag: noindex, nofollow, noarchive
    E o HTML tem meta robots noindex
    E robots.txt responde Disallow: /
    E sitemap.xml responde 404
    E em produção (SITE_NOINDEX=false) a indexação permanece liberada

  @seo @dados-estruturados
  Cenário: Metadados e dados estruturados da vitrine
    Dado que estou no site de uma imobiliária ativa
    Quando um buscador abre a home, uma coleção ou um anúncio
    Então vejo title e meta description únicos
    E canonical absoluto no host da imobiliária
    E Open Graph e Twitter Card com imagem e alt
    E JSON-LD de RealEstateAgent + WebSite com busca
    E o anúncio tem RealEstateListing + BreadcrumbList
    E sitemap.xml e robots.txt apontam para o host correto

  @seo @painel
  Cenário: Painel controla o SEO das páginas institucionais
    Quando edito "Título de SEO" e "Descrição de SEO" de uma página
    Então os limites de 70/180 caracteres são respeitados
    E o site público usa esses valores no title e na meta description
    E se estiverem vazios, usa título e subtítulo da página

  @slug @imovel
  Cenário: Slug do imóvel é único e estável
    Dado que dois imóveis têm o mesmo título
    Quando são publicados no site
    Então o segundo recebe sufixo numérico no slug
    E o path /imoveis/{slug} continua único por imobiliária
    E o slug não muda quando apenas o título é editado

  @marca @logo @fallback
  Cenário: Logo da Suitee cobre a ausência de logo da imobiliária
    Dado que a imobiliária não tem logo configurado
    Quando abro o site público
    Então o cabeçalho, rodapé, card da imobiliária, favicon e og:image usam a logo da Suitee
    E o nome e a tagline usam os dados da empresa, com fallback "Suitee"/"Sua plataforma imobiliária"
    E se a URL do logo falhar, o componente troca para a logo da Suitee

  @marca @logo @contraste
  Cenário: Logo e cores da empresa são aplicados com contraste
    Dado que a imobiliária tem logo e cores definidas em Configurações
    Quando abro o site público
    Então o logo aparece no cabeçalho, rodapé e card da imobiliária
    E o favicon e o apple-touch-icon usam o logo
    E as cores claras/escamas são ajustadas para manter contraste AA
    E o hero e o CTA continuam legíveis

  @header @contato
  Cenário: Cabeçalho e rodapé conectam comprador e cliente
    Quando acesso a home
    Então vejo "Área do cliente" apontando para o portal
    E vejo o WhatsApp, o e-mail, o endereço e o CRECI da imobiliária no rodapé

  @favoritos
  Cenário: Comprador salva imóveis no navegador
    Quando toco no coração de um imóvel
    Então o imóvel fica salvo em "Favoritos" neste navegador
    E o contador do cabeçalho aumenta
    E consigo remover o favorito sem recarregar a página
    E a página de favoritos é "noindex"

  @detalhe @financiamento @futuro
  Cenário: Simulador de financiamento fica oculto por enquanto
    Dado que a ferramenta está desativada
    Quando abro o detalhe de um imóvel de venda
    Então não vejo "Simule o financiamento"
    E o componente permanece isolado para a futura integração bancária

  @detalhe @formulario
  Cenário: Formulário de interesse fica antes do card da imobiliária
    Quando abro o detalhe do imóvel
    Então o formulário "Tenho interesse neste imóvel" aparece primeiro
    E o card "Anunciado por" aparece depois, com contato e CRECI

  @detalhe @formulario @validacao
  Cenário: Formulário de interesse valida campos e aplica máscara
    Quando tento enviar sem nome, e-mail, telefone e consentimento
    Então vejo erros em cada campo e o foco vai para o primeiro inválido
    E o telefone é formatado como (00) 00000-0000 enquanto digito
    E e-mail inválido e telefone sem 10/11 dígitos são recusados
    E nome sem sobrenome é recusado no campo nome
    E o backend também recusa monônimo antes de gravar ou chamar o CRM
    E ao corrigir os dados o envio é permitido

  @detalhe @mobile @cta
  Cenário: CTA mobile leva ao formulário de interesse
    Quando abro o detalhe do imóvel em viewport mobile
    Então vejo "Falar no WhatsApp" e "Falar com a imobiliária" agrupados
    E o botão de contato aponta para #interesse
    E ao clicar sou levado ao formulário "Tenho interesse neste imóvel"
    E no desktop o CTA adicional não aparece, pois o formulário está na lateral

  @detalhe @whatsapp
  Cenário: WhatsApp contextual do imóvel
    Quando clico em "WhatsApp" no detalhe
    Então a mensagem já inclui o título e a URL do imóvel

  @colecoes @filtros
  Cenário: Home monta coleções dinâmicas a partir do portfólio
    Dado que a imobiliária tem imóveis publicados de venda, locação e apartamentos
    Quando abro a home
    Então vejo uma seção para cada coleção que tem estoque
    E cada seção mostra a contagem real e até 3 imóveis
    E coleções sem imóveis não aparecem
    E o link "Ver todos" abre a página filtrável da coleção

  @colecoes @paginas
  Cenário: Páginas de coleção têm filtros próprios
    Quando abro /venda
    Então o tipo de anúncio fica fixo em venda e não pode ser trocado
    E ainda posso filtrar por tipo de imóvel, cidade, busca e preço
    E a paginação e os chips preservam /venda
    Quando abro /apartamentos
    Então o tipo de imóvel fica fixo em apartamento
    E ainda posso alternar entre venda e locação
    E /aluguel, /casas, /terrenos e /comerciais seguem o mesmo contrato

  @filtros
  Cenário: Filtros ativos são visíveis e removíveis
    Quando acesso "/imoveis?listingType=sale&propertyType=house&city=Atibaia"
    Então vejo os chips "Venda", "Casa" e "Atibaia"
    E cada chip remove só o seu filtro
    E "Limpar tudo" volta para "/imoveis"

  @detalhe @compartilhar
  Cenário: Compartilhar o anúncio no detalhe
    Quando abro o detalhe do imóvel
    Então vejo "Compartilhar"
    E o clique usa o share nativo quando disponível ou copia o link canônico
    E vejo o CRECI da imobiliária no card "Anunciado por"

  @host @seo
  Cenário: Site resolvido pelo host comercial
    Quando acesso "https://imobiliaria-cariri.imoveis.suitee.com.br/"
    Então vejo a home com o nome fantasia "Imobiliária Cariri"
    E o canonical aponta para "https://imobiliaria-cariri.imoveis.suitee.com.br/"
    E não vejo a marca "suitee" como nome do site

  @host @seguranca
  Cenário: Host de produto não é vitrine
    Quando acesso "https://imobiliaria-cariri.sites.suitee.com.br/"
    Então recebo 404
    E nenhum tenant é resolvido

  @host @seguranca
  Cenário: Tenant nunca vem da querystring
    Quando acesso "https://outra.imoveis.suitee.com.br/?tenant=11111111-1111-4111-8111-111111111111"
    Então o site servido é o do host "outra"
    E não o do tenant informado na querystring

  @host @desligado
  Cenário: Site desligado responde como inexistente
    Dado que o site de imóveis está desligado
    Quando acesso "https://imobiliaria-cariri.imoveis.suitee.com.br/"
    Então recebo 404
    E não vejo mensagem de "site desligado"

  @vitrine
  Cenário: Listagem mostra apenas imóveis publicados
    Dado que a imobiliária tem 3 imóveis
    E 2 estão com status "published" e publication_status "published"
    E 1 está em rascunho
    Quando acesso "/imoveis"
    Então vejo 2 anúncios
    E o imóvel em rascunho não aparece
    E a paginação e os filtros de tipo, negócio, cidade e preço funcionam

  @detalhe @seo
  Cenário: Detalhe do anúncio tem SEO por imobiliária
    Dado que o imóvel "Apartamento 3 quartos no Centro" está publicado
    Quando acesso "/imoveis/apartamento-3-quartos-no-centro"
    Então o title é "Apartamento 3 quartos no Centro | Imobiliária Cariri"
    E og:site_name é "Imobiliária Cariri"
    E o JSON-LD é um RealEstateListing com seller "Imobiliária Cariri"
    E o canonical é absoluto no host da imobiliária

  @rascunho @seo
  Cenário: Imóvel despublicado não é indexável
    Dado que o imóvel foi despublicado no core
    Quando o evento "property.updated" é processado pelo toca-sites
    Então a projeção no Payload fica com status "unpublished"
    E a URL canônica responde 404
    E a página não é incluída no sitemap

  @sitemap
  Cenário: Sitemap e robots são por tenant
    Quando acesso "/sitemap.xml" no host da imobiliária
    Então só aparecem URLs canônicas daquele host
    E nenhuma URL de outra imobiliária
    E "/robots.txt" permite indexação da vitrine publicada

  @view
  Cenário: Beacon de visualização é registrado no toca-sites
    Dado que o anúncio está publicado
    Quando abro o detalhe do anúncio
    Então o site envia um pageview para "POST /api/v1/sites/public/views"
    E o tenant, o site e a listing usados são os do host
    E o pageview não é publicado no RabbitMQ

  @view @seguranca
  Cenário: View de anúncio não publicado é recusada
    Dado que o anúncio não está publicado
    Quando envio um beacon com o property_id dele
    Então recebo 404
    E nenhuma view é gravada

  @lead
  Cenário: Formulário de interesse cria lead na imobiliária do host
    Dado que o anúncio está publicado
    Quando preencho nome, e-mail, telefone, mensagem e aceito ser contatado
    Então recebo 201
    E o lead é gravado em "sites.leads" com o tenant do host
    E o lead é criado no CRM pelo HTTP interno
    E o CRM recebe o imóvel do site como interesse + recomendação (snapshot)
    E o evento "site.lead.received" é publicado
    E o lead local fica com status "processed"

  @lead @lgpd
  Cenário: Sem consentimento o formulário é recusado
    Quando envio o formulário sem aceitar ser contatado
    Então recebo 400 com o campo "accepted_contact"
    E nada é gravado

  @lead @bot
  Cenário: Honeypot descarta bots
    Quando envio o formulário com o campo invisível "website" preenchido
    Então recebo 202
    E nenhum lead é gravado
    E nenhuma chamada é feita ao CRM

  @lead @crm-fora
  Cenário: CRM indisponível não perde o contato
    Dado que o toca-crm está indisponível
    Quando envio um lead válido
    Então o lead é gravado localmente com status "failed"
    E o comprador ainda vê a confirmação
    E o evento "site.lead.received" não é publicado

  @lead @duplicado
  Cenário: Reenvio imediato não duplica lead
    Quando envio o mesmo e-mail duas vezes em menos de 10 minutos
    Então o segundo retorno é o lead existente com status "duplicate"
    E o CRM não recebe uma segunda criação

  @lead @isolamento
  Cenário: Não é possível criar lead para imóvel de outra imobiliária
    Dado que sou o site "imobiliaria-cariri"
    Quando envio um lead com o property_id de outra imobiliária
    Então recebo 404
    E nenhum lead é gravado

  @lead @rate-limit
  Cenário: Rajada anônima é limitada por host e IP
    Quando envio mais de 120 requisições públicas em um minuto do mesmo IP e host
    Então recebo 429 nas excedentes
    E a resposta traz "Retry-After"

  @cors @seguranca
  Cenário: Só a zona pública do sufixo configurado é aceita no CORS
    Quando o browser envia Origin "https://qualquer.example" para as rotas públicas
    Então recebo 403
    E Origin "https://imobiliaria-cariri.imoveis.suitee.com.br" é aceita
```
