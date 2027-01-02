#!/usr/bin/env bash
# Called only after entering the network namespace. No fallback to ordinary Internet execution.
set -euo pipefail
engine=${1:?browser engine required}
tool_root=${2:?temporary installed browser tools directory required}
browser_root=${3:?temporary browser binaries directory required}
case "$engine" in chromium|firefox|webkit) ;; *) echo 'Unsupported browser engine' >&2; exit 2;; esac
# Fail closed: even local SSR/RPC calls must be unable to reach providers.
if [[ $(ls -1 /sys/class/net | paste -sd, -) != lo ]]; then
  echo 'NETWORK ISOLATION FAILED: only loopback is permitted' >&2; exit 2
fi
if [[ -n $(ip -4 route show default) || -n $(ip -6 route show default) ]]; then
  echo 'NETWORK ISOLATION FAILED: default route exists' >&2; exit 2
fi
export HORIZON_EXTENDED_ENGINE="$engine"
export HORIZON_SMOKE_BASE='http://127.0.0.1:4186/'
export HORIZON_PLAYWRIGHT_MODULE="$tool_root/node_modules/playwright/index.mjs"
export HORIZON_AXE_MODULE="$tool_root/node_modules/@axe-core/playwright/dist/index.mjs"
export PLAYWRIGHT_BROWSERS_PATH="$browser_root"
export CI=true NITRO_PRESET=node-server
# Explicit dummy values override any tracked .env defaults. Nothing uses an
# account key or runner secret. The namespace is the enforcement boundary.
export VITE_SUPABASE_URL=https://example.invalid VITE_SUPABASE_PUBLISHABLE_KEY=ci-placeholder
export SUPABASE_URL=https://example.invalid SUPABASE_PUBLISHABLE_KEY=ci-placeholder
export SUPABASE_SERVICE_ROLE_KEY=ci-placeholder LOVABLE_CRON_SECRET=ci-placeholder-not-production
mkdir -p extended-browser-evidence
printf 'Engine=%s namespace_interfaces=%s default_routes=0\n' "$engine" "$(ls -1 /sys/class/net | paste -sd, -)" > "extended-browser-evidence/$engine-isolation.txt"
node --test ops/smoke/extended_audit_plan.test.mjs | tee "extended-browser-evidence/$engine-plan.txt"
# Build offline, after dependencies/browser engines have already been installed.
bunx --no-install vite build --config vite.independent.config.ts >/tmp/horizon-extended-build-$engine.log 2>&1 || {
  echo 'Offline production build failed (inspect runner log)' >&2; tail -20 /tmp/horizon-extended-build-$engine.log >&2; exit 3;
}
PORT=4186 HOST=127.0.0.1 node .output/server/index.mjs >/tmp/horizon-extended-server-$engine.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
for i in $(seq 1 20); do
  if curl --noproxy '*' --silent --fail --max-time 2 http://127.0.0.1:4186/ >/dev/null; then break; fi
  if ! kill -0 "$server" 2>/dev/null; then echo 'Local built server exited' >&2; exit 4; fi
  sleep 1
done
curl --noproxy '*' --silent --fail --max-time 5 http://127.0.0.1:4186/ >/dev/null
# Preserve all completed case rows if the overall time limit expires.
timeout --kill-after=15s 12m node ops/smoke/extended_browser_audit.mjs | tee "extended-browser-evidence/$engine.ndjson"
