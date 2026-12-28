"""Keep Python test modules in exactly one suite."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEPARATE_RUNNERS = {"tests/visual/test_scenarios.py"}


def test_python_test_modules_are_assigned_to_one_suite():
    suites = {}
    for name in ("smoke", "feature"):
        entries = (ROOT / "tests" / f"{name}.txt").read_text().splitlines()
        entries = [entry.strip() for entry in entries if entry.strip() and not entry.lstrip().startswith("#")]
        assert len(entries) == len(set(entries)), f"Duplicate entries in {name}.txt"
        suites[name] = set(entries)

    assert not suites["smoke"] & suites["feature"], "Test modules cannot belong to both suites"
    modules = {path.relative_to(ROOT).as_posix() for path in (ROOT / "tests").rglob("test_*.py")}
    listed = suites["smoke"] | suites["feature"]
    assert listed == modules - SEPARATE_RUNNERS, (
        f"Missing: {sorted(modules - SEPARATE_RUNNERS - listed)}; "
        f"invalid or separate: {sorted(listed - (modules - SEPARATE_RUNNERS))}"
    )
