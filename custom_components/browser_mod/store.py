import logging
import attr
from homeassistant.helpers.storage import Store

STORAGE_VERSION = 1
STORAGE_KEY = "browser_mod.storage"

LISTENER_STORAGE_KEY = "browser_mod.config_listeners"

_LOGGER = logging.getLogger(__name__)


@attr.s
class SettingsStoreData:
    hideSidebar = attr.ib(type=bool, default=None)
    hideHeader = attr.ib(type=bool, default=None)
    defaultPanel = attr.ib(type=str, default=None)
    defaultAction = attr.ib(type=object, default=None)
    sidebarPanelOrder = attr.ib(type=list, default=None)
    sidebarHiddenPanels = attr.ib(type=list, default=None)
    sidebarTitle = attr.ib(type=str, default=None)
    faviconTemplate = attr.ib(type=str, default=None)
    titleTemplate = attr.ib(type=str, default=None)
    hideInteractIcon = attr.ib(type=bool, default=None)
    autoRegister = attr.ib(type=bool, default=None)
    lockRegister = attr.ib(type=bool, default=None)
    saveScreenState = attr.ib(type=bool, default=None)
    overlayIcon = attr.ib(type=object, default=None)
    fullInteraction = attr.ib(type=bool, default=None)
    kioskMode = attr.ib(type=bool, default=None)
    cameraResolution = attr.ib(type=str, default=None)
    go2rtcBaseUrl = attr.ib(type=str, default=None)
    forceFullInteraction = attr.ib(type=bool, default=None)

    @classmethod
    def from_dict(cls, data):
        class_attributes = attr.fields_dict(cls).keys()
        valid = {key: value for key, value in data.items() if key in class_attributes}
        return cls(**valid)

    def asdict(self):
        return attr.asdict(self)


@attr.s
class BrowserStoreData:
    last_seen = attr.ib(type=int, default=0)
    registered = attr.ib(type=bool, default=False)
    locked = attr.ib(type=bool, default=False)
    camera = attr.ib(type=bool, default=False)
    go2rtc = attr.ib(type=bool, default=False)
    settings = attr.ib(type=SettingsStoreData, factory=SettingsStoreData)
    meta = attr.ib(type=str, default="default")

    @classmethod
    def from_dict(cls, data):
        class_attributes = attr.fields_dict(cls).keys()
        valid = {key: value for key, value in data.items() if key in class_attributes}
        settings = SettingsStoreData.from_dict(data.get("settings", {}))
        return cls(
            **(
                valid
                | {
                    "settings": settings,
                }
            )
        )

    def asdict(self):
        return attr.asdict(self)


@attr.s
class ConfigStoreData:
    browsers = attr.ib(type=dict[str:BrowserStoreData], factory=dict)
    version = attr.ib(type=str, default="2.0")
    settings = attr.ib(type=SettingsStoreData, factory=SettingsStoreData)
    user_settings = attr.ib(type=dict[str:SettingsStoreData], factory=dict)
    session_browser_map = attr.ib(type=dict, factory=dict)

    @classmethod
    def from_dict(cls, data={}):
        browsers = {
            k: BrowserStoreData.from_dict(v)
            for k, v in data.get("browsers", {}).items()
        }
        user_settings = {
            k: SettingsStoreData.from_dict(v)
            for k, v in data.get("user_settings", {}).items()
        }
        settings = SettingsStoreData.from_dict(data.get("settings", {}))
        return cls(
            **(
                data
                | {
                    "browsers": browsers,
                    "settings": settings,
                    "user_settings": user_settings,
                }
            )
        )

    def asdict(self):
        return attr.asdict(self)


class BrowserModStore:
    def __init__(self, hass):
        self.store = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self.listeners = []
        self.data = None
        self.dirty = False

    async def save(self):
        if self.dirty:
            await self.store.async_save(attr.asdict(self.data))
            self.dirty = False

    async def load(self):
        stored = await self.store.async_load()
        if stored:
            self.data = ConfigStoreData.from_dict(stored)
        if self.data is None:
            self.data = ConfigStoreData()
            await self.save()
        self.dirty = False

    async def updated(self):
        self.dirty = True
        for listener in self.listeners:
            listener(attr.asdict(self.data))
        await self.save()

    def asdict(self):
        return self.data.asdict()

    def add_listener(self, callback):
        self.listeners.append(callback)

        def remove_listener():
            self.listeners.remove(callback)

        return remove_listener

    def get_version(self):
        return self.data.version

    async def set_version(self, version):
        if self.data.version != version:
            self.data.version = version
            await self.updated()

    def get_browser(self, browserID):
        return self.data.browsers.get(browserID, BrowserStoreData())

    async def set_browser(self, browserID, **data):
        browser = self.data.browsers.get(browserID, BrowserStoreData())
        browser.__dict__.update(data)
        self.data.browsers[browserID] = browser
        await self.updated()

    async def delete_browser(self, browserID):
        del self.data.browsers[browserID]
        await self.updated()

    async def rename_browser(self, old_id, new_id, data, *, allow_overwrite):
        """Move a browser record without yielding between validation and mutation."""
        browsers = self.data.browsers
        if old_id not in browsers:
            return False
        if new_id != old_id and new_id in browsers and not allow_overwrite:
            return False

        # Preserve the existing merge behaviour for admin renames, but make the
        # move visible in one event-loop turn before persistence can yield.
        settings = browsers[old_id].asdict()
        settings.update(data)
        if new_id != old_id:
            del browsers[old_id]
        destination = browsers.get(new_id, BrowserStoreData())
        destination.__dict__.update(settings)
        browsers[new_id] = destination
        await self.updated()
        return True

    def get_user_settings(self, name):
        return self.data.user_settings.get(name, SettingsStoreData())

    async def set_user_settings(self, name, **data):
        settings = self.data.user_settings.get(name, SettingsStoreData())
        settings.__dict__.update(data)
        self.data.user_settings[name] = settings
        await self.updated()

    def get_global_settings(self):
        return self.data.settings

    async def set_global_settings(self, **data):
        self.data.settings.__dict__.update(data)
        await self.updated()

    def get_session_browser_id(self, refresh_token_id):
        """Return the browserID stored for a given refresh token ID, or None."""
        return self.data.session_browser_map.get(refresh_token_id)

    async def set_session_browser_map(self, refresh_token_id, browserID):
        """Store a refresh_token_id -> browserID mapping."""
        self.data.session_browser_map[refresh_token_id] = browserID
        await self.updated()

    async def delete_session_browser_map(self, refresh_token_id):
        """Remove a refresh_token_id -> browserID mapping if it exists."""
        if refresh_token_id in self.data.session_browser_map:
            del self.data.session_browser_map[refresh_token_id]
            await self.updated()

    async def cleanup_session_map(self, hass):
        """Remove session_browser_map entries whose refresh tokens no longer exist."""
        stale = [
            token_id
            for token_id in list(self.data.session_browser_map.keys())
            if hass.auth.async_get_refresh_token(token_id) is None
        ]
        if stale:
            for token_id in stale:
                _LOGGER.debug(
                    "Session map cleanup: removing stale refresh_token_id %s", token_id
                )
                del self.data.session_browser_map[token_id]
            await self.updated()

    async def cleanup(self, browser_include, browser_exclude):
        """Cleanup old browsers from data store."""
        if browser_include:
            for browserID in browser_include:
                if self.data.browsers.get(browserID):
                    _LOGGER.debug("Data Store Cleanup: Deleting browser %s (included)", browserID)
                    del self.data.browsers[browserID]
                    self.dirty = True

        if browser_exclude:
            for browserID in list(self.data.browsers.keys()):
                if browserID not in browser_exclude and self.data.browsers.get(browserID):
                    _LOGGER.debug("Data Store Cleanup: %s (not excluded)", browserID)
                    del self.data.browsers[browserID]
                    self.dirty = True

        await self.updated()
