#!/usr/bin/env bash
# Called only after entering the network namespace. No fallback to ordinary Internet execution.
set -euo pipefail
engine=${1:?browser engine required}
tool_root=${2:?temporary installed browser tools directory required}
browser_root=${3:?temporary browser binaries directory required}
case "$engine" in chromium|firefox|webkit) ;; *) echo 'Unsupported browser engine' >&2; exit 2;; esac
# Fail closed before any build or runtime. Verify the task's own namespace
# and netlink state, not the host-dependent sysfs mount.
outer_namespace=${4:?outer runner network namespace identity required}
tls_root=${5:?ephemeral fixture TLS directory required}
export HORIZON_OUTER_NETNS="$outer_namespace"
mkdir -p extended-browser-evidence
node ops/qa/extended-browser/network_isolation.mjs "$HORIZON_OUTER_NETNS" | tee "extended-browser-evidence/$engine-isolation.json"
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
node --test ops/qa/extended-browser/*.test.mjs | tee "extended-browser-evidence/$engine-plan.txt"
# Build offline, after dependencies/browser engines have already been installed.
bunx --no-install vite build --config vite.independent.config.ts >/tmp/horizon-extended-build-$engine.log 2>&1 || {
  echo 'Offline production build failed (inspect runner log)' >&2; tail -20 /tmp/horizon-extended-build-$engine.log >&2; exit 3;
}
PORT=4186 HOST=127.0.0.1 node .output/server/index.mjs >/tmp/horizon-extended-server-$engine.log 2>&1 &
server=$!
proxy=''
cleanup() {
  if [[ -n "$proxy" ]]; then kill "$proxy" 2>/dev/null || true; wait "$proxy" 2>/dev/null || true; fi
  kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true
}
trap cleanup EXIT
for i in $(seq 1 20); do
  if curl --noproxy '*' --silent --fail --max-time 2 http://127.0.0.1:4186/ >/dev/null; then break; fi
  if ! kill -0 "$server" 2>/dev/null; then echo 'Local built server exited' >&2; exit 4; fi
  sleep 1
done
curl --noproxy '*' --silent --fail --max-time 5 http://127.0.0.1:4186/ >/dev/null
control_status=0
if [[ "$engine" == webkit ]]; then
  # WebKit upgrades localhost subresources under the unchanged production CSP.
  # Use authenticated loopback HTTPS instead of weakening CSP or ignoring cert errors.
  export HORIZON_SMOKE_BASE='https://127.0.0.1:4443/'
  node ops/qa/extended-browser/local_https_fixture.mjs "$tls_root/leaf.key" "$tls_root/leaf.crt" >/tmp/horizon-extended-https-$engine.log 2>&1 &
  proxy=$!
  for i in $(seq 1 10); do
    if curl --noproxy '*' --cacert "$tls_root/root.crt" --silent --fail --max-time 2 "$HORIZON_SMOKE_BASE" >/dev/null; then break; fi
    if ! kill -0 "$proxy" 2>/dev/null; then echo 'Local HTTPS fixture exited' >&2; exit 5; fi
    sleep 1
  done
  curl --noproxy '*' --cacert "$tls_root/root.crt" --silent --fail --max-time 5 --dump-header - --output /dev/null "$HORIZON_SMOKE_BASE" |
    awk 'tolower($0) ~ /^(http\/|content-security-policy:|strict-transport-security:|content-type:)/' > "extended-browser-evidence/$engine-tls-headers.txt"
  # Same WebKit browser/trust store; sterile delayed caught fetches via local
  # proxy and direct HTTPS. A failure stays explicit and does not hide app results.
  if timeout --kill-after=10s 90s node ops/qa/extended-browser/history_fetch_control.mjs "$tls_root/leaf.key" "$tls_root/leaf.crt" | tee "extended-browser-evidence/$engine-history-control.ndjson"; then
    control_status=0
  else
    control_status=$?
    printf 'Sterile WebKit history control incomplete (exit %s)\n' "$control_status" >&2
  fi
fi
# Preserve all completed case rows if the overall time limit expires.
if timeout --kill-after=15s 12m node ops/qa/extended-browser/extended_browser_audit.mjs | tee "extended-browser-evidence/$engine.ndjson"; then
  audit_status=0
else
  audit_status=$?
fi
if ((audit_status!=0)); then exit "$audit_status"; fi
exit "$control_status"
