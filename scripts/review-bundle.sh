#!/usr/bin/env bash
# Builds the review bundle for <base>..HEAD at <out>, then checks it, and exits
# non-zero on any failed check (D-TOOLING-46). Content comes only from git
# objects: a new file from HEAD, every other path as a diff of <base>..HEAD
# with function context. Paths left out are still named in the header.
#
#   scripts/review-bundle.sh <base> <out>
set -euo pipefail
# Git Bash rewrites an argument like "<tag>:.claude/x" into a Windows path
# list, which made git cat-file report a modified file as new (R46b review).
export MSYS_NO_PATHCONV=1

if [ "$#" -ne 2 ]; then echo 'usage: scripts/review-bundle.sh <base> <out>' >&2; exit 2; fi
base=$1
out=$2
git rev-parse -q --verify "$base^{commit}" >/dev/null || { echo "FAIL: $base names no commit" >&2; exit 1; }

# Left out by construction (review-request, "Excluded by construction"). A
# changelog only where the release tool writes one: at the root, or beside a
# package.json.
excluded() {
  case "$1" in docs/decisions/*|docs/reviews/*|docs/plan/*|pnpm-lock.yaml|CHANGELOG.md) return 0 ;; esac
  if [ "${1##*/}" = CHANGELOG.md ] && git cat-file -e "HEAD:${1%/*}/package.json" 2>/dev/null; then return 0; fi
  return 1
}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
: > "$work/expected"
: > "$work/excluded"
# One status and one path per change; renames as a deletion and an addition.
git diff -z --name-status --no-renames "$base..HEAD" > "$work/changes"

{
  echo "BASE: $base"; echo "HEAD: $(git rev-parse --short HEAD)"; echo
  echo "=== COMMITS ==="; git log --oneline "$base..HEAD"; echo
  echo "=== CHANGED ==="; git diff --stat "$base..HEAD"; echo
  echo "=== EXCLUDED ==="
  while IFS= read -r -d '' status && IFS= read -r -d '' f; do
    if excluded "$f"; then printf '%s %s\n' "$status" "$f" | tee -a "$work/excluded"; fi
  done < "$work/changes"
  echo
  while IFS= read -r -d '' status && IFS= read -r -d '' f; do
    excluded "$f" && continue
    printf '%s\n' "$f" >> "$work/expected"
    printf '\n===== %s =====\n' "$f"
    if [ "$status" = A ]; then
      git show "HEAD:$f"
    else
      git diff --no-color --no-ext-diff --no-renames -W "$base..HEAD" -- "$f"
    fi
  done < "$work/changes"
  printf '\n=== BUNDLE END === %s\n' "$(openssl rand -hex 16)"
} > "$out"

failed=0
fail() { echo "FAIL: $*" >&2; failed=1; }

# One section per changed path, by name: a dropped file and a stray header
# line can no longer cancel out.
grep -E '^===== .* =====$' "$out" | sed -E 's/^===== (.*) =====$/\1/' > "$work/sections" || true
if ! diff -u "$work/expected" "$work/sections" >&2; then fail 'the sections are not the changed paths (above: expected, then found)'; fi
if grep -q '^===== \.plan/' "$out"; then fail 'a .plan/ path is in the bundle'; fi
tail -n 1 "$out" | grep -qE '^=== BUNDLE END === [0-9a-f]{32}$' || fail 'the nonce is not the last line'
[ "$(grep -c '^=== BUNDLE END === ' "$out")" -eq 1 ] || fail 'the nonce line appears more than once'

if [ "$failed" -ne 0 ]; then echo "the bundle at $out must not be sent" >&2; exit 1; fi
echo "ok: $(wc -l < "$work/expected" | tr -d ' ') sections, $(wc -l < "$work/excluded" | tr -d ' ') paths left out, $(wc -c < "$out" | tr -d ' ') bytes"
