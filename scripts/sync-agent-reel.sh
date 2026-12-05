#!/usr/bin/env bash
# Copy the Agent's render template into Office (Bank Motion Graphic → Atur preview).
# Usage: scripts/sync-agent-reel.sh ../synckerja-agent
set -euo pipefail
AGENT="${1:?path to synckerja-agent checkout}"
SRC="$AGENT/remotion/AgentReel.tsx"
DIR="src/6-1-content-studio/referensi/agentReel"
COMMIT="$(git -C "$AGENT" rev-parse --short HEAD)"
{
  printf '/* eslint-disable */\n// @ts-nocheck\n/**\n * COPY of synckerja-agent remotion/AgentReel.tsx (@ %s), the exact component the Agent renders with, so\n * Bank Motion Graphic → Atur previews the same pixels. Do not edit here: change it in the Agent, then copy it again\n * (scripts/sync-agent-reel.sh). agentReel.test.ts guards the copy against edits.\n */\n' "$COMMIT"
  cat "$SRC"
} > "$DIR/AgentReel.tsx"
HASH="$(sha256sum "$SRC" | cut -d' ' -f1)"
printf '{\n  "agent_commit": "%s",\n  "sha256": "%s"\n}\n' "$COMMIT" "$HASH" > "$DIR/source.json"
echo "AgentReel.tsx ← $SRC @ $COMMIT"
