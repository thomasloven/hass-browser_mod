# Browser Mod

Browser Mod is a Home Assistant custom integration that connects browsers to Home Assistant. It provides browser-targeted services, devices and entities, including popups, custom more-info dialogs, navigation, and media playback. Popup cards can replace an entity's more-info dialog or provide a template for the popup service.

## Repository

- `custom_components/browser_mod/` contains the Python integration and generated frontend bundles.
- `js/` contains the TypeScript frontend source.
- `documentation/` contains user documentation.
- `tests/` contains the ha-testcontainer configuration, pytest suites, and visual scenarios. See `tests/README.md` for the full workflow.

## Testing

Only run tests when the user explicitly instructs you to test. Otherwise, make the requested changes without running tests. When testing is requested, select the relevant tests; do not run the entire suite unless requested.

Tests use Python 3.11 or newer, Docker, ha-testcontainer, and Playwright. Set up the environment if needed:

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -e '.[test]'
playwright install chromium
npm ci
```

For frontend tests, run `npm run build` separately after frontend changes: Home Assistant serves the built JavaScript, not the TypeScript source. The build also updates the manifest version and generates compressed bundles; avoid including unrelated generated changes in the result.

Use the VS Code task **HA: Start persistent server** to keep a dedicated test instance running, or start it in a separate terminal:

```sh
source .venv/bin/activate
HA_VERSION=$(cat tests/HA_VERSION) HA_CONFIG_PATH=tests/ha-config \
  HA_CUSTOM_COMPONENTS_PATH=custom_components HA_SETUP_INTEGRATION=browser_mod \
  python -m ha_testcontainer.ha_server
```

Once the server is ready, source `.ha_env` before running pytest. The VS Code pytest tasks do this automatically. Without a persistent server, ha-testcontainer starts a fresh container for a pytest session.

```sh
source .venv/bin/activate
source .ha_env  # only when using the persistent server
pytest @tests/smoke.txt
pytest @tests/feature.txt
pytest tests/visual/test_scenarios.py -k popup_card
SNAPSHOT_UPDATE=1 pytest tests/visual/test_scenarios.py -k popup_card
```

The update command overwrites the visual baseline; use it only when updating snapshots is intended and review the result. Add each new Python test module to exactly one of `tests/smoke.txt` or `tests/feature.txt`; visual scenario runners are separate. YAML visual scenarios live under `tests/visual/scenarios/`.

## Build artifacts

Do not check in generated frontend bundles or their compressed counterparts in `custom_components/browser_mod/` (the `browser_mod*.js` and `browser_mod*.js.gz` files). They are generated for releases. Preserve any pre-existing user changes when handling build output.
