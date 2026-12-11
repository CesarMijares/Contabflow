#!/usr/bin/env bash
# Corre dentro de `firebase emulators:exec`: levanta Next, siembra datos y lanza Playwright.
set -euo pipefail
PORT=3000
npx next start -p "$PORT" -H 127.0.0.1 > next-e2e.log 2>&1 &
NEXT_PID=$!
trap 'kill $NEXT_PID 2>/dev/null || true' EXIT

for i in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:$PORT/login" > /dev/null; then break; fi
  if ! kill -0 "$NEXT_PID" 2>/dev/null; then echo "Next se cayó al arrancar"; cat next-e2e.log; exit 1; fi
  sleep 2
done

npx tsx tests/browser/semilla.ts || { echo '--- next-e2e.log ---'; tail -n 200 next-e2e.log; exit 1; }
npx playwright test || { echo '--- next-e2e.log ---'; tail -n 300 next-e2e.log; exit 1; }
