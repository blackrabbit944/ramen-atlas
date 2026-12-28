#!/bin/bash
# Run from the dedicated Mac under launchd. Start the local model only for real work.
set -eu
cd "$(dirname "$0")/.."
if [ "${1:-}" != "--self-test" ]; then
  state=$(node scripts/review-moderation.mjs --probe)
  if [ "$state" = idle ]; then exit 0; fi
  test "$state" = pending
fi
export OLLAMA_HOST=127.0.0.1:11532 OLLAMA_NO_CLOUD=1
if curl -s --max-time 2 "http://$OLLAMA_HOST/api/version" >/dev/null; then
  echo 'Local inference port already in use' >&2
  exit 1
fi
/Applications/Ollama.app/Contents/Resources/ollama serve >/dev/null 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for attempt in {1..20}; do
  kill -0 "$server"
  if curl -fs --max-time 2 "http://$OLLAMA_HOST/api/version" >/dev/null; then break; fi
  sleep 1
done
curl -fs --max-time 2 "http://$OLLAMA_HOST/api/version" >/dev/null
kill -0 "$server"
if [ "${1:-}" = "--self-test" ]; then
  node scripts/test-review-model.mjs
else
  node scripts/review-moderation.mjs
fi
