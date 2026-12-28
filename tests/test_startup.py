"""Basic Home Assistant and Browser Mod startup checks."""


def test_browser_mod_is_loaded(ha):
    response = ha.api("GET", "config/config_entries/entry")
    response.raise_for_status()
    entries = [entry for entry in response.json() if entry["domain"] == "browser_mod"]
    assert len(entries) == 1
    assert entries[0]["state"] == "loaded"
