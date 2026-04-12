# 🔐 Plano de Gestão Segura de Segredos (ENV e GitHub Secrets)

Este documento descreve o plano e as melhores práticas para armazenar, gerenciar e rotacionar credenciais, senhas e chaves de API (`.env` e GitHub Secrets) de forma segura na **Suitee Platform**.

---

## 🎯 Fase 1: Gestão Local (Desenvolvimento)

O objetivo é garantir que desenvolvedores tenham acesso às variáveis sem risco de vazar dados reais de produção no repositório.

### 1.1. O Arquivo `.env.example`
- **Regra de Ouro**: O arquivo `.env.example` deve conter **todas** as chaves usadas no projeto, mas **nenhum valor real** ou sensível.
- Deve conter valores dummy (ex: `DB_PASS=senha_local_aqui`) ou vazios.
- Sempre que um novo serviço exigir uma variável, atualize o `.env.example` imediatamente.

### 1.2. Prevenção no `.gitignore`
- O arquivo `.env`, `.env.local`, `.env.production` **deve estar** no `.gitignore`.
- Nunca commite o `.env` real (isso já é respeitado no projeto, mas a vigilância deve ser contínua).

### 1.3. Compartilhamento Seguro na Equipe
- **NÃO** envie arquivos `.env` com senhas de produção via WhatsApp, Slack, Discord ou e-mail.
- **Ferramenta Recomendada**: Utilize um cofre de senhas compartilhado (ex: **Bitwarden**, **1Password**) ou uma ferramenta dedicada a segredos de dev (ex: **Doppler**, **Infisical**) para armazenar o `.env` base da equipe.

---

## 🤖 Fase 2: Integração Contínua (GitHub Secrets)

Os segredos no GitHub Actions devem seguir o **Princípio do Menor Privilégio**: o GitHub só deve saber o que é estritamente necessário para rodar o pipeline (CI/CD).

### 2.1. O que armazenar no GitHub Secrets?
Apenas as credenciais necessárias para fazer o build, rodar testes e conectar-se ao servidor (Hostinger):
- `SSH_HOST`: IP do servidor de produção.
- `SSH_USERNAME`: Usuário do servidor (ex: `root` ou `deploy`).
- `SSH_PRIVATE_KEY`: Chave privada SSH (Ed25519 ou RSA) para acessar o servidor.
- `DOCKER_REGISTRY_PAT`: (Se aplicável) Token para puxar imagens privadas.

### 2.2. O que NÃO armazenar no GitHub Secrets?
- `DATABASE_URI`, `RABBITMQ_PASS`, `JWT_SECRET`, tokens da AbacatePay ou Resend. 
- *Motivo*: O GitHub Actions da Suitee faz deploy via SSH e executa `docker-compose up` no servidor. O servidor já possui o `.env` local, não sendo necessário passá-lo via GitHub Actions.

### 2.3. Uso de GitHub Environments
- Acesse as configurações do repositório: `Settings > Environments`.
- Crie ambientes como `Production` e `Staging`.
- Defina **regras de proteção** (ex: "Exigir aprovação manual" antes de fazer deploy para `Production`).
- Associe os Secrets específicos a cada ambiente.

---

## 🌍 Fase 3: Servidor de Produção (Hostinger VPS)

O servidor é o destino final dos segredos, devendo estar fortemente blindado.

### 3.1. Transferência Segura do `.env`
- Como enviar o `.env` de produção para a VPS pela primeira vez?
  - **Via SCP/SSH**: Use o terminal para copiar o arquivo criptografado de ponta a ponta.
    ```bash
    scp .env root@seu-ip-hostinger:/caminho/do/projeto/.env
    ```
  - **NUNCA** faça upload do `.env` usando conexões FTP sem criptografia ou painéis web inseguros.

### 3.2. Permissões de Arquivo (chmod)
- No servidor, restrinja o acesso ao `.env` apenas ao usuário proprietário:
  ```bash
  chmod 600 /caminho/do/projeto/.env
  ```
  Isso impede que outros usuários na mesma máquina consigam ler as senhas.

### 3.3. Uso do Docker Compose
- O `docker-compose.yml` da Suitee injeta o arquivo `.env` via instrução `env_file: - .env`.
- Isso garante que os contêineres acessem as variáveis em tempo de execução sem precisarem persistir no build da imagem.

---

## 🛡️ Fase 4: Prevenção Ativa de Vazamentos

Para garantir que nenhum desenvolvedor cometa o erro de dar "git commit" em um `.env` acidentalmente:

### 4.1. Escaneamento Automático (Gitleaks)
- Adicione a ferramenta **Gitleaks** no GitHub Actions para analisar cada Pull Request em busca de senhas, chaves de API e tokens expostos.
- Exemplo de Workflow (`.github/workflows/gitleaks.yml`):
  ```yaml
  name: gitleaks
  on: [pull_request, push]
  jobs:
    scan:
      runs-on: ubuntu-latest
      steps:
        - uses: actions/checkout@v3
          with:
            fetch-depth: 0
        - uses: gitleaks/gitleaks-action@v2
          env:
            GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
  ```

### 4.2. Rotação de Segredos
- **JWT_SECRET**: Deve ser longo (gerado com `openssl rand -base64 32`) e rotacionado a cada 6 meses.
- **APIs Externas** (Resend, AbacatePay): Crie chaves com escopo restrito (apenas permissão de envio, não de deleção de conta). Se houver suspeita de vazamento, revogue a chave imediatamente no painel do fornecedor e atualize o `.env` do servidor.

---

## ✅ Resumo do Plano de Ação Imediato

1. [ ] Garantir que o `.gitignore` na raiz ignora todos os `*.env`.
2. [ ] Validar que `.env.example` está atualizado, mas com valores falsos.
3. [ ] Escolher e adotar um cofre de senhas (ex: Bitwarden) para a equipe de desenvolvimento.
4. [ ] Revisar os GitHub Secrets (`Settings > Secrets and variables > Actions`) e apagar variáveis não usadas pelo pipeline de CI/CD.
5. [ ] Configurar GitHub Environments para proteger o deploy em Produção.
6. [ ] Entrar no servidor (Hostinger), rodar `chmod 600 .env` no diretório do projeto.
7. [ ] (Opcional) Adicionar o workflow do Gitleaks no GitHub.
