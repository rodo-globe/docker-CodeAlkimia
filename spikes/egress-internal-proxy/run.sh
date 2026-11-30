#!/usr/bin/env bash
#
# Spike: egress isolation by an `--internal` network + a publish proxy (decision #65).
#
# Reproduces, with plain `docker` commands, the exact argv shape the @cak/spi
# builders generate for a deployment, and proves the four claims the design rests
# on, empirically, on the real daemon:
#
#   1. the app, on an `--internal` network, CANNOT reach the internet;
#   2. the app IS reachable from the host, through the publish proxy's mapped port;
#   3. the app can still reach its sidecars by alias on the internal network;
#   4. the app publishes NO host port of its own (only the proxy does).
#
# Uses node:22-alpine (already pulled) as a stand-in app: a one-line HTTP server,
# plus global fetch() as the egress probe. Idempotent: tears down first and on exit.
set -u

NET=cak-spike-net          # the per-deployment INTERNAL network (no egress)
PUB=cak-spike-pub          # the per-deployment PUBLISH network (proxy host side)
APP=cak-spike-app
DB=cak-spike-db
PROXY=cak-spike-proxy
HOST_PORT=14390
PROXY_IMG=alpine/socat:1.8.0.1
SRV='require("http").createServer((q,s)=>s.end(process.env.BODY)).listen(8080)'
# fetch URL with a timeout; exit 0 on success, 1 on failure; print body on success.
PROBE='const u=process.argv[1];fetch(u,{signal:AbortSignal.timeout(5000)}).then(r=>r.text()).then(t=>{process.stdout.write(t);process.exit(0)},()=>process.exit(1))'

cleanup() {
  docker rm -f "$APP" "$DB" "$PROXY" >/dev/null 2>&1
  docker network rm "$NET" "$PUB" >/dev/null 2>&1
}
cleanup
trap cleanup EXIT

pass=0; fail=0
check() { # check <label> <expected-substring> <actual>
  if printf '%s' "$3" | grep -q "$2"; then echo "PASS  $1"; pass=$((pass+1));
  else echo "FAIL  $1 — expected ~'$2', got '$3'"; fail=$((fail+1)); fi
}
checkfail() { # checkfail <label> <exit-code>  (expects NON-zero = blocked)
  if [ "$2" -ne 0 ]; then echo "PASS  $1 (blocked, exit $2)"; pass=$((pass+1));
  else echo "FAIL  $1 — egress SUCCEEDED (exit 0), isolation leaking"; fail=$((fail+1)); fi
}

echo "== bring up =="
docker pull -q "$PROXY_IMG" >/dev/null || { echo "could not pull $PROXY_IMG"; exit 2; }
docker network create --internal "$NET" >/dev/null   # buildInternalNetworkCreateArgs
docker network create "$PUB" >/dev/null               # buildPublishNetworkCreateArgs

# app + sidecar on the internal net, bounded (mirrors buildAppRunArgs / buildDependencyRunArgs)
docker run -d --name "$DB"  --network "$NET" --network-alias db  -e BODY=db-ok \
  --cap-drop ALL --security-opt no-new-privileges node:22-alpine node -e "$SRV" >/dev/null
docker run -d --name "$APP" --network "$NET" --network-alias app -e BODY=cak-spike-ok \
  --cap-drop ALL --security-opt no-new-privileges node:22-alpine node -e "$SRV" >/dev/null

# publish proxy on the PUB net, then joined to the internal net (mirrors buildProxyRunArgs + buildProxyConnectArgs)
docker run -d --name "$PROXY" --network "$PUB" -p "${HOST_PORT}:8080" --cap-drop ALL --security-opt no-new-privileges \
  "$PROXY_IMG" TCP-LISTEN:8080,fork,reuseaddr TCP:app:8080 >/dev/null
docker network connect "$NET" "$PROXY" >/dev/null
sleep 2

echo "== claims =="
# 2. reachable from the host through the proxy
check "2. host -> proxy -> app" "cak-spike-ok" "$(curl -s --max-time 6 http://localhost:${HOST_PORT} || true)"

# 3. app -> sidecar by alias on the internal net
check "3. app -> db (intra-internal, alias DNS)" "db-ok" "$(docker exec "$APP" node -e "$PROBE" http://db:8080 || true)"

# 1. app -> internet is blocked (try a public IP and a public name)
docker exec "$APP" node -e "$PROBE" http://1.1.1.1 >/dev/null 2>&1; checkfail "1a. app -> 1.1.1.1 (public IP)" "$?"
docker exec "$APP" node -e "$PROBE" http://example.com >/dev/null 2>&1; checkfail "1b. app -> example.com (public name)" "$?"

# 4. the app itself publishes no host port
if [ -z "$(docker port "$APP" 2>/dev/null)" ]; then echo "PASS  4. app has no published port"; pass=$((pass+1));
else echo "FAIL  4. app published a port: $(docker port "$APP")"; fail=$((fail+1)); fi

echo "== result =="
echo "PASS=$pass FAIL=$fail"
[ "$fail" -eq 0 ]
