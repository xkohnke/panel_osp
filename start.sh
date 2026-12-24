#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  npm install
fi

while true; do
  set +e
  node server/index.js
  code=$?
  set -e
  if [ "$code" -eq 75 ]; then
    echo "Ponowne uruchamianie po aktualizacji..."
    continue
  fi
  exit "$code"
done
