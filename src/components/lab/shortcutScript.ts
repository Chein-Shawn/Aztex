// The one line the reader pastes into a shortcut.
//
// Every path here is already on a Mac that has the ChatGPT app: it ships the
// Codex CLI (which the helper drives) and a Node runtime (which runs the
// helper), so nothing is installed and no Terminal is involved. Node falls back
// to a normal installation for anyone without the ChatGPT app.
//
// The helper itself is fetched fresh each time rather than kept in the
// shortcut, so a reader's button does not go stale as Aztex changes. It is
// written beside the app's own data and run from there; --open brings this page
// back already paired, which is what makes it one click rather than a
// copied token.
export const HELPER_URL='https://www.vocaldive.com/AzTex/downloads/aztex-local-ai.mjs';

export const SHORTCUT_SCRIPT=[
  'DIR="$HOME/Library/Application Support/Aztex"',
  'mkdir -p "$DIR"',
  `curl -fsSL ${HELPER_URL} -o "$DIR/aztex-local-ai.mjs"`,
  'NODE="/Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node"',
  '[ -x "$NODE" ] || NODE="$(command -v node)"',
  '[ -x "$NODE" ] || { echo "Install the ChatGPT app, or Node, first."; exit 1; }',
  'exec "$NODE" "$DIR/aztex-local-ai.mjs" --open',
].join('\n');
