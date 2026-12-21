#!/bin/sh
# Из корня чистой одноразовой копии Git, без рабочих данных.
set -eu
umask 077
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
mkdir "$work/probe" "$work/tree"
node --input-type=module - <<'JS' >"$work/probe/test.txt"
import { createHash } from 'node:crypto'
const sample = createHash('sha256').update('quality-example-control').digest('base64url')
console.log("api_key = '" + sample + "'")
JS
result=0
gitleaks dir --redact --no-banner --exit-code 42 "$work/probe" || result=$?
test "$result" = 42
if git cat-file -e HEAD:.gitleaksignore 2>/dev/null; then
  git show HEAD:.gitleaksignore > "$work/expected"
  test ! -L .gitleaksignore
  cmp "$work/expected" .gitleaksignore
else
  test ! -e .gitleaksignore && test ! -L .gitleaksignore || exit 1
fi
gitleaks git --redact --no-banner --log-opts=HEAD .
git archive HEAD >"$work/tree.tar"
tar xf "$work/tree.tar" -C "$work/tree"
gitleaks dir --redact --no-banner "$work/tree"
