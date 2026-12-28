"""Configure ha-testcontainer's automatically registered pytest fixtures."""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
version = (ROOT / "tests" / "HA_VERSION").read_text(encoding="utf-8").strip()
os.environ.setdefault("HA_VERSION", version)
os.environ.setdefault("HA_CONFIG_PATH", str(ROOT / "tests" / "ha-config"))
os.environ.setdefault("HA_CUSTOM_COMPONENTS_PATH", str(ROOT / "custom_components"))
os.environ.setdefault("HA_SETUP_INTEGRATION", "browser_mod")
