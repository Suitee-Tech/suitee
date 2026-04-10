# Suitee Core API

Esta é a API RESTful do projeto Suitee Core, construída em GoLang utilizando o framework Gin e MongoDB.

## Estrutura do Projeto

O projeto segue uma arquitetura limpa (Clean Architecture) com separação de responsabilidades:

- **cmd/server**: Ponto de entrada da aplicação.
- **internal/api**: Camada de apresentação (Handlers, Middlewares, Rotas).
- **internal/domain**: Definições das entidades de domínio e regras de negócio.
- **internal/repository**: Camada de acesso a dados (MongoDB).
- **internal/service**: Camada de serviços (Casos de uso).
- **pkg**: Pacotes reutilizáveis (Database, Logger).

## Pré-requisitos

- Go 1.22+
- MongoDB 6.0+

## Configuração

1. Clone o repositório.
2. Copie o arquivo de exemplo de variáveis de ambiente (se houver) ou configure as variáveis necessárias. O projeto carrega configurações de variáveis de ambiente.

### Variáveis de Ambiente Principais

| Variável | Descrição | Padrão |
|----------|-----------|--------|
| PORT | Porta do servidor HTTP | 8082 |
| DATABASE_URI | URI de conexão do MongoDB | mongodb://localhost:27017/app |
| DATABASE_NAME | Nome do banco de dados | tocadb |
| APP_ENV | Ambiente (development/production) | development |
| LOG_LEVEL | Nível de log (debug/info/warn/error) | info |

## Executando Localmente

Para rodar o servidor localmente:

```bash
# Instalar dependências
go mod tidy

# Executar a aplicação
go run cmd/server/main.go
```

O servidor iniciará em `http://localhost:8082`.

## Endpoints Disponíveis

### Health Check

- `GET /api/v1/health`: Verifica o status da API.

### Propriedades (Exemplo CRUD)

- `POST /api/v1/properties`: Cria uma nova propriedade.
- `GET /api/v1/properties`: Lista propriedades com paginação (`?limit=10&offset=0`).
- `GET /api/v1/properties/:id`: Obtém detalhes de uma propriedade.
- `PUT /api/v1/properties/:id`: Atualiza uma propriedade.
- `DELETE /api/v1/properties/:id`: Remove uma propriedade.

## Dependências

As principais dependências do projeto são:

- [Gin](https://github.com/gin-gonic/gin): Framework Web.
- [MongoDB Driver](https://go.mongodb.org/mongo-driver/v2): Driver oficial para MongoDB.
- [Validator](https://github.com/go-playground/validator): Validação de dados.
