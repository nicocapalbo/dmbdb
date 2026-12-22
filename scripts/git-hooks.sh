#!/bin/sh
set -eu
if git config --get core.hooksPath >/dev/null; then
  echo "Custom core.hooksPath: integrate pnpm test:log-parsers and pnpm verify into your hooks manually." >&2
  exit 1
fi
dir=$(git rev-parse --git-path hooks)
for hook in pre-commit pre-push; do
  path="$dir/$hook"
  if [ -L "$path" ] || { [ -e "$path" ] && ! grep -Fxq '# dmbdb verification' "$path"; }; then
    echo "Preserving existing $path; integrate the checks manually." >&2
    exit 1
  fi
done
for hook in pre-commit pre-push; do
  command=test:log-parsers
  if [ "$hook" = pre-push ]; then command=verify; fi
  path="$dir/$hook"
  if [ "${1:-}" = --check ]; then
    if [ ! -x "$path" ] || ! grep -Fxq "exec pnpm $command" "$path"; then
      echo "Missing or stale $hook; run pnpm hooks:install" >&2
      exit 1
    fi
  else
    mkdir -p "$dir"
    temp=$(mktemp "$dir/.dmbdb-XXXXXX")
    printf '%s\n' '#!/bin/sh' '# dmbdb verification' "exec pnpm $command" > "$temp"
    chmod 755 "$temp"
    mv "$temp" "$path"
  fi
done
