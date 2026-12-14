# 🏢 Suitee Platform

**Plataforma moderna de gestão imobiliária baseada em microsserviços.**

![Fluxo principal do Suitee — Painel, CRM, Imóveis, Esteira Digital, Portal do Cliente, Assinatura Eletrônica e Financeiro](./docs/assets/suitee-main-flow-10s.gif)

*Captura de 10 segundos do fluxo principal: painel executivo, CRM de leads, portfólio de imóveis, agenda, esteira digital com proposta e comissão, portal do cliente, assinatura eletrônica (Documenso) e painel financeiro.*

<details>
<summary>📸 Ver capturas por etapa do fluxo principal (12 telas)</summary>

| Etapa | Captura |
|---|---|
| **1. Painel Executivo** | ![Painel Executivo](./docs/assets/screenshots/01-painel-executivo.png) |
| **2. Gestão de Leads (CRM)** | ![Gestão de Leads](./docs/assets/screenshots/02-leads-crm.png) |
| **3. Estoque de Imóveis** | ![Estoque de Imóveis](./docs/assets/screenshots/03-imoveis-portfolio.png) |
| **4. Detalhes do Imóvel** | ![Detalhes do Imóvel](./docs/assets/screenshots/04-imovel-detalhe.png) |
| **5. Agenda de Visitas** | ![Agenda de Visitas](./docs/assets/screenshots/05-agenda-visitas.png) |
| **6. Esteira Digital (Kanban)** | ![Esteira Digital Kanban](./docs/assets/screenshots/06-esteira-kanban.png) |
| **7. Proposta e Split de Comissão** | ![Proposta e Split de Comissão](./docs/assets/screenshots/07-esteira-proposta.png) |
| **8. Prévia Financeira** | ![Prévia Financeira](./docs/assets/screenshots/08-esteira-previa-financeira.png) |
| **9. Portal do Cliente (Aceite)** | ![Portal do Cliente — Aceite da Proposta](./docs/assets/screenshots/09-portal-cliente-proposta.png) |
| **10. Minuta e Assinatura** | ![Minuta e Assinatura Eletrônica](./docs/assets/screenshots/10-contrato-assinatura.png) |
| **11. Contrato Assinado (`2/2`)** | ![Contrato Assinado no Portal](./docs/assets/screenshots/11-portal-contrato-assinado.png) |
| **12. Painel Financeiro** | ![Painel Financeiro Executivo](./docs/assets/screenshots/12-financeiro-painel.png) |

</details>

---

O **Suitee** é uma plataforma completa e modular projetada para simplificar a gestão imobiliária, englobando desde o CRM e atendimento de leads, até a esteira de propostas, geração de contratos e gestão financeira (comissões e recebíveis).

> [!TIP]
> **Quer testar ou hospedar o Suitee na nuvem?** Crie sua conta na Hostinger pelo link oficial de indicação ([**Criar conta na Hostinger (`REFERRALCODE=87WGINALDS4A`)**](https://www.hostinger.com/br?REFERRALCODE=87WGINALDS4A)) e siga o **[fluxo de hospedagem na VPS Hostinger](#-testar-e-hospedar-na-vps-hostinger)**.

## 🚀 Tecnologias

- **Backend**: Go 1.25+, RabbitMQ, Postgres (Supabase), Redis
- **Frontend**: React, Vite, TypeScript, TailwindCSS
- **Infraestrutura**: Docker, Docker Compose e deploy direto na Hostinger por SSH/rsync

## 🏗️ Estrutura de Microsserviços

O backend é orquestrado via Docker Compose, dividido por domínios de negócio:

| Serviço | Porta | Descrição |
|---------|-------|-----------|
| **Gateway** | `:8080` | Ponto de entrada único (API Gateway). |
| **Auth Service** | `:8081` | Autenticação, Autorização e Gestão de Usuários. |
| **Core Service** | `:8082` | Domínio Base (Propriedades, Configurações de Tenant). |
| **Financial Service**| `:8083` | Gestão Financeira (Comissões, Faturas, Pagamentos). |
| **CRM Service** | `:8084` | Gestão de Leads, Roleta de Corretores e Atendimento. |
| **Deal Service** | `:8085` | Esteira de Negócios, Propostas e Contratos. |
| **Comm Service** | `:8086` | Comunicação e Notificações (Email, SMS, In-app, WebSockets). |
| **Ops Service** | `:8087` | Operações, Vistorias e Manutenções. |
| **Calendar Service** | `:8088` | Agendamentos e Calendários. |
| **Portal Service** | `:8089` | Integrações com portais externos. |
| **MCP Service** | `:8090` | Ferramentas e contexto para automações/IA. |
| **AI Service** | `:8092` | Chat, prompts, tool calls e extração de documentos. |
| **Signature Service** | `:8093` | Clicksign, envelopes e geração de PDFs. |
| **Sites Service** | `:8094` | Vitrine pública das imobiliárias (projeção, views, leads e métricas). |
| **Site Web** | `:3000` | Payload 3 + Next SSR/SEO do site público (`{marca}.imoveis…`). |
| **OCR Service** | `:5001` interno | FastAPI/Docling para extração de PDF e imagem. |
| **Frontend (Toka)** | `:5173` | Aplicação web SPA em React. |

*(Nota: Consulte o `docker-compose.yml` para as portas exatas e serviços ativos).*

## 📖 Documentação

A documentação detalhada foi dividida por tópicos para facilitar a navegação.

👉 **[Acesse o Índice da Documentação](./docs/README.md)**

🧭 **Novo no código?** Comece pelo **[Guia do Projeto (`toca`)](./docs/GUIA-DO-PROJETO.md)** — compêndio da arquitetura, relacionamento entre as partes, trilha de leitura em 7 etapas, receitas práticas e armadilhas conhecidas.


### Grafo de conhecimento para IA

O projeto inclui uma integração local com o [Graphify](https://github.com/Graphify-Labs/graphify). O grafo conecta código Go/TypeScript, manifests e migrações SQL para fornecer contexto estrutural mais preciso aos assistentes de IA.

- [Guia e consultas principais](./graphify-out/README.md)
- [Relatório do grafo](./graphify-out/GRAPH_REPORT.md)
- Artefatos pesados (`graphify-out/graph.json`, `GRAPH_TREE.html`, `manifest.json`) são gerados localmente e ignorados no Git; rode os comandos abaixo após clonar para consultá-los.

Para instalar ou atualizar localmente:

```bash
python3 -m venv .venv
.venv/bin/pip install 'graphifyy[sql]'
.venv/bin/graphify install --project --platform codex
.venv/bin/graphify update .
```

### Tópicos Rápidos:
- 🩺 **[Diagnóstico Técnico Atual](./docs/ANALISE_DIAGNOSTICO.md)**
- ✅ **[TODO Consolidado e Priorizado](./docs/TODO.md)**
- 🏗️ **[Arquitetura do Sistema](./docs/architecture/system-overview.md)**
- 💻 **[Build, testes e deploy](./docs/development/build-test-deploy.md)**
- 🧪 **[Guia de Desenvolvimento e Testes](./docs/development/testing.md)**
- 🚀 **[Guia de Deploy (Hostinger)](./docs/deployment/hostinger.md)**
- 🏢 **[Visão de Produto e Domínio](./docs/product/plataforma-suite-imobiliarias.md)**

## 🛠️ Como Iniciar (Ambiente Local)

### Pré-requisitos
- [Docker](https://www.docker.com/) e Docker Compose
- [Go 1.25.2](https://golang.org/) (para desenvolvimento backend local)
- [Node.js 24.22.1](https://nodejs.org/) e [pnpm 10.15.0](https://pnpm.io/) (para desenvolvimento frontend local)
- [Supabase CLI 2.107.0](https://supabase.com/docs/guides/local-development/cli/getting-started) (Auth, Storage e Postgres locais)
- `make` (opcional, recomendado)

### 1. Configuração Inicial

Clone o repositório e configure as variáveis de ambiente:

```bash
cp .env.example .env
```
*(Edite o `.env` conforme necessário para o seu ambiente).*

### 2. Rodando os Serviços

Você pode utilizar o `Makefile` para gerenciar o ambiente de forma simples:

```bash
# Valida ferramentas e configuração antes de iniciar
make doctor ENV=local

# Constrói e inicia a stack, aguardando os healthchecks
make up ENV=local

# Acompanha somente o gateway
make logs ENV=local SERVICE=gateway

# Para os serviços sem remover os volumes
make down ENV=local
```

Se o banco já está configurado e você não quer iniciar o Supabase CLI, use
`make up ENV=local SUPABASE_LOCAL=0`.

Para a vitrine das imobiliárias (`/site`, Payload + Next, host
`{marca}.imoveis.localhost`), use os atalhos com preflight e smoke:

```bash
make sites-check   # .env, Docker, portas (Toka 3000 / Payload 3002) e host local
make sites-up      # Toka + gateway + toca-sites + toca-web (stack completa)
make sites-smoke   # health do Go/Next, host público e Payload Admin
make sites-url
make sites-mail    # caixa local (Mailpit) para convite e OTP do portal
```

`make sites-public-up` sobe só o site público. Detalhes, primeiro acesso e
`/etc/hosts` em [docs/development/run-local.md](./docs/development/run-local.md).

O MinIO local usa a imagem oficial no Quay com versão e digest fixos. Se um
download falhar e o Compose também listar `No such image` para outros serviços,
baixe novamente as imagens externas antes de repetir o `make up`:

```bash
docker compose --env-file .env -f docker-compose.yml --profile frontend pull --ignore-buildable
make up ENV=local SUPABASE_LOCAL=0
```

**Macs Apple Silicon (arm64).** `toca-ocr` e `clamav` usam imagens `linux/amd64`
(base do OCR pinada por digest), então o Docker imprime
`requested image's platform (linux/amd64) does not match the detected host
platform` e roda por emulação (Rosetta). O aviso é esperado e não impede o
boot — não declare `platform:` nesses serviços: com o image store do containerd
o `up --no-build` passa a tentar baixar a imagem do registry e falha.

Se o `make up` parar em `container toca-clamav-1 is unhealthy`, o `clamd` foi
morto por falta de memória — normalmente durante um build pesado (a imagem do
OCR chega a 14 GB) em Docker Desktop com ~6 GB de VM. O banco de assinaturas
agora vive no volume `clamav_db`, então basta reiniciar o serviço e repetir:

```bash
docker compose restart clamav
make up ENV=local
```

Em hosts apertados, `WAIT_TIMEOUT=600 make up ENV=local` dá mais folga ao gate
de health; `CLAMAV_MEMORY_LIMIT` (padrão `1g`) e `OCR_MEMORY_LIMIT` (padrão
`4g`) ajustam os tetos de memória desses dois containers.

**Build do OCR falhando com `429 Too Many Requests` do Hugging Face.** O build
do `toca-ocr` baixa os modelos do Docling (layout, tableformer, RapidOCR) e o
HF limita downloads anônimos repetidos. O script de download já tenta de novo
com espera crescente (até ~8 tentativas), mas se o limite persistir dá para
buildar sem baixar nada e usar os modelos que já estão no volume
`docling_models`:

```bash
SKIP_MODEL_DOWNLOAD=1 make up ENV=local
```

Isso só é seguro quando o volume já foi populado por um build anterior (ele
tem ~2 GB). Num ambiente novo, rode o build normal quando o rate limit passar.

## 🧠 Serviços de IA e documentos

O Compose principal inclui `toca-mcp`, `toca-ai`, `toca-ocr`, `toca-sites` e `toca-web`. O OCR é interno à rede Docker, é acessado sob demanda pelo serviço de IA e integra a cadeia de build/deploy de produção. Esses serviços exigem as variáveis descritas em `.env.example`.

O caminho operacional de publicação é o pipeline direto da Hostinger. Ele
sincroniza um snapshot Git write-once, constrói as imagens na VPS e só promove
a SHA depois do gate de migrations, readiness e smoke público; falhas após a
aplicação acionam o rollback da release pendente. Consulte o
[guia de deploy](./docs/deployment/hostinger.md).

### 3. Rodando o Frontend (Toka)

Para desenvolvimento frontend com Hot Module Replacement (HMR):

```bash
make frontend-install
cd toka && pnpm dev
```
O painel estará disponível em `http://localhost:5173`.

> **Alternativa com Docker:** `make up ENV=local` também constrói e inicia o
> frontend em `http://localhost:3000`.

## ☁️ Testar e Hospedar na VPS (Hostinger)

Se você quiser testar o **Suitee** online ou hospedar sua própria instância em nuvem, recomendamos provisionar uma **VPS na Hostinger** com Docker e Docker Compose.

> [!TIP]
> **Comece com sua conta e VPS Hostinger**  
> 👉 [**Criar conta na Hostinger com o código de indicação (`87WGINALDS4A`)**](https://www.hostinger.com/br?REFERRALCODE=87WGINALDS4A)  
> Link direto: `https://www.hostinger.com/br?REFERRALCODE=87WGINALDS4A`

```mermaid
flowchart LR
  A["1. Criar conta na Hostinger"] --> B["2. Contratar VPS KVM (4+ GB RAM)"]
  B --> C["3. Configurar SSH e DNS (app/api)"]
  C --> D["4. Instalar Docker e Compose"]
  D --> E["5. Clonar Suitee e configurar .env"]
  E --> F["6. Subir containers e validar"]
```

### Passo a passo para testar e hospedar

1. **Crie sua conta e escolha a VPS:**  
   Acesse **[https://www.hostinger.com/br?REFERRALCODE=87WGINALDS4A](https://www.hostinger.com/br?REFERRALCODE=87WGINALDS4A)**, crie sua conta e contrate um plano VPS **KVM** (recomendado **4 GB+ de RAM**, ex.: KVM 4, conforme [guia Hostinger](./docs/deployment/hostinger.md) e [provisionamento](./docs/deployment/hostinger-provisioning.md)). Ao provisionar, adicione sua chave pública SSH (`~/.ssh/id_ed25519.pub`) no **hPanel**.
2. **Aponte o DNS para o IP da VPS:**  
   No painel de DNS do seu domínio, crie registros **`A`** (ex.: `app` e `api`) apontando para o IPv4 da VPS (caso use Cloudflare, mantenha o proxy desativado para permitir emissão de certificado TLS).
3. **Prepare Docker e dependências na VPS:**  
   Conecte por SSH (`ssh root@<IP_DA_VPS>`) e instale Docker, Compose, Git, Make e rsync (para Alpine Linux, consulte [`scripts/setup-vps-alpine.sh`](./scripts/setup-vps-alpine.sh) e os passos de firewall/IPv6 em [`docs/deployment/hostinger-provisioning.md`](./docs/deployment/hostinger-provisioning.md)).
4. **Clone o repositório público e configure o `.env`:**  
   ```bash
   git clone https://github.com/Suitee-Tech/suitee.git suitee
   cd suitee
   cp .env.example .env
   ```
   Preencha o `.env` com seus domínios públicos, credenciais do Supabase (Auth, Postgres e Storage) e variáveis dos serviços.
5. **Valide e suba a aplicação:**  
   ```bash
   make doctor ENV=local
   make up ENV=local
   ```
   Para arquitetura completa com proxy Traefik, TLS automático, hardening de banco e checklist de produção, consulte os guias [`docs/deployment/hostinger.md`](./docs/deployment/hostinger.md), [`docs/deployment/hostinger-provisioning.md`](./docs/deployment/hostinger-provisioning.md) e [`docs/deployment/production-deploy.md`](./docs/deployment/production-deploy.md).

## 🔌 APIs e Swagger

Cada microsserviço expõe sua própria documentação Swagger gerada automaticamente.
*(Nota: O Gateway não agrega o Swagger, acesse diretamente a porta do serviço desejado)*

- **Auth**: [http://localhost:8081/api/v1/swagger/index.html](http://localhost:8081/api/v1/swagger/index.html)
- **Core**: [http://localhost:8082/api/v1/swagger/index.html](http://localhost:8082/api/v1/swagger/index.html)
- **Financial**: [http://localhost:8083/api/v1/swagger/index.html](http://localhost:8083/api/v1/swagger/index.html)
- **CRM**: [http://localhost:8084/api/v1/swagger/index.html](http://localhost:8084/api/v1/swagger/index.html)
- **Deal**: [http://localhost:8085/api/v1/swagger/index.html](http://localhost:8085/api/v1/swagger/index.html)
- **Comm**: [http://localhost:8086/api/v1/swagger/index.html](http://localhost:8086/api/v1/swagger/index.html)
- *(Outros serviços seguem o mesmo padrão, basta alterar a porta).*

## 📊 Ferramentas de Infraestrutura

Serviços de apoio que sobem automaticamente com `make up ENV=local`:

| Ferramenta | URL | Usuário / Senha Padrão | Descrição |
|------------|-----|-------------------------|-----------|
| **RabbitMQ** | [http://localhost:15672](http://localhost:15672) | `toca_mq_user` / `change-me` | Interface de mensageria |
| **Postgres (local opcional)** | `postgresql://localhost:5432` | `postgres` / `postgres` | Banco local (use `--profile local-db`) |
| **Redis** | `localhost:6379` | - | Cache e Filas em Memória |
| **MinIO (dev/local)** | [http://localhost:9001](http://localhost:9001) | `minioadmin` / `minioadmin` | S3 compatível (ex.: imgproxy e/ou testes locais) |

## 🤝 Como Contribuir

Para adicionar uma nova funcionalidade:
1. Identifique o serviço responsável (ou crie um novo usando o [Guia de Criação de Microsserviços](./docs/development/creating-microservices.md)).
2. Crie a entidade de domínio e o repositório correspondente.
3. Exponha os endpoints via Handler/Router.
4. Gere a documentação Swagger (`swag init`).
5. Atualize o `docker-compose.yml` se houver novas dependências de infraestrutura ou variáveis.
6. Atualize as rotas no **Gateway**.
