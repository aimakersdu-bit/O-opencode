#!/usr/bin/env sh
set -eu

DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CONFIG_FILE="${CODE_USAGE_CONFIG_FILE:-$DIR/config.json}"
CONSOLE_LOG="${CODE_USAGE_CONSOLE_LOG:-$DIR/console.log}"

cd "$DIR"
nohup "$DIR/code-usage-service-go" --config "$CONFIG_FILE" > "$CONSOLE_LOG" 2>&1 &
echo $! > "$DIR/code-usage-service-go.pid"
echo "code-usage-service-go started pid=$(cat "$DIR/code-usage-service-go.pid") config=$CONFIG_FILE consoleLog=$CONSOLE_LOG"
