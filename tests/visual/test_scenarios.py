"""Run the YAML visual scenarios against a real Home Assistant instance."""

import pytest
from ha_testcontainer.visual.scenario_runner import (
    clear_scenario,
    goto_scenario,
    load_all_scenarios,
    push_scenario,
    run_assertions,
    run_interactions,
)

SCENARIOS = {scenario["id"]: scenario for scenario in load_all_scenarios()}


@pytest.mark.parametrize("scenario_id", SCENARIOS)
def test_scenario(scenario_id, ha, ha_scenario_page, ha_url, ha_lovelace_url_path):
    scenario = SCENARIOS[scenario_id]
    push_scenario(ha, ha_lovelace_url_path, scenario)
    try:
        with ha_scenario_page(scenario) as page:
            try:
                run_interactions(page, scenario, ha=ha, key="setup")
                goto_scenario(page, ha_url, ha_lovelace_url_path, scenario["view_path"])
                run_interactions(page, scenario, ha=ha)
                run_assertions(page, scenario)
            finally:
                run_interactions(page, scenario, ha=ha, key="teardown")
    finally:
        clear_scenario(ha, ha_lovelace_url_path)
