# Diagnóstico de falhas do frontend

O cliente HTTP gera `X-Request-ID` e o middleware mantém esse identificador ao atravessar o gateway e os serviços. A resposta expõe o header via CORS. Ao falhar uma edição na agenda, a mensagem apresenta o mesmo código de suporte e mantém os valores do formulário para nova tentativa.

## Coleta e consulta

O frontend envia falhas HTTP e de renderização para `POST /api/v1/client-errors`. O gateway grava uma linha `client_error` com JSON contendo apenas `kind`, `code`, `request_id`, `operation`, `status` e `release`. A operação usa método e categoria fixa, sem caminho completo, query string ou identificador de registro.

Busque o código informado pelo usuário nos logs do gateway e no campo `request_id` dos serviços. A ativação da retenção/consulta pelo Loki e Grafana em produção precisa ser verificada no ambiente publicado.

O payload não inclui nome, e-mail, telefone, token, resposta da API, conteúdo de formulário, mensagem de exceção ou stack trace. Campos adicionais, UUIDs inválidos e operações fora da lista são rejeitados. O corpo é limitado a 2 KiB; o browser e o gateway limitam diagnósticos a 20 por minuto. O bucket do gateway usa IP e ignora o header de agência para essa rota. A coleta é anônima para atender também falhas de renderização anteriores ao login; os metadados recebidos são relatos do cliente, não prova de identidade ou auditoria de segurança.

`VITE_APP_VERSION` aceita versão semântica ou SHA de release. No Compose de produção recebe `IMAGE_TAG`; em builds locais sem configuração aparece `unknown`. Não configure dados pessoais nessa variável.

A coleta é best effort e sua indisponibilidade não impede a recuperação da operação original. Falhas de rede que não chegam ao servidor não terão uma linha backend correspondente. O fluxo de refresh de autenticação continua com seu tratamento próprio.

## Publicação

Publique gateway e serviços com CORS atualizado antes do frontend que envia `X-Request-ID`. A migration de calendário deve ser aplicada pelo fluxo normal de migrations. Esta implementação não publicou artefatos, não recarregou Prometheus e não modificou dados da aplicação em uso.

## Alertas HTTP

As regras de 5xx dividem a taxa de erros pela taxa total real, sem impor um denominador de 1 requisição/segundo. Séries sem requisições são excluídas pela condição `rate(...) > 0`. A persistência exigida por `for: 5m`/`for: 1h` controla o disparo; nenhum piso artificial de volume esconde a proporção de falhas em rotas pouco acessadas.

[Testes de regras](prometheus/alerts.test.yml) cobrem baixo e alto tráfego, falha total, serviço saudável e ausência de tráfego. O CI usa `promtool test rules`, além da validação de configuração, conforme a [documentação oficial do Prometheus](https://prometheus.io/docs/prometheus/latest/configuration/unit_testing_rules/).
