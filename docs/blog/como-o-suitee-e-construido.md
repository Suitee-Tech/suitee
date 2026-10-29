# Por dentro do Suitee: como uma plataforma imobiliária inteira é construída sem virar um labirinto

*Um passeio pela arquitetura de um SaaS que conecta CRM, contratos, financeiro, portal do cliente, sites públicos e IA — e pelas decisões que mantêm tudo isso coerente.*

---

Uma transação imobiliária raramente começa e termina em uma tela. Ela nasce em um lead, passa por uma visita, vira proposta, entra em uma esteira de negociação, produz um contrato, depende de assinaturas, gera cobranças, alimenta o portal do cliente e, em algum momento, precisa aparecer para o mundo em um site público.

O Suitee existe para organizar esse caminho inteiro. Não é apenas um CRM com um módulo financeiro acoplado: é uma plataforma B2B multiempresa em que cada parte da jornada tem um dono claro, uma fonte de verdade e uma forma de conversar com as outras partes.

Este texto é um retrato de como essa engrenagem foi construída — e, principalmente, das escolhas que permitem que ela cresça sem se transformar em um emaranhado de serviços que ninguém entende.

## Um monorepo, vários produtos

A primeira impressão ao abrir o repositório é que existe muita coisa junta. E existe mesmo: o painel administrativo, o site público, a API, os serviços de domínio, a camada de IA, os componentes de infraestrutura e a documentação vivem no mesmo lugar.

Isso não significa um monólito. Significa um **monorepo com fronteiras explícitas**.

Do lado do backend, cada domínio tem seu próprio serviço em Go: autenticação, núcleo imobiliário, CRM, negócios e contratos, financeiro, comunicação, calendário, operações, assinatura, sites e a camada de IA. Na frente, há duas experiências distintas: o **Toka**, painel em React/Vite onde a imobiliária opera, e o **toca-web**, aplicação Next.js + Payload que entrega a vitrine pública de cada imobiliária.

Um mapa simplificado ajuda a enxergar o desenho:

```text
Navegador / Portal do cliente / Site público
                    │
                 Traefik
                    │
                 Gateway
        ┌───────────┼───────────────┐
      Auth         Core            CRM
        │           │                │
      Deal ──── Financial ────── Calendar
        │           │                │
   Signature     Comm / Portal    Sites
        └───────────┴────────────────┘
              Postgres + RabbitMQ
```

O monorepo torna mudanças de contrato mais visíveis. Se um evento muda, o consumidor está do lado; se uma rota muda, o frontend está do lado; se uma migration entra, o serviço que depende dela também está. A vantagem é coordenar a evolução sem descobrir o impacto tarde demais.

A disciplina vem de outra parte: cada serviço é empacotado em sua própria imagem, tem seu próprio ciclo de vida e só acessa os outros por HTTP interno ou por eventos. **Compartilhar repositório não é compartilhar banco, memória ou deploy.**

## O gateway é a alfândega — não o cérebro

Toda chamada do painel entra pelo gateway. Ele resolve autenticação, CORS, roteamento e parte das regras de acesso antes de encaminhar a requisição para o serviço responsável.

Essa posição privilegiada poderia transformar o gateway no lugar onde todo o negócio acontece. O desenho evita isso. Ele é uma alfândega: confere identidade, permissões e contexto de empresa, aplica limites e entrega a requisição ao dono do domínio. A regra de negócio fica no serviço que entende daquele assunto.

O contexto de tenant viaja no JWT e é propagado para a chamada interna. Cada serviço valida o que precisa validar de novo. O gateway reduz superfície de ataque; não é a única barreira de segurança.

Há uma consequência importante desse modelo: uma rota nova só existe de ponta a ponta quando o serviço, a permissão e o roteamento estão alinhados. Isso parece burocracia até o dia em que uma permissão muda de lugar e você precisa saber exatamente quem ainda depende dela.

## Um Postgres, vários schemas, uma empresa por requisição

O Suitee usa Postgres — no Supabase — com uma decisão pragmática: **um banco físico, schemas separados por domínio**.

Em vez de quinze bancos independentes, cada serviço tem seu schema (`auth`, `core`, `crm`, `deal`, `financial`, entre outros) e suas próprias tabelas. O modelo de dados é flexível, com JSONB para os agregados que evoluem rápido, e relacional onde a consistência é inegociável.

É uma escolha de engenharia com trade-offs claros. Ganha-se simplicidade operacional, backup único, transações locais e menos infraestrutura para manter. Perde-se parte da autonomia radical de banco por serviço. Para o estágio e o tamanho da operação, a troca faz sentido — desde que a fronteira seja respeitada no código.

O isolamento entre imobiliárias não é uma convenção de query. Ele é uma camada de segurança:

- o `tenant_id` vem do token e do contexto da requisição;
- as tabelas multi-tenant têm RLS (Row Level Security);
- as roles de aplicação são separadas das roles de serviço;
- operações privilegiadas usam credenciais próprias e nunca chegam ao navegador.

A pergunta que guia esse desenho é simples: se uma query esquecer o filtro de empresa, o banco ainda impede o vazamento? Em um SaaS imobiliário, onde uma empresa não pode ver o estoque, os leads ou os contratos de outra, essa resposta precisa ser “sim”.

## Síncrono para responder; assíncrono para propagar

Nem tudo precisa acontecer dentro da mesma requisição.

Quando o corretor abre a esteira ou consulta um contrato, ele quer uma resposta imediata. HTTP resolve isso. Mas quando um contrato é assinado, uma série de consequências precisa acontecer: o financeiro gera cobranças, a comunicação avisa as partes, o portal atualiza a visão do cliente, a assinatura arquiva o PDF.

Fazer tudo isso de forma síncrona transformaria uma assinatura em uma corrente de dependências. O Suitee usa eventos para desacoplar esses efeitos:

```text
contract.signed
   ├── financial  → gera cobranças e recebíveis
   ├── comm       → notifica cliente e imobiliária
   ├── portal     → atualiza a visão do cliente
   └── signature  → consolida o documento assinado
```

O barramento é RabbitMQ. A publicação não é ingênua: há outbox transacional para não perder eventos entre o commit do banco e o publish, retry com backoff, deduplicação por consumidor e DLQ para inspeção. Idempotência não é um detalhe — é o que permite reprocessar sem duplicar uma cobrança ou um documento.

O outro lado dessa moeda é a **consistência eventual**. A tela pode mostrar um contrato assinado antes de o financeiro já ter criado todas as parcelas. Por isso a experiência precisa saber esperar, reconciliar e explicar. Um sistema orientado a eventos não é só uma decisão de backend; é uma decisão de produto.

## A esteira é uma saga com consequências reais

A esteira digital é o coração do negócio. Nela, proposta, aceite, contrato, assinatura e financeiro se encontram.

O serviço de negócios orquestra o ciclo, mas não é dono de tudo. Ele guarda propostas, versões de minuta, signatários e o estado do contrato. A geração do PDF, a criação do envelope de assinatura e a cobrança pertencem a outros serviços.

Isso produz um fluxo que se parece mais com uma **saga** do que com uma transação de banco. Cada etapa tem um estado, uma compensação possível e um ponto de reconciliação. Um envelope cancelado não pode deixar o contrato preso; uma nova versão de minuta precisa preservar o histórico; um novo envio deve usar os dados atualizados das partes, não um retrato velho.

É nesse ponto que arquitetura encontra operação. A pergunta “como regerar o contrato depois de cancelar a assinatura?” não é apenas uma feature de tela: é uma regra sobre o que pode ser reenviado, o que precisa ser invalidado e o que nunca pode ser apagado. O sistema precisa ser seguro por padrão e recuperável por desenho.

## Dois frontends, uma mesma ideia de marca

O painel e o site público não são a mesma aplicação, e isso é intencional.

O **Toka** é uma SPA feita para operação: densidade de informação, formulários, kanban, financeiro, permissões. Usa React, Vite, TypeScript e uma camada de theming que permite que cada imobiliária tenha sua identidade visual sem duplicar código.

O **site público** tem outro conjunto de exigências: SEO, renderização no servidor, metadata por página, sitemap, robots, tempo de carregamento e isolamento de host. Por isso ele vive em Next.js + Payload, atrás de um domínio próprio por imobiliária.

A ponte entre os dois é uma projeção. O estoque canônico está no núcleo da plataforma; o site não consulta o banco operacional a cada visita. O serviço de sites mantém a configuração da vitrine, publica os imóveis permitidos, registra visualizações e entrega os leads de volta ao CRM.

Quem publica um imóvel continua fazendo isso no painel. O site é consequência — não um segundo cadastro.

## HTTPS automático para cada imobiliária

Um SaaS multi-tenant com site próprio precisa resolver um problema chato e crítico: cada cliente tem um host, e cada host precisa de certificado.

O Suitee gera os routers do Traefik dinamicamente a partir dos sites habilitados. Um sincronizador escreve a configuração, o Traefik descobre o host e o ACME emite o certificado. Criar, renomear ou desligar uma imobiliária não exige um comando manual por tenant.

O painel não entrega um link quebrado enquanto isso acontece. Ele consulta o estado de prontidão do host, verifica o certificado e a resposta da home, e só libera “Abrir site” e “Copiar link” quando o endereço está realmente seguro. É uma pequena decisão de UX que evita uma classe inteira de suporte: o cliente clicando em um endereço que o navegador bloqueia.

## IA com ferramentas, não com uma senha do banco

A camada de inteligência não é um chatbot pendurado na lateral. Ela participa do sistema por ferramentas explícitas.

O `toca-ai` conversa com o modelo, mantém contexto e orquestra chamadas. O `toca-mcp` expõe ferramentas de leitura e escrita com metadados de domínio, permissão e confirmação. A IA não recebe acesso irrestrito ao Postgres; ela descobre o que pode fazer, chama a ferramenta adequada e respeita as mesmas regras de autorização de um usuário.

Leituras podem ser automáticas. Escritas exigem confirmação humana e passam pelo fluxo de ação da interface. A permissão do catálogo continua valendo: a IA não é um superusuário.

Há ainda o conhecimento operacional. A Central de Ajuda é uma fonte única de documentação em Markdown, consumida pela página `/ajuda` e pelas ferramentas `search_help` e `get_help_topic` do MCP. O mesmo texto que orienta o usuário alimenta a resposta da Suitee IA. Quando a documentação muda, as duas superfícies mudam juntas.

## Entrega: uma release é um compromisso

A infraestrutura é direta: VPS Hostinger, Docker Compose, Traefik na borda, imagens identificadas por SHA e um pipeline de deploy por SSH/rsync.

O detalhe importante não é a ferramenta, é o contrato de entrega. A release:

1. valida a árvore e congela uma SHA imutável;
2. sincroniza o código sem levar segredos e estado local;
3. constrói as imagens próprias;
4. aplica a stack e espera readiness;
5. executa smoke público;
6. promove a release ou faz rollback para a última versão saudável.

Migrations são um gate separado. Schema e RLS não são “só mais um passo do deploy”; eles têm validação e ledger próprios. Em um sistema que guarda contratos e dinheiro, essa separação é menos burocracia e mais controle de risco.

A observabilidade fecha o ciclo: métricas Prometheus, dashboards Grafana, logs Loki/Promtail, traces OpenTelemetry/Jaeger, auditoria de operações sensíveis e captura de erros do cliente. Não para ter telas bonitas, mas para responder com precisão quando alguém pergunta por que uma cobrança não apareceu ou por que um site não abriu.

## O que aprendi construindo (e mantendo) isso

**1. Microsserviços não são o objetivo. Fronteiras são.**
Um monorepo com quinze serviços pode ser mais fácil de manter do que um monólito bagunçado — ou pode ser um monólito distribuído. A diferença está em quem é dono de cada dado e em quão explícitos são os contratos.

**2. Um banco compartilhado pode ser pragmático.**
Separar schemas e aplicar RLS compra simplicidade operacional sem abrir mão do isolamento lógico. O perigo não é o banco ser um só; é a fronteira existir apenas na cabeça de quem escreveu o código.

**3. Consistência eventual é uma decisão de produto.**
Se o usuário vê o contrato assinado antes de a cobrança existir, a interface precisa saber disso. Eventos resolvem acoplamento, mas transferem complexidade para a experiência.

**4. Segurança precisa estar em todas as camadas.**
JWT no gateway, permissão no serviço, RLS no banco, credencial de serviço fora do navegador. Quando uma delas falha, as outras ainda precisam segurar.

**5. IA boa é IA com limites.**
Ferramentas explícitas, permissões reais, confirmação para escrita e uma base de conhecimento única são mais valiosas do que um modelo que “sabe tudo” e não pode ser auditado.

**6. Documentação é infraestrutura.**
Em um sistema com tantas integrações, o documento que descreve o fluxo não é enfeite: é o que permite que a próxima pessoa — ou a próxima IA — não recomece do zero.

---

O Suitee não é interessante porque usa Go, React, RabbitMQ ou IA. Essas são ferramentas. O que o torna um sistema é a maneira como as partes concordam em conversar: um gateway que não vira déspota, serviços que têm donos, um banco que protege o inquilino, eventos que carregam consequências e uma interface que não promete o que o backend ainda não confirmou.

No fim, construir uma plataforma imobiliária inteira é menos sobre empilhar tecnologias e mais sobre desenhar contratos. A arquitetura é o conjunto de promessas que o sistema faz — e consegue cumprir — quando ninguém está olhando.

---

*Este texto foi baseado na documentação de arquitetura e nas decisões registradas no repositório do Suitee.*
