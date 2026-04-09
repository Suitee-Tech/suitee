# scripts/migrations

Scripts Python one-off usados em refatorações passadas. **Todos já foram aplicados.** Mantidos aqui como referência histórica e documentação de como mudanças estruturais foram feitas no código.

## Contexto

Durante refatorações do projeto (notavelmente a migração da estrutura do toca-financial para Domain-Driven Design, ajustes no toca-crm e toca-comm), foram usados scripts Python para fazer transformações em lote no código Go. Esses scripts:

- Modificam assinaturas de métodos
- Atualizam imports
- Renomeiam tipos/interfaces
- Ajustam handlers e rotas
- Corrigem value objects

## Categorias

### `fix_*.py` — Correções estruturais
- `fix_charge_methods.py`, `fix_charge_model.py`, `fix_charge_tests.py` — Refatoração do módulo charge no toca-financial
- `fix_crm_routes.py`, `fix_lead_roulette.py` — Ajustes de rotas no toca-crm
- `fix_delinquency.py` — Ajustes no módulo de inadimplência
- `fix_event_handler.py`, `fix_events.py` — Handlers de eventos RabbitMQ
- `fix_handler_vo.py`, `fix_interfaces.py` — Value Objects e interfaces
- `fix_main.py`, `fix_mongo.py` — Ajustes em main.go e driver MongoDB

### `update_*.py` — Atualizações em lote
- `update_crm_routes.py`, `update_routes.py` — Atualizações de rotas
- `update_handlers.py`, `update_handlers2.py` — Handlers de API
- `update_vo.py` — Value objects

### `clean_*.py` — Limpeza de código
- `clean_auth_service.py`, `clean_crm_service.py`, `clean_crm_roulette.py` — Remoção de código morto

### Outros
- `add_company_method.py` — Adição de método em entidade Company

## Uso

**Não rodar em produção.** Scripts são dependentes do estado exato do código quando foram escritos. Para entender o que cada um fez, ler o código-fonte de cada arquivo — são scripts curtos e autoexplicativos.

Se precisar fazer uma refatoração em lote similar, use como referência de padrão, não como ferramenta pronta.
