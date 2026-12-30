"""Regression tests for browser record renames."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
import importlib.util
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch


def load_store_module():
    """Load the store without importing the integration or starting HA."""
    storage = types.ModuleType("homeassistant.helpers.storage")
    storage.Store = object
    modules = {
        "homeassistant": types.ModuleType("homeassistant"),
        "homeassistant.helpers": types.ModuleType("homeassistant.helpers"),
        "homeassistant.helpers.storage": storage,
    }
    path = Path(__file__).resolve().parents[1] / "custom_components/browser_mod/store.py"
    spec = importlib.util.spec_from_file_location("browser_mod_store_test", path)
    module = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(module)
    return module


store_module = load_store_module()


class RenameBrowserTest(unittest.TestCase):
    def setUp(self):
        self.store = object.__new__(store_module.BrowserModStore)
        self.store.data = store_module.ConfigStoreData()
        self.store.data.browsers["old"] = store_module.BrowserStoreData(
            registered=True
        )

    def test_existing_destination_is_preserved(self):
        destination = store_module.BrowserStoreData(locked=True)
        destination.settings.defaultAction = {"service": "test"}
        self.store.data.browsers["new"] = destination
        result = self.store.rename_browser("old", "new", {}, allow_overwrite=False)
        self.assertFalse(result)
        self.assertIs(self.store.data.browsers["new"], destination)
        self.assertTrue(destination.locked)
        self.assertEqual(destination.settings.defaultAction, {"service": "test"})
        self.assertIn("old", self.store.data.browsers)

    def test_move_is_visible_before_persistence_yields(self):
        # The test runner may already have an event loop in the calling thread.
        with ThreadPoolExecutor(max_workers=1) as executor:
            executor.submit(
                lambda: asyncio.run(self._move_is_visible_before_persistence_yields())
            ).result()

    async def _move_is_visible_before_persistence_yields(self):
        entered = asyncio.Event()
        resume = asyncio.Event()

        async def paused_update():
            entered.set()
            await resume.wait()

        self.store.updated = paused_update
        async def rename_and_persist():
            result = self.store.rename_browser("old", "new", {}, allow_overwrite=False)
            await self.store.updated()
            return result

        task = asyncio.create_task(rename_and_persist())
        await entered.wait()
        self.assertNotIn("old", self.store.data.browsers)
        self.assertIn("new", self.store.data.browsers)
        # A competing non-admin move cannot take the reserved destination.
        self.store.data.browsers["other"] = store_module.BrowserStoreData()
        self.assertFalse(
            self.store.rename_browser("other", "new", {}, allow_overwrite=False)
        )
        # An admin change made during persistence must not be overwritten later.
        self.store.data.browsers["new"].locked = True
        resume.set()
        self.assertTrue(await task)
        self.assertTrue(self.store.data.browsers["new"].locked)


if __name__ == "__main__":
    unittest.main()
