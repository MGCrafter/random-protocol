#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$PROJECT_ROOT/.." && pwd)"
STAMP_DATE="$(date +%Y-%m-%d)"
STAMP_TIME="$(date +%H-%M-%S)"
OUTPUT_DIR="$PROJECT_ROOT/TMP for Caprover Tarballs/$STAMP_DATE/$STAMP_TIME"
ARCHIVE_NAME="random-protocol_${STAMP_DATE}_${STAMP_TIME}.tar.gz"
FINAL_PATH="$OUTPUT_DIR/$ARCHIVE_NAME"
TEMP_PATH="$(mktemp "/tmp/${ARCHIVE_NAME}.XXXXXX")"

cleanup() {
  rm -f "$TEMP_PATH"
}
trap cleanup EXIT

mkdir -p "$OUTPUT_DIR"

tar -czf "$TEMP_PATH" \
  --exclude='.git' \
  --exclude='.hermes' \
  --exclude='.env' \
  --exclude='.env.*' \
  --exclude='node_modules' \
  --exclude='dist' \
  --exclude='dist-ssr' \
  --exclude='coverage' \
  --exclude='TMP for Caprover Tarballs' \
  --exclude='*.tar.gz' \
  --exclude='*.zip' \
  --exclude='Screenshot*' \
  -C "$REPO_ROOT" random-protocol

mv "$TEMP_PATH" "$FINAL_PATH"
trap - EXIT
printf '%s\n' "$FINAL_PATH"
