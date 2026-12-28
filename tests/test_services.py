"""Browser Mod integration behavior."""


def test_popup_services_are_registered(ha):
    response = ha.api("GET", "services")
    response.raise_for_status()
    domains = {entry["domain"]: entry["services"] for entry in response.json()}
    assert {"popup", "more_info", "close_popup"} <= domains["browser_mod"].keys()
