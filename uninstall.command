#!/bin/sh
set -eu
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
cd "$(dirname "$0")"
exec node scripts/manage.mjs uninstall
