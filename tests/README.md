# Browser Mod tests

The visual scenarios use [ha-testcontainer](https://github.com/Lint-Free-Technology/ha-testcontainer) to start Home Assistant in Docker and Playwright to exercise the frontend. The current integration is mounted from `custom_components/` and installed through its config flow. The test config is copied to a temporary directory for each run.

From the repository root, with Docker running and Python 3.11 or newer:

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -e '.[test]'
playwright install chromium
npm ci
npm run build
pytest tests/visual/test_scenarios.py
```

Build again after changing frontend code: Home Assistant serves the built files, not the TypeScript sources. The default Home Assistant image is pinned in `tests/HA_VERSION`; override it with `HA_VERSION=stable pytest tests/visual/` when needed.

Each YAML file in `tests/visual/scenarios/` is collected automatically. Run one with `pytest tests/visual/test_scenarios.py -k popup_card`. The first run creates a screenshot baseline in `tests/visual/snapshots/`; review and commit it. Later runs compare against that image. After an intentional visual change, run `SNAPSHOT_UPDATE=1 pytest tests/visual/test_scenarios.py` and review the updated baseline. Actual comparison images are ignored by Git.

For faster iteration, run the VS Code task **HA: Start persistent server**, or start a persistent instance in a separate terminal:

```sh
HA_VERSION=$(cat tests/HA_VERSION) HA_CONFIG_PATH=tests/ha-config \
  HA_CUSTOM_COMPONENTS_PATH=custom_components HA_SETUP_INTEGRATION=browser_mod \
  python -m ha_testcontainer.ha_server
```

The server writes `.ha_env` once it is ready. VS Code pytest tasks source it automatically; source it yourself before running pytest in a terminal. Stop the server with Ctrl-C in its terminal. This reuses and modifies the instance's test dashboard; use a dedicated test instance, not a production installation.

## Test suites and VS Code tasks

Run **Tests: Set up environment** from VS Code's Run Task menu to create `.venv`, install the test dependencies and Chromium, and install the Node dependencies. Run `npm run build` separately before visual tests and after frontend source changes. Docker must be running for tests that start Home Assistant.

The **pytest: Smoke tests** task runs basic startup checks; **pytest: Feature tests** runs behavior and regression checks. Their selections live in `tests/smoke.txt` and `tests/feature.txt`, one Python test module per line. Add each new Python test module to exactly one list; the visual scenario runner is separate. The smoke suite checks these lists for missing, duplicate, and invalid entries.

```sh
pytest @tests/smoke.txt
pytest @tests/feature.txt
pytest @tests/smoke.txt && pytest @tests/feature.txt && pytest tests/visual/test_scenarios.py
```

VS Code also provides **pytest: All tests**, **pytest: All scenarios**, and **pytest: Run single scenario** tasks. All tests runs smoke, feature, and visual stages in order; a failure stops the later stages. The single-scenario task prompts for an ID or pytest `-k` expression. Their **(Update)** variants overwrite visual snapshot baselines; review the changes before committing. These tasks automatically source `.ha_env` when present, so remove it or stop using it when you want a fresh container.
