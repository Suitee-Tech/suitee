# Documentação de Deploy - Hostinger VPS (Docker + Traefik)

Este documento descreve a arquitetura, o fluxo de CI/CD e as configurações necessárias para realizar o deploy da plataforma **Toca** em um servidor VPS da Hostinger utilizando Docker Compose, Traefik (para SSL automático) e GitHub Actions.

---

## 1. Arquitetura da Infraestrutura

A plataforma foi migrada de uma arquitetura complexa da AWS (VPC, ALB, ECS) para uma infraestrutura otimizada em um único **VPS Hostinger (KVM 4)** rodando **Alpine Linux**.

### Componentes Principais:
* **Proxy Reverso (Traefik):** Responsável por receber o tráfego HTTP/HTTPS, rotear para os containers corretos com base no subdomínio (`app.` ou `api.`) e gerenciar automaticamente a emissão/renovação de certificados SSL via Let's Encrypt.
* **Frontend (React/Vite):** Containerizado usando Nginx, servido no subdomínio `app.*`.
* **API Gateway (Go):** Recebe requisições do subdomínio `api.*` e roteia internamente para os microserviços.
* **Microserviços (Go):** 9 serviços isolados (`toca-auth`, `toca-core`, `toca-financial`, etc.) que se comunicam exclusivamente pela rede interna do Docker, sem exposição à internet pública.
* **Bancos de Dados & Filas:** MongoDB (com ReplicaSet), Redis e RabbitMQ rodando em containers na rede interna.

---

## 2. Configuração Inicial do VPS (Alpine Linux)

Para preparar um novo VPS Alpine Linux para receber o deploy, execute os seguintes passos via SSH como usuário `root`:

### 2.1. Instalar Docker e Dependências
```bash
# Atualiza repositórios e instala pacotes básicos
apk update
apk add curl vim htop git docker docker-cli-compose

# Configura o Docker para iniciar com o sistema
rc-update add docker boot
service docker start

# Cria o diretório do projeto
mkdir -p ~/toca
```

### 2.2. Configurar o Firewall (Iptables)
O Alpine Linux possui um firewall rigoroso por padrão. É necessário liberar as portas HTTP (80) e HTTPS (443) para o Traefik funcionar:
```bash
iptables -A INPUT -p tcp --dport 80 -j ACCEPT
iptables -A INPUT -p tcp --dport 443 -j ACCEPT
/etc/init.d/iptables save
rc-update add iptables default
service iptables restart
```

---

## 3. Configuração de DNS (Hostinger Panel)

No painel de gerenciamento de DNS do seu domínio, crie dois registros do tipo **A**:

1. **Frontend:**
   * Tipo: `A`
   * Nome: `app`
   * Aponta para: `IP_DO_SEU_VPS`
   * Proxy (Cloudflare): Desativado (Somente DNS / Nuvem Cinza)

2. **API:**
   * Tipo: `A`
   * Nome: `api`
   * Aponta para: `IP_DO_SEU_VPS`
   * Proxy (Cloudflare): Desativado (Somente DNS / Nuvem Cinza)

*(Nota: O proxy do Cloudflare deve estar desativado nestes subdomínios para não conflitar com a geração de SSL do Traefik).*

---

## 4. Configuração do GitHub Actions (CI/CD)

O deploy é automatizado através do arquivo `.github/workflows/deploy-hostinger.yml`. 

### Fluxo de Deploy:
1. **Build:** O GitHub Actions compila o código e constrói as imagens Docker (Frontend e Microserviços).
2. **Push:** As imagens são enviadas para o **GitHub Container Registry (GHCR)**.
3. **Deploy:** O Actions conecta via SSH no VPS, transfere o arquivo `docker-compose.prod.yml`, gera o arquivo `.env` com os segredos, faz o login no GHCR, baixa as novas imagens (`docker compose pull`) e reinicia os containers (`docker compose up -d`).

### Segredos Necessários (GitHub Secrets)
Para o pipeline funcionar, você deve cadastrar os seguintes **Repository Secrets** no GitHub (`Settings > Secrets and variables > Actions`):

* **Autenticação SSH:**
  * `VPS_HOST`: IP do servidor VPS.
  * `VPS_USERNAME`: `root`
  * `VPS_SSH_PRIVATE_KEY`: Chave privada SSH gerada especificamente para o deploy (a chave pública deve estar no `~/.ssh/authorized_keys` do VPS).
* **Autenticação Docker (GHCR):**
  * `GHCR_PAT`: Um Personal Access Token do GitHub (Classic) com a permissão `read:packages`. Necessário para o VPS baixar imagens privadas.
* **Variáveis da Aplicação (.env):**
  * `JWT_SECRET`: Chave para assinatura de tokens.
  * `RABBITMQ_PASS`: Senha do RabbitMQ.
  * `PAYMENT_GATEWAY_API_KEY`: Chave de API financeira.
  * `EMAIL_API_KEY`: Chave do Resend/Serviço de Email.
  * `ACME_EMAIL`: Email do administrador para notificações do Let's Encrypt (SSL).

---

## 5. Dicas de Resolução de Problemas (Troubleshooting)

### Erro: `denied: denied` ou `manifest unknown` no Deploy
* **Causa:** O VPS não conseguiu autenticar no GitHub Container Registry para baixar imagens privadas.
* **Solução:** Verifique se o secret `GHCR_PAT` está válido e possui o escopo `read:packages`.

### Erro: Chrome exibe `ERR_CERT_AUTHORITY_INVALID` (TRAEFIK DEFAULT CERT)
* **Causa:** O Traefik não conseguiu gerar o certificado Let's Encrypt e usou um certificado falso. Isso ocorre geralmente se o DNS não propagou a tempo, se as portas 80/443 estão fechadas no firewall, ou se o container associado ao domínio está "unhealthy" (doente).
* **Solução:** 
  1. Valide as portas do firewall (`iptables -L -n`).
  2. Garanta que o container (ex: frontend) está com o healthcheck passando (`docker ps`).
  3. Apague o volume do certificado e reinicie o Traefik para forçar uma nova tentativa:
     ```bash
     cd ~/toca
     docker compose -f docker-compose.prod.yml down
     docker volume rm toca_letsencrypt_data
     docker compose -f docker-compose.prod.yml up -d
     ```

### Problemas com Healthcheck no Alpine Linux
* **Atenção:** Em imagens baseadas no Alpine (como o Nginx), o comando `wget http://localhost/` pode falhar pois ele tenta resolver em IPv6 (`::1`), enquanto o Nginx escuta em IPv4. 
* **Solução:** Sempre use IPs explícitos nos healthchecks (`http://127.0.0.1/`). Isso já está corrigido no arquivo `docker-compose.prod.yml` atual.

---

## 6. Comandos Úteis no VPS

Acesse o servidor via SSH e navegue até a pasta do projeto:
```bash
cd ~/toca
```

**Verificar status dos containers:**
```bash
docker compose -f docker-compose.prod.yml ps
```

**Ver os logs em tempo real (ex: API Gateway):**
```bash
docker compose -f docker-compose.prod.yml logs -f gateway
```

**Ver os logs de geração de SSL do Traefik:**
```bash
docker logs -f traefik
```

**Reiniciar toda a infraestrutura manualmente:**
```bash
docker compose -f docker-compose.prod.yml down
docker compose -f docker-compose.prod.yml up -d
```