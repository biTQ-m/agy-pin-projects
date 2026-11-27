#!/usr/bin/env bash
set -euo pipefail

PLUGIN_NAME="agy-pin-projects"
TARGET_DIR="${HOME}/.gemini/config/plugins/${PLUGIN_NAME}"

usage() {
  cat <<EOF
Usage: ./install.sh [OPTIONS]

Install or uninstall Project Pinboard (${PLUGIN_NAME}) for Antigravity 2.0 Desktop.

Options:
  --link        Symlink ${TARGET_DIR} to this directory (default)
  --copy        Copy plugin files into ${TARGET_DIR}
  --uninstall   Remove plugin symlink/directory from ${TARGET_DIR}
  -h, --help    Show this help message
EOF
}

MODE="link"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --link)
      MODE="link"
      shift
      ;;
    --copy)
      MODE="copy"
      shift
      ;;
    --uninstall)
      rm -rf "${TARGET_DIR}"
      echo "Removed ${TARGET_DIR}"
      exit 0
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "${HOME}/.gemini/config/plugins"

chmod +x "${SCRIPT_DIR}/install.sh" "${SCRIPT_DIR}/scripts/pinboard-cli.mjs"

rm -rf "${TARGET_DIR}"
if [[ "${MODE}" == "copy" ]]; then
  mkdir -p "${TARGET_DIR}"
  rsync -a --exclude '.git' --exclude '.DS_Store' --exclude 'node_modules' "${SCRIPT_DIR}/" "${TARGET_DIR}/"
  chmod +x "${TARGET_DIR}/install.sh" "${TARGET_DIR}/scripts/pinboard-cli.mjs"
  echo "Copied ${SCRIPT_DIR} -> ${TARGET_DIR}"
else
  ln -s "${SCRIPT_DIR}" "${TARGET_DIR}"
  echo "Linked ${TARGET_DIR} -> ${SCRIPT_DIR}"
fi

echo ""
echo "📌 Project Pinboard (${PLUGIN_NAME}) is installed!"
echo "1. In Antigravity 2.0 Desktop, click '+' in the top-right auxiliary pane -> select 'Project Pinboard' (or open 'Pinned Projects' in the left sidebar)."
echo "2. Or ask in chat: '打开 Project Pinboard 置顶项目看板'."
