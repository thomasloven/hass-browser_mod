"""Regression test for registration during rename persistence."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
import importlib.util
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch


def load_connection():
    root = Path(__file__).resolve().parents[1] / "custom_components/browser_mod"
    package = types.ModuleType("rename_test")
    package.__path__ = [str(root)]
    vol = types.ModuleType("voluptuous")
    vol.Required = vol.Optional = lambda key, *args, **kwargs: key
    vol.Any = lambda *args: object
    ws = types.ModuleType("homeassistant.components.websocket_api")
    ws.websocket_command = lambda schema: lambda func: func
    ws.async_response = ws.require_admin = lambda func: func
    ws.async_register_command = lambda hass, func: hass.commands.update({func.__name__: func})
    ws.event_message = lambda *args: None
    core = types.ModuleType("homeassistant.core")
    core.callback = lambda func: func
    browser = types.ModuleType("rename_test.browser")
    browser.getBrowser = lambda hass, key, **kwargs: hass.devices.setdefault(key, Device())
    browser.deleteBrowser = lambda hass, key: hass.devices.pop(key, None)
    browser.getBrowserByConnection = lambda *args: None
    modules = {
        "rename_test": package,
        "rename_test.browser": browser,
        "voluptuous": vol,
        "homeassistant": types.ModuleType("homeassistant"),
        "homeassistant.components": types.ModuleType("homeassistant.components"),
        "homeassistant.components.websocket_api": ws,
        "homeassistant.core": core,
        "homeassistant.helpers": types.ModuleType("homeassistant.helpers"),
        "homeassistant.helpers.issue_registry": types.ModuleType("homeassistant.helpers.issue_registry"),
    }
    spec = importlib.util.spec_from_file_location("rename_test.connection", root / "connection.py")
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(module)
    return module


class Device:
    def update_settings(self, hass, data):
        self.data = data


class Record:
    locked = False

    def asdict(self):
        return {"registered": True}


class Store:
    def __init__(self):
        self.records = {"old": Record()}
        self.entered = asyncio.Event()
        self.resume = asyncio.Event()

    def get_browser(self, key):
        return self.records.get(key, Record())

    def rename_browser(self, old, new, data, *, allow_overwrite):
        self.records[new] = self.records.pop(old)
        return True

    async def set_browser(self, key, **data):
        self.records[key] = Record()

    async def updated(self):
        self.entered.set()
        await self.resume.wait()


class RenameConnectionTest(unittest.TestCase):
    def test_registration_during_persistence_keeps_new_old_id_device(self):
        # The test runner may already have an event loop in the calling thread.
        with ThreadPoolExecutor(max_workers=1) as executor:
            executor.submit(
                lambda: asyncio.run(self._registration_during_persistence_keeps_new_old_id_device())
            ).result()

    async def _registration_during_persistence_keeps_new_old_id_device(self):
        module = load_connection()
        store = Store()
        hass = types.SimpleNamespace(
            data={"browser_mod": {"store": store}}, commands={}, devices={"old": Device()}
        )
        connection = types.SimpleNamespace(user=types.SimpleNamespace(is_admin=True))
        await module.async_setup_connection(hass)
        register = hass.commands["handle_register"]
        rename = asyncio.create_task(register(hass, connection, {
            "browserID": "old", "data": {"browserID": "new"}
        }))
        await store.entered.wait()
        await register(hass, connection, {"browserID": "old"})
        new_device = hass.devices["old"]
        store.resume.set()
        await rename
        self.assertIs(hass.devices["old"], new_device)
        self.assertIn("old", store.records)
        self.assertIn("new", hass.devices)


if __name__ == "__main__":
    unittest.main()
