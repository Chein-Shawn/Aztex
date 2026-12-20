#!/bin/bash
# User-scoped macOS setup. No administrator access or shell-profile changes.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
AZTEX_SUPPORT="${AZTEX_SUPPORT:-$HOME/Library/Application Support/Aztex}"
mkdir -p "$AZTEX_SUPPORT"
printf '\nAztex — 準備本機 AI 工具 / Local AI setup\n'
printf '所需工具保存在 / Tools stay in: %s\n' "$AZTEX_SUPPORT"
if [ "$(uname -s)" != Darwin ]; then printf 'This launcher supports macOS. See LOCAL-AI.md for other systems.\n'; exit 1; fi
NODE_BIN=''
if [ "${AZTEX_CHECK_FRESH_RUNTIME:-0}" != 1 ]; then
for candidate in "${AZTEX_NODE_BIN:-}" '/Applications/ChatGPT.app/Contents/Resources/node' "$HOME/Applications/ChatGPT.app/Contents/Resources/node" "$AZTEX_SUPPORT/runtime/bin/node" "$(command -v node || true)"; do
  if [ -n "$candidate" ] && [ -x "$candidate" ] && "$candidate" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' 2>/dev/null; then NODE_BIN="$candidate"; break; fi
done
fi
if [ -z "$NODE_BIN" ]; then
  printf '[1/3] 正在從 Node.js 官方準備執行環境 / Preparing official Node.js…\n'
  case "$(uname -m)" in arm64) arch=arm64;; x86_64) arch=x64;; *) printf 'Unsupported Mac architecture.\n'; exit 1;; esac
  work="$(mktemp -d "$AZTEX_SUPPORT/node-download.XXXXXX")"
  trap 'rm -rf "$work"' EXIT
  curl --proto '=https' --tlsv1.2 -fL --retry 2 --connect-timeout 20 --max-time 600 https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o "$work/SHASUMS256.txt"
  asset="$(awk -v arch="$arch" '$2 ~ ("^node-v[0-9.]+-darwin-" arch "\\.tar\\.gz$") {print $2; exit}' "$work/SHASUMS256.txt")"
  if [ -z "$asset" ]; then printf 'Cannot find the official Node.js archive for this Mac.\n'; exit 1; fi
  curl --proto '=https' --tlsv1.2 -fL --retry 2 --connect-timeout 20 --max-time 600 "https://nodejs.org/dist/latest-v24.x/$asset" -o "$work/$asset"
  (cd "$work"; awk -v asset="$asset" '$2 == asset' SHASUMS256.txt | shasum -a 256 -c -)
  mkdir "$work/runtime"
  tar -xzf "$work/$asset" -C "$work/runtime" --strip-components=1
  if [ -e "$AZTEX_SUPPORT/runtime" ]; then printf 'Existing runtime needs attention; it was preserved.\n'; exit 1; fi
  mv "$work/runtime" "$AZTEX_SUPPORT/runtime"
  NODE_BIN="$AZTEX_SUPPORT/runtime/bin/node"
  rm -rf "$work"; trap - EXIT
fi
printf '[1/3] Node.js 已就緒 / Ready\n'
export PATH="$(dirname "$NODE_BIN"):$PATH"
export AZTEX_SUPPORT
printf '[2/3] 檢查官方 Codex / Checking official Codex…\n'
provider='codex'
if [ -f ./provider.txt ]; then provider="$(cat ./provider.txt)"; fi
if [ "$provider" = 'codex' ]; then "$NODE_BIN" ./prepare-codex.mjs; fi
cp ./aztex-local-ai.mjs "$AZTEX_SUPPORT/aztex-local-ai.mjs"
if [ "${1:-}" = '--check' ]; then printf 'Aztex setup check completed. No helper or browser was started.\n'; exit 0; fi
printf '[3/3] 開啟 Aztex 並自動配對 / Opening Aztex and pairing…\n'
return_url='https://www.vocaldive.com/latex/'
if [ -f ./return-url.txt ]; then return_url="$(cat ./return-url.txt)"; fi
exec "$NODE_BIN" "$AZTEX_SUPPORT/aztex-local-ai.mjs" --open --return-url "$return_url"
