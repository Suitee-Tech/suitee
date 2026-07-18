#!/usr/bin/env bash
set -euo pipefail

domain=${1:?usage: graphify-query-domain.sh DOMAIN [QUESTION]}
question_override=${2:-}
queries_file=${GRAPHIFY_QUERIES_FILE:-graphify-out/queries/domains.json}
graphify_bin=${GRAPHIFY_BIN:-.venv/bin/graphify}

if ! query=$(jq -c --arg id "$domain" '.[] | select(.id == $id)' "$queries_file"); then
  echo "failed to read saved Graphify queries: $queries_file" >&2
  exit 2
fi
if [[ -z "$query" ]]; then
  echo "unknown Graphify domain '$domain'; available domains:" >&2
  jq -r '.[].id' "$queries_file" >&2
  exit 2
fi

question=$(jq -r '.question' <<<"$query")
if [[ -n "$question_override" ]]; then
  question="$question_override"
fi
budget=$(jq -r '.budget' <<<"$query")

args=(query "$question" --budget "$budget")
while IFS= read -r context; do
  args+=(--context "$context")
done < <(jq -r '.contexts[]' <<<"$query")

exec "$graphify_bin" "${args[@]}"
