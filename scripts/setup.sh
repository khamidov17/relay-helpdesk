#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ ! -e .env ]; then
  umask 077
  tmp="$(mktemp .env.XXXXXX)"
  trap 'rm -f "$tmp"' EXIT
  while IFS= read -r line; do
    case "$line" in AUTH_SECRET=|POSTGRES_PASSWORD=|S3_SECRET_ACCESS_KEY=)
      printf '%s%s\n' "$line" "$(openssl rand -hex 32)" ;;
      *) printf '%s\n' "$line" ;;
    esac
  done < .env.example > "$tmp"
  if [ -n "${CODESPACE_NAME:-}" ]; then
    url="https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
    sed "s|http://localhost:3000|$url|g" "$tmp" > "$tmp.origin"
    mv "$tmp.origin" "$tmp"
  fi
  ln "$tmp" .env
fi
docker compose build migrate
docker compose up --no-build -d --wait
docker compose run --rm --no-deps web npm run db:seed
