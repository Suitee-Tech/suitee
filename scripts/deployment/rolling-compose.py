#!/usr/bin/env python3
"""Gera o override do Compose com o "gêmeo" de um serviço (rolling update).

O `docker compose up -d` recria um serviço parando o container ANTES de subir o
novo — a janela em que ele fica sem backend é o que derruba a API e o frontend
durante o deploy. Este script materializa um segundo serviço `<svc>-next` que é
uma cópia fiel do serviço resolvido (mesma imagem, env, labels do Traefik,
redes e volumes), mudando apenas:

  * `container_name` → `<svc>-next` (nome único);
  * `depends_on` é removido (a stack já está de pé; o gêmeo não deve recriar
    dependências);
  * a rede ganha o alias do serviço ORIGINAL, para o DNS interno do Docker
    resolver os dois containers enquanto ambos existirem (o gateway continua
    alcançando o serviço pelo nome canônico durante a troca).

Como o Traefik agrupa no mesmo load balancer todos os containers que carregam
as mesmas labels de router/service, o gêmeo entra no pool assim que sobe: a
troca acontece com dois backends no ar e nenhum instante sem backend saudável.

Entrada: o Compose RESOLVIDO (saída de `docker compose config`), cujo YAML é
gerado por máquina e por isso tem indentação estável de 2 espaços por serviço.
Uso: rolling-compose.py <compose-resolvido> <serviço>
"""

from __future__ import annotations

import re
import sys

SERVICE_KEY_RE = re.compile(r"^  ([A-Za-z0-9][A-Za-z0-9_-]*):\s*$")
TOP_LEVEL_RE = re.compile(r"^\S")


def service_block(lines: list[str], name: str) -> tuple[int, int]:
    """Devolve [início, fim) do bloco do serviço dentro da seção services."""
    in_services = False
    start: int | None = None

    for index, line in enumerate(lines):
        if not in_services:
            if line.rstrip("\n") == "services:":
                in_services = True
            continue

        if TOP_LEVEL_RE.match(line):
            break  # próxima seção de topo (volumes:, networks:, ...)

        match = SERVICE_KEY_RE.match(line)
        if start is None:
            if match and match.group(1) == name:
                start = index
            continue

        if match:
            return start, index

    if start is None:
        raise SystemExit(f"servico {name} nao encontrado no Compose resolvido")
    return start, len(lines)


def drop_block(lines: list[str], index: int) -> list[str]:
    """Remove a chave em `index` e todo o seu bloco aninhado."""
    indent = len(lines[index]) - len(lines[index].lstrip(" "))
    end = index + 1
    while end < len(lines):
        line = lines[end]
        if line.strip() and (len(line) - len(line.lstrip(" "))) <= indent:
            break
        end += 1
    return lines[:index] + lines[end:]


def rewrite_networks(lines: list[str]) -> list[str]:
    """Adiciona o alias do serviço original na rede do gêmeo."""
    for index, line in enumerate(lines):
        if line.rstrip("\n") != "    networks:":
            continue
        # Forma resolvida: `      <rede>: null` (uma ou mais redes).
        end = index + 1
        entries: list[tuple[int, str]] = []
        while end < len(lines):
            child = lines[end]
            if child.strip() and (len(child) - len(child.lstrip(" "))) <= 4:
                break
            stripped = child.strip()
            if stripped.endswith(": null"):
                entries.append((end, stripped[: -len(": null")]))
            end += 1
        if not entries:
            return lines
        out = lines[: index + 1]
        for position, network in entries:
            out.append(f"      {network}:\n")
            out.append("        aliases:\n")
            out.append(f"          - {ALIAS}\n")
        return out + lines[end:]
    return lines


def main() -> int:
    if len(sys.argv) != 3:
        raise SystemExit("uso: rolling-compose.py <compose-resolvido> <servico>")
    path, name = sys.argv[1], sys.argv[2]
    with open(path, encoding="utf-8") as handle:
        lines = handle.readlines()

    start, end = service_block(lines, name)
    block = lines[start:end]
    block[0] = f"  {name}-next:\n"

    # container_name único.
    for index, line in enumerate(block):
        if line.startswith("    container_name:"):
            block[index] = f"    container_name: {name}-next\n"
            break
    else:
        block.insert(1, f"    container_name: {name}-next\n")

    # depends_on não deve arrastar dependências para o gêmeo.
    index = 0
    while index < len(block):
        if block[index].startswith("    depends_on:"):
            block = drop_block(block, index)
            continue
        index += 1

    global ALIAS
    ALIAS = name
    block = rewrite_networks(block)

    sys.stdout.write("services:\n")
    sys.stdout.writelines(block)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
