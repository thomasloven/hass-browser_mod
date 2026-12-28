#!/usr/bin/env bash
# Run from the repository root, optionally reusing a dedicated HA server.
set -e
cd "$(dirname "$0")/.."
source .venv/bin/activate
if [ -f .ha_env ]; then
  source .ha_env
fi
if [ "${1:-}" = "--all" ]; then
  python -m pytest @tests/smoke.txt
  python -m pytest @tests/feature.txt
  exec python -m pytest tests/visual/test_scenarios.py
fi
exec python -m pytest "$@"
