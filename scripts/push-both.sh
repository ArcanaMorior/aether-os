#!/usr/bin/env bash
# Push to Codeberg and to the GitHub mirror, and say what happened in each.
#
# A single `git push` with two push URLs looks tidier, but it exits non-zero when
# one host is down — *after* the other has already been updated. That reads as a
# failure when half of it succeeded, which is exactly the confusion this script
# removes: two attempts, two verdicts, one exit code that tells the truth.
#
# On 2026-12-07 Codeberg answered 503 for the whole site for hours. The mirror is
# why that day was an inconvenience instead of a lost repository.
set -uo pipefail

branch="${1:-main}"
ok=0
fail=0

push_one() {
  local remote="$1"
  if git remote get-url "$remote" >/dev/null 2>&1; then
    if git push -q "$remote" "$branch" 2>/dev/null; then
      echo "  $remote: pushed"
      ok=$((ok + 1))
    else
      echo "  $remote: FAILED (unreachable or rejected)"
      fail=$((fail + 1))
    fi
  else
    echo "  $remote: no such remote"
  fi
}

echo "pushing $branch to:"
push_one origin
push_one mirror

echo "tags:"
for remote in origin mirror; do
  if git remote get-url "$remote" >/dev/null 2>&1; then
    if git push -q "$remote" --tags 2>/dev/null; then
      echo "  $remote: pushed"
    else
      echo "  $remote: FAILED"
    fi
  fi
done

if [ "$ok" -eq 0 ]; then
  echo "nothing was published" >&2
  exit 1
fi
[ "$fail" -gt 0 ] && echo "published to $ok of $((ok + fail)) hosts" >&2
exit 0
