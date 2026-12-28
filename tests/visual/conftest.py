"""Point the shared scenario runner at this repository's fixtures."""

from pathlib import Path

import ha_testcontainer.visual.scenario_runner as runner

runner.REPO_ROOT = Path(__file__).resolve().parents[2]
runner.SCENARIOS_DIR = Path(__file__).parent / "scenarios"
runner.SNAPSHOTS_DIR = Path(__file__).parent / "snapshots"
