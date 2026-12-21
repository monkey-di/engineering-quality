#!/bin/sh
set -eu
dir=${1:?Schema directory}
cd "$dir"
oasdiff breaking previous.json current.json --fail-on ERR
node --input-type=module - <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const current=JSON.parse(readFileSync('current.json'));
assert.ok(current.paths['/items'].get);
delete current.paths['/items'];
writeFileSync('removed.json',JSON.stringify(current));
JS
if oasdiff breaking previous.json removed.json --fail-on ERR >removed.log 2>&1; then exit 1; fi
grep -F '/items' removed.log
echo 'oasdiff compatible, deletion rejected'
