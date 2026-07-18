# Evidência de drill DR local — 2026-07-18T00:07:51Z

> Escopo: restore real e isolado de Postgres com o schema local do Suitee. Não contém dados nem credenciais de produção e não substitui o restore trimestral no ambiente de staging.

| Controle | Medido | Objetivo | Resultado |
|---|---:|---:|---|
| RTO do restore | 186 ms | ≤ 14400s | true |
| RPO da fixture | 0s | ≤ 900s | true |
| Integridade | fingerprint idêntico | idêntico | true |

- SHA-256 do backup: `0c4beb7bbb41ac11bbd116983dd51c70e1e813342cca9abaac5f6c6edd6ab95d`
- Conteúdo validado: imóveis, deals, transações, outbox pendente e DLQ pendente.
- Fingerprint restaurado: `{"deals": 1, "properties": 1, "dlq_pending": 1, "payload_hash": "fd5dbf0e277791a7432b4f6abdeb5fc9", "transactions": 1, "outbox_pending": 1}`
- Script: `scripts/dr/drill-local.sh`
