#!/usr/bin/env bash
set -euo pipefail

case "$*" in
  check|update) command="$1" ;;
  *) echo 'Usage: bash scripts/grendow-upstream.sh {check|update}' >&2; exit 2 ;;
esac

cd "$(git rev-parse --show-toplevel)"
base="v$(node -p "require('./package.json').version")"
latest="$(gh api repos/Viren070/AIOStreams/releases/latest --jq .tag_name)"
if [[ ! "$base" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ || ! "$latest" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo 'Expected stable release tags in vX.Y.Z format' >&2
  exit 1
fi

printf 'Upstream base: %s\nLatest upstream release: %s\n' "$base" "$latest"
if [[ "$command" == 'check' || "$base" == "$latest" ]]; then
  exit 0
fi

if [[ "$(git branch --show-current)" != stable || -n "$(git status --porcelain)" ]]; then
  echo 'Switch to a clean stable branch before updating.' >&2
  exit 1
fi

git fetch --no-tags https://github.com/Viren070/AIOStreams.git "refs/tags/$latest"
if git merge-base --is-ancestor FETCH_HEAD HEAD; then
  echo 'The upstream tag is already in this branch.' >&2
  exit 1
fi
git merge --no-ff FETCH_HEAD -m "Merge upstream $latest into stable"
