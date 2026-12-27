"""Regression tests for device registry removal during browser recreation."""

import importlib.util
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch


def load_browser():
    root = Path(__file__).resolve().parents[1] / "custom_components/browser_mod"
    package = types.ModuleType("browser_delete_test")
    package.__path__ = [str(root)]
    ws = types.ModuleType("homeassistant.components.websocket_api")
    ws.event_message = lambda *args: None
    core = types.ModuleType("homeassistant.core")
    core.callback = lambda func: func
    device_registry = types.ModuleType("homeassistant.helpers.device_registry")
    device_registry.async_get = lambda hass: hass.device_registry
    entity_registry = types.ModuleType("homeassistant.helpers.entity_registry")
    entity_registry.async_get = lambda hass: hass.entity_registry
    entity_registry.async_entries_for_device = lambda *args, **kwargs: []
    coordinator = types.ModuleType("homeassistant.helpers.update_coordinator")
    coordinator.DataUpdateCoordinator = type("DataUpdateCoordinator", (), {})
    modules = {
        "browser_delete_test": package,
        "homeassistant": types.ModuleType("homeassistant"),
        "homeassistant.components": types.ModuleType("homeassistant.components"),
        "homeassistant.components.websocket_api": ws,
        "homeassistant.core": core,
        "homeassistant.helpers": types.ModuleType("homeassistant.helpers"),
        "homeassistant.helpers.device_registry": device_registry,
        "homeassistant.helpers.entity_registry": entity_registry,
        "homeassistant.helpers.update_coordinator": coordinator,
    }
    for name, classes in {
        "sensor": ["BrowserSensor"],
        "light": ["BrowserModLight"],
        "binary_sensor": ["BrowserBinarySensor", "ActivityBinarySensor"],
        "media_player": ["BrowserModPlayer"],
        "camera": ["BrowserModCamera"],
        "panel": ["PanelSensor"],
    }.items():
        stub = types.ModuleType(f"browser_delete_test.{name}")
        for cls in classes:
            setattr(stub, cls, type(cls, (), {}))
        modules[stub.__name__] = stub
    spec = importlib.util.spec_from_file_location("browser_delete_test.browser", root / "browser.py")
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(module)
    return module


class Registry:
    def __init__(self):
        self.devices = {"device-id": types.SimpleNamespace(id="device-id")}

    def async_get_devices(self, identifiers):
        return list(self.devices.values())

    def async_get(self, device_id):
        return self.devices.get(device_id)

    def async_remove_device(self, device_id):
        del self.devices[device_id]


class BrowserDeleteTest(unittest.TestCase):
    def test_recreated_device_survives_deferred_jobs(self):
        module = load_browser()
        for reporting in (False, True):
            with self.subTest(reporting=reporting):
                registry = Registry()
                jobs = []
                hass = types.SimpleNamespace(
                    data={"browser_mod": {"browsers": {}}},
                    device_registry=registry,
                    entity_registry=types.SimpleNamespace(async_remove=lambda _: None),
                    add_job=lambda func, *args: jobs.append((func, args)),
                )
                if reporting:
                    browser = object.__new__(module.BrowserModBrowser)
                    browser.browserID = "old"
                    browser.entities = {}
                    hass.data["browser_mod"]["browsers"]["old"] = browser

                module.deleteBrowser(hass, "old")
                self.assertEqual(len(jobs), 1)
                recreated = registry.devices["device-id"]
                # A new registration creates its runtime browser before the
                # queued cleanup can run, reusing the existing registry entry.
                hass.data["browser_mod"]["browsers"]["old"] = object()
                for func, args in jobs:
                    func(*args)
                self.assertIs(registry.devices.get("device-id"), recreated)

    def test_deferred_removal_cleans_up_unregistered_device(self):
        module = load_browser()
        registry = Registry()
        jobs = []
        hass = types.SimpleNamespace(
            data={"browser_mod": {"browsers": {}}},
            device_registry=registry,
            entity_registry=types.SimpleNamespace(async_remove=lambda _: None),
            add_job=lambda func, *args: jobs.append((func, args)),
        )
        module.deleteBrowser(hass, "old")
        self.assertIn("device-id", registry.devices)
        self.assertEqual(len(jobs), 1)
        for func, args in jobs:
            func(*args)
        self.assertNotIn("device-id", registry.devices)


if __name__ == "__main__":
    unittest.main()
