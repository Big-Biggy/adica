#!/usr/bin/env bash
# ADICĂ! v1 – pornire pe Linux/macOS
cd "$(dirname "$0")"
unset NODE_OPTIONS
command -v node >/dev/null 2>&1 || { echo "Node.js nu este instalat (https://nodejs.org)."; exit 1; }
ADICA_OPEN=${ADICA_OPEN:-1} exec node server.js
