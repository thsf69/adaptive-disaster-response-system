#!/usr/bin/env bash
# Run after building the dashboard. An existing release is never overwritten.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir release
python standalone.py release/Relay-v19.html
(cd frontend && node rooms/build.mjs ../release/Relay-v19.html ../release/relay-worker.mjs)
cp -r frontend/rooms/drizzle release/
node --input-type=module <<'JS'
import worker from "./release/relay-worker.mjs";
import fs from "node:fs";
import assert from "node:assert/strict";
const body=await (await worker.fetch(new Request("https://relay.test/"),{})).text();
assert.ok(body.includes('<meta name="relay-rooms" content="shared">'));
assert.equal(body.replace('<meta name="relay-rooms" content="shared">',''),fs.readFileSync('release/Relay-v19.html','utf8'));
assert.equal((await worker.fetch(new Request("https://relay.test/healthz"),{})).status,200);
assert.equal((await worker.fetch(new Request("https://relay.test/readyz"),{})).status,503);
JS
(cd release && sha256sum Relay-v19.html relay-worker.mjs drizzle/*.sql > SHA256SUMS && sha256sum --check SHA256SUMS)
