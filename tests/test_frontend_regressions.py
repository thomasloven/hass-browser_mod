"""Exercise Browser Mod dashboard components in the Home Assistant frontend."""

import pytest
from ha_testcontainer.visual.scenario_runner import clear_scenario, goto_scenario, push_scenario


@pytest.fixture
def dashboard_page(ha, ha_page, ha_url, ha_lovelace_url_path):
    scenario = {
        "id": "browser_mod_mapping",
        "view_path": "browser-mod-mapping",
        "card": {"type": "tile", "entity": "sun.sun"},
    }
    push_scenario(ha, ha_lovelace_url_path, scenario)
    try:
        goto_scenario(ha_page, ha_url, ha_lovelace_url_path, scenario["view_path"])
        ha_page.wait_for_function(
            "() => window.browser_mod && customElements.get('browser-mod-tile-card') "
            "&& customElements.get('browser-mod-badge')"
        )
        yield ha_page
    finally:
        clear_scenario(ha, ha_lovelace_url_path)


@pytest.mark.parametrize("kind", ["tile-card", "badge"])
def test_entity_mapping_updates_host_and_recreated_preview(dashboard_page, kind):
    result = dashboard_page.evaluate(
        """async (kind) => {
          const mod = window.browser_mod;
          const previous = mod.browserEntities;
          const type = `custom:browser-mod-${kind}`;
          const marker = kind === 'badge' ? 'browser_mod_badge' : 'browser_mod_tile_card';
          const hostTag = kind === 'badge' ? 'hui-badge' : 'hui-card';
          const source = {type, entity: 'browser_entities.screen', extra_option: 'keep',
            visibility: [{condition: 'state', entity: 'browser_entities.screen', state: 'on'}]};
          let config = source, assignments = 0;
          const host = {get config() { return config; },
            set config(value) { config = value; assignments++; }};
          const overlay = document.createElement('div');
          overlay.closest = (selector) => selector === hostTag ? host : null;
          document.body.append(overlay);
          const setMapping = (mapping) => {
            mod.browserEntities = mapping;
            mod.dispatchEvent(new Event('browser-mod-entities-update'));
          };
          const snapshot = (card) => ({entity: card._config.entity,
            hostEntity: config.entity, visibility: config.visibility[0].entity,
            resolved: card._entitiesResolved, assignments});
          let card;
          try {
            setMapping({screen: {enabled: true, entity_id: 'light.first'}});
            card = document.createElement(`browser-mod-${kind}`);
            card.setConfig(source);
            overlay.append(card);
            await card.updateComplete;
            card._replaceEntities();
            const initial = snapshot(card);
            const marked = config[marker] && config.extra_option === 'keep';
            card.setConfig(config);
            card._replaceEntities();
            const unchanged = assignments;
            card.remove();
            card = document.createElement(`browser-mod-${kind}`);
            card.setConfig(config);
            overlay.append(card);
            await card.updateComplete;
            setMapping({screen: {enabled: true, entity_id: 'light.second'}});
            const changed = snapshot(card);
            setMapping({screen: {enabled: false, entity_id: 'light.second'}});
            const disabled = snapshot(card);
            setMapping({});
            const missing = snapshot(card);
            setMapping({screen: {enabled: true, entity_id: 'light.restored'}});
            const restored = snapshot(card);
            card.remove();
            card = document.createElement(`browser-mod-${kind}`);
            card.setConfig(config);
            overlay.append(card);
            await card.updateComplete;
            setMapping({screen: {enabled: true, entity_id: 'light.third'}});
            return {initial, marked, unchanged, changed, disabled, missing, restored, recreated: snapshot(card)};
          } finally {
            overlay.remove();
            setMapping(previous);
          }
        }""",
        kind,
    )
    assert result["marked"]
    assert result["initial"]["entity"] == "light.first"
    assert result["initial"]["hostEntity"] == result["initial"]["visibility"] == "light.first"
    assert result["unchanged"] == result["initial"]["assignments"]
    for name, entity, resolved in (
        ("changed", "light.second", True),
        ("disabled", "browser_entities.screen", False),
        ("missing", "browser_entities.screen", False),
        ("restored", "light.restored", True),
        ("recreated", "light.third", True),
    ):
        state = result[name]
        assert state["entity"] == state["hostEntity"] == state["visibility"] == entity
        assert state["resolved"] is resolved


def test_popup_custom_card_state_subscription_lifecycle(dashboard_page):
    dashboard_page.evaluate("window.browser_mod.showPopup({title: 'Initialize', content: 'Ready'})")
    dashboard_page.wait_for_function("() => customElements.get('browser-mod-popup')")
    result = dashboard_page.evaluate("""async () => {
      const popup = document.createElement('browser-mod-popup');
      popup._styleAttributes = {};
      const events = [];
      popup.addEventListener('context-request', event => {
        event.stopPropagation();
        events.push(event);
      });
      document.body.append(popup);
      const controller = popup._cardHass;
      const initial = {'sensor.test': {state: 'one'}};
      let reads = 0;
      const hass = Object.defineProperty({language: 'en'}, 'states', {
        enumerable: true, get() { reads++; return initial; }
      });
      const builtIn = {}, card = {};
      let unsubscribed = 0, staleUnsubscribed = 0;
      try {
        controller.setHass(hass);
        controller.setCard(builtIn, false);
        controller.setOpen(true);
        const builtInForwarded = builtIn.hass === hass && events.length === 0;
        controller.setCard(card, true);
        const first = card.hass;
        controller.connected();
        controller.setOpen(true);
        const oneSubscription = events.length === 1 && events[0].context === 'states' && events[0].subscribe;
        const states = {'sensor.test': {state: 'two'}};
        const unsubscribe = () => unsubscribed++;
        events[0].callback(states, unsubscribe);
        const second = card.hass;
        events[0].callback(states, unsubscribe);
        const unchanged = card.hass === second;
        controller.setHass(Object.defineProperty({language: 'fr'}, 'states', {
          enumerable: true, get() { throw new Error('snapshot was not reused'); }
        }));
        const forwarded = first !== hass && first.states === initial && second !== first &&
          second.states === states && card.hass.states === states && card.hass.language === 'fr' && reads === 1;
        controller.setHass({language: 'fr', states});
        const replacement = {};
        controller.setCard(replacement, true);
        const replaced = unsubscribed === 1 && events.length === 2;
        events[1].callback(states, () => unsubscribed++);
        const replacementUpdated = replacement.hass.states === states;
        controller.disconnected();
        const disconnected = unsubscribed === 2;
        controller.connected();
        const reconnected = events.length === 3;
        controller.setOpen(false);
        events[2].callback({}, () => staleUnsubscribed++);
        return {builtInForwarded, oneSubscription, unchanged, forwarded, replaced,
          replacementUpdated, disconnected, reconnected, stale: staleUnsubscribed === 1};
      } finally { popup.remove(); }
    }""")
    assert all(result.values()), result


def test_popup_forwards_custom_card_updates_until_close(dashboard_page):
    dashboard_page.evaluate("window.browser_mod.showPopup({title: 'Initialize', content: 'Ready'})")
    dashboard_page.wait_for_function("() => customElements.get('browser-mod-popup')")
    result = dashboard_page.evaluate("""async () => {
      if (!customElements.get('browser-mod-test-card')) {
        customElements.define('browser-mod-test-card', class extends HTMLElement {
          setConfig(config) { this.config = config; }
        });
      }
      const popup = document.createElement('browser-mod-popup');
      popup._styleAttributes = {};
      const events = [];
      popup.addEventListener('context-request', event => { event.stopPropagation(); events.push(event); });
      document.body.append(popup);
      let unsubscribed = 0;
      try {
        popup.hass = window.browser_mod.hass;
        await popup.updateComplete;
        await popup._build_card({type: 'custom:browser-mod-test-card'});
        popup.openDialog();
        const card = popup.content;
        const states = {'sensor.test': {state: 'changed'}};
        events[0].callback(states, () => unsubscribed++);
        popup.hass = {...window.browser_mod.hass, language: 'fr'};
        await popup.updateComplete;
        const forwarded = card.hass.states === states && card.hass.language === 'fr';
        await popup.closeDialog();
        return {forwarded, unsubscribed};
      } finally { popup.remove(); }
    }""")
    assert result == {"forwarded": True, "unsubscribed": 1}


@pytest.mark.parametrize("kind", ["tile-card", "badge"])
def test_native_editor_preserves_browser_config_and_mapping(dashboard_page, kind):
    result = dashboard_page.evaluate("""async kind => {
      const mod = window.browser_mod, previous = mod.browserEntities;
      const editor = document.createElement(`browser-mod-${kind}-editor`);
      const config = {type: `custom:browser-mod-${kind}`, entity: 'browser_entities.screen',
        card_mod: {style: 'keep'}};
      const events = [];
      editor.addEventListener('config-changed', event => events.push(event.detail.config));
      try {
        mod.browserEntities = {};
        editor.setConfig(config);
        document.body.append(editor);
        const absent = editor._getEntity(config.entity);
        mod.browserEntities = {screen: {enabled: true, entity_id: 'sun.sun'}};
        mod.dispatchEvent(new Event('browser-mod-entities-update'));
        const present = editor._getEntity(config.entity);
        const callback = kind === 'badge' ? '_badgeConfigChanged' : '_tileCardConfigChanged';
        editor[callback]({stopPropagation() {}, detail: {config: {
          type: kind === 'badge' ? 'entity' : 'tile', entity: 'sun.sun',
          card_mod: {style: 'keep'}, primary: 'name'
        }}});
        editor.remove();
        mod.browserEntities = {};
        mod.dispatchEvent(new Event('browser-mod-entities-update'));
        return {absent, present, afterDisconnect: editor._getEntity(config.entity), event: events[0]};
      } finally { editor.remove(); mod.browserEntities = previous; mod.dispatchEvent(new Event('browser-mod-entities-update')); }
    }""", kind)
    assert result["absent"] == ""
    assert result["present"] == result["afterDisconnect"] == "sun.sun"
    assert result["event"] == {
        "type": f"custom:browser-mod-{kind}", "entity": "browser_entities.screen",
        "card_mod": {"style": "keep"}, "primary": "name",
    }


@pytest.mark.parametrize("kind", ["card", "badge"])
def test_native_schema_editor_loads_and_ignores_stale_results(dashboard_page, kind):
    logs = []
    dashboard_page.on("console", lambda message: logs.append(message.text))
    result = dashboard_page.evaluate("""async kind => {
      const editor = document.createElement('browser-mod-native-config-editor');
      editor.elementType = kind;
      editor.hass = window.browser_mod.hass;
      editor.entity = 'sun.sun';
      editor.config = {type: `custom:browser-mod-${kind}`, entity: 'browser_entities.screen',
        name: 'Legacy name', card_mod: {style: 'keep'}};
      document.body.append(editor);
      try {
        await editor._loadEditor();
        await editor.updateComplete;
        const loaded = !!editor._editor && !!editor._content && !editor._error;
        if (!loaded) return {loaded, error: editor._error};
        const content = editor._content;
        const native = {type: editor._nativeConfig.type, entity: editor._nativeConfig.entity,
          extension: editor._nativeConfig.card_mod?.style,
          primary: content.data.primary,
          hasActions: !!content.actions?.tap_action,
          entityExcluded: content.tabs.every(tab => tab.schema.every(field => field.name !== 'entity')),
          rendered: !!editor.shadowRoot.querySelector('hui-config-editor'),
          configuredEntity: editor.shadowRoot.querySelector('hui-config-editor')._config?.entity};
        const pending = [];
        editor._editor.getSchema = data => new Promise(resolve => pending.push({entity: data.entity, resolve}));
        editor.entity = 'sensor.old';
        await editor.updateComplete;
        editor.entity = 'sensor.new';
        await editor.updateComplete;
        pending[1].resolve({schema: [{name: 'entity'}, {name: 'new'}]});
        await Promise.resolve();
        pending[0].resolve({schema: [{name: 'entity'}, {name: 'old'}]});
        await Promise.resolve();
        const latest = editor._content.data.entity === 'sensor.new' && editor._content.tabs[0].schema[0].name === 'new';
        const prior = editor._content;
        const closing = editor._refreshContent();
        editor.remove();
        pending[2].resolve({schema: [{name: 'after-disconnect'}]});
        await closing;
        return {loaded, native, latest, disconnected: editor._content === prior};
      } finally { editor.remove(); }
    }""", kind)
    assert result["loaded"], (result, logs)
    primary = result["native"].pop("primary")
    if kind == "card":
        assert primary == "Legacy name"
    assert result["native"] == {
        "type": "entity" if kind == "badge" else "tile", "entity": "sun.sun",
        "extension": "keep", "hasActions": True,
        "entityExcluded": True, "rendered": True, "configuredEntity": "sun.sun",
    }
    assert result["latest"] and result["disconnected"]


def test_sidebar_refresh_uses_synced_settings_and_rejects_stale_results(dashboard_page):
    result = dashboard_page.evaluate("""async () => {
      const mod = window.browser_mod;
      const sidebar = document.querySelector('home-assistant').shadowRoot
        .querySelector('home-assistant-main').shadowRoot.querySelector('ha-drawer ha-sidebar');
      const previousOrder = sidebar._panelOrder, previousHidden = sidebar._hiddenPanels;
      const previousRequest = mod.connection.sendMessagePromise;
      const previousLocalOrder = localStorage.getItem('sidebarPanelOrder');
      const previousLocalHidden = localStorage.getItem('sidebarHiddenPanels');
      const requests = [];
      const snapshot = () => ({order: sidebar._panelOrder, hidden: sidebar._hiddenPanels});
      try {
        localStorage.setItem('sidebarPanelOrder', '["browser_order"]');
        localStorage.setItem('sidebarHiddenPanels', '["browser_hidden"]');
        mod.connection.sendMessagePromise = async request => { requests.push(request); return {value: {panelOrder: ['user_order']}}; };
        await mod._updateSidebarPanels();
        const fallback = snapshot();
        localStorage.setItem('sidebarPanelOrder', 'invalid');
        localStorage.setItem('sidebarHiddenPanels', '{"not":"an array"}');
        mod.connection.sendMessagePromise = async () => ({value: null});
        await mod._updateSidebarPanels();
        const invalid = snapshot();
        localStorage.setItem('sidebarPanelOrder', '["browser"]');
        localStorage.setItem('sidebarHiddenPanels', '["history"]');
        mod.connection.sendMessagePromise = async () => ({value: {panelOrder: [], hiddenPanels: []}});
        await mod._updateSidebarPanels();
        const empty = snapshot();
        sidebar._panelOrder = ['existing']; sidebar._hiddenPanels = ['history'];
        mod.connection.sendMessagePromise = async () => { throw new Error('disconnected'); };
        await mod._updateSidebarPanels();
        const failed = snapshot();
        const pending = [];
        mod.connection.sendMessagePromise = () => new Promise(resolve => pending.push(resolve));
        const old = mod._updateSidebarPanels();
        for (let i = 0; pending.length < 1 && i < 500; i++) await new Promise(resolve => setTimeout(resolve, 10));
        if (!pending.length) throw new Error('First sidebar request did not start');
        const recent = mod._updateSidebarPanels();
        for (let i = 0; pending.length < 2 && i < 500; i++) await new Promise(resolve => setTimeout(resolve, 10));
        if (pending.length < 2) throw new Error('Second sidebar request did not start');
        pending[1]({value: {panelOrder: ['new'], hiddenPanels: []}}); await recent;
        pending[0]({value: {panelOrder: ['old'], hiddenPanels: []}}); await old;
        return {request: requests[0], fallback, invalid, empty, failed, newest: snapshot(),
          title: mod._panelTitle({panel: {url_path: 'profile', title: 'Profile'}}),
          localized: mod._panelTitle.call({_getPanelNameTranslationKey: mod._getPanelNameTranslationKey,
            hass: {localize: key => key === 'panel.profile' ? 'Localized profile' : ''}},
            {panel: {url_path: 'profile', title: 'Profile'}}),
          fallbackTitle: mod._panelTitle.call({_getPanelNameTranslationKey: mod._getPanelNameTranslationKey,
            hass: {localize: () => ''}}, {panel: {url_path: 'history', title: 'History'}}),
          missing: mod._panelTitle(undefined)};
      } finally {
        mod.connection.sendMessagePromise = previousRequest;
        if (previousLocalOrder === null) localStorage.removeItem('sidebarPanelOrder');
        else localStorage.setItem('sidebarPanelOrder', previousLocalOrder);
        if (previousLocalHidden === null) localStorage.removeItem('sidebarHiddenPanels');
        else localStorage.setItem('sidebarHiddenPanels', previousLocalHidden);
        sidebar._panelOrder = previousOrder; sidebar._hiddenPanels = previousHidden;
      }
    }""")
    assert result["request"]["type"] == "frontend/get_user_data"
    assert result["request"]["key"] == "sidebar"
    assert result["fallback"] == {"order": ["user_order"], "hidden": ["browser_hidden"]}
    assert result["invalid"] == result["empty"] == {"order": [], "hidden": []}
    assert result["failed"] == {"order": ["existing"], "hidden": ["history"]}
    assert result["newest"] == {"order": ["new"], "hidden": []}
    assert result["title"] and result["missing"] == ""
    assert result["localized"] == "Localized profile"
    assert result["fallbackTitle"] == "History"


@pytest.mark.parametrize('close_method', ['close', 'back', 'navigate'])
def test_sidebar_editor_history_and_settings(dashboard_page, ha_url, close_method):
    dashboard_page.goto(f'{ha_url}/browser-mod-config', wait_until='networkidle')
    dashboard_page.wait_for_function("() => customElements.get('browser-mod-frontend-settings-card')")
    result = dashboard_page.evaluate("""async method => {
      const mod = window.browser_mod, oldGet = mod.getSetting, oldSet = mod.setSetting;
      const saved = [];
      mod.getSetting = key => ({global: key === 'sidebarPanelOrder' ? '["lovelace"]' : '["history"]'});
      mod.setSetting = (...args) => saved.push(args);
      const component = document.createElement('browser-mod-frontend-settings-card');
      component.hass = mod.hass;
      document.body.append(component);
      await component.updateComplete;
      const selector = component._sidebarSettingsCustomSelector;
      try {
        await Promise.race([customElements.whenDefined('dialog-edit-sidebar'),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Sidebar editor did not load')), 15000))]);
        selector._dialogAvailable = true;
        selector._type = 'global';
        history.replaceState({...history.state, from: '/config', preserved: true}, '');
        await selector.setupDialog();
        const dialog = selector._dialogEditSidebar;
        await dialog.updateComplete;
        await new Promise(resolve => setTimeout(resolve, 250));
        const opened = {order: [...dialog._order], hidden: [...dialog._hidden],
          from: history.state.from, preserved: history.state.preserved};
        if (method === 'navigate') {
          history.pushState({from: '/browser-mod-config'}, '', '/config');
          await dialog.closeDialog();
          await new Promise(resolve => setTimeout(resolve, 100));
        } else if (method === 'back') {
          history.back();
          await new Promise(resolve => window.addEventListener('popstate', resolve, {once: true}));
          await new Promise(resolve => setTimeout(resolve, 100));
        } else {
          await selector.saveSettings();
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        for (let i = 0; dialog.isConnected && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 25));
        return {opened, saved, closed: !dialog._open, path: location.pathname,
          state: history.state, removed: !dialog.isConnected};
      } finally { component.remove(); mod.getSetting = oldGet; mod.setSetting = oldSet; }
    }""", close_method)
    assert result["opened"] == {"order": ["lovelace"], "hidden": ["history"], "from": "/config", "preserved": True}
    assert result["closed"] and result["removed"], result
    if close_method == 'navigate':
        assert result["path"] == '/config'
        assert result["state"]["from"] == '/browser-mod-config'
    else:
        assert result["state"]["from"] == '/config'
        if close_method == 'close':
            assert result["saved"] == [["global", None, {"sidebarHiddenPanels": '["history"]', "sidebarPanelOrder": '["lovelace"]'}]]


@pytest.mark.parametrize('path,element', [
    ('browser-mod', 'browser-mod-browser-panel'),
    ('browser-mod-config', 'browser-mod-config-panel'),
])
def test_settings_panels_load_home_assistant_components(ha_page, ha_url, path, element):
    ha_page.goto(f'{ha_url}/{path}', wait_until='networkidle')
    ha_page.wait_for_function("name => !!customElements.get(name)", arg=element)
    ha_page.wait_for_function("() => !!customElements.get('ha-form')")
    if path == 'browser-mod-config':
        ha_page.wait_for_function("() => !!customElements.get('ha-expansion-panel')")
        result = ha_page.evaluate("""() => {
          const table = document.createElement('browser-mod-settings-table');
          table.hass = {};
          return {first: table.shouldUpdate(new Map([['hass', undefined]])),
            later: table.shouldUpdate(new Map([['hass', {}]]))};
        }""")
        assert result == {'first': True, 'later': False}


@pytest.mark.parametrize('kind', ['tile-card', 'badge'])
def test_unrelated_wrapper_and_late_entity_mapping(dashboard_page, kind):
    result = dashboard_page.evaluate("""async kind => {
      const mod = window.browser_mod, previous = mod.browserEntities;
      const registered = Object.getOwnPropertyDescriptor(mod, 'registered');
      Object.defineProperty(mod, 'registered', {configurable: true, value: true});
      const host = {config: {type: 'custom:other-card'}};
      const wrapper = document.createElement('div');
      wrapper.closest = () => host;
      document.body.append(wrapper);
      const card = document.createElement(`browser-mod-${kind}`);
      const editor = document.createElement(`browser-mod-${kind}-editor`);
      const source = {type: `custom:browser-mod-${kind}`, entity: 'browser_entities.screen'};
      let updates = 0;
      card.preview = true;
      card.addEventListener('card-updated', event => { if (event.bubbles && event.composed) updates++; });
      try {
        mod.browserEntities = {};
        card.setConfig(source); editor.setConfig(source);
        wrapper.append(card, editor);
        await card.updateComplete; await editor.updateComplete;
        const before = {resolved: card._entitiesResolved, entity: card._config.entity,
          rows: kind === 'tile-card' ? card.getGridOptions().rows : null};
        mod.browserEntities = {screen: {enabled: true, entity_id: 'light.late_screen'}};
        mod.dispatchEvent(new Event('browser-mod-entities-update'));
        const after = {resolved: card._entitiesResolved, entity: card._config.entity,
          editor: editor._getEntity(source.entity), rows: kind === 'tile-card' ? card.getGridOptions().rows : null,
          host: host.config.type, updates};
        return {before, after};
      } finally { wrapper.remove(); mod.browserEntities = previous;
        if (registered) Object.defineProperty(mod, 'registered', registered); else delete mod.registered;
        mod.dispatchEvent(new Event('browser-mod-entities-update')); }
    }""", kind)
    assert result['before']['resolved'] is False
    assert result['before']['entity'] == 'browser_entities.screen'
    assert result['after']['resolved'] is True
    assert result['after']['entity'] == result['after']['editor'] == 'light.late_screen'
    assert result['after']['host'] == 'custom:other-card'
    if kind == 'tile-card':
        assert result['before']['rows'] == 2
        assert result['after']['rows'] == 1
        assert result['after']['updates'] == 1


def test_badge_does_not_load_removed_editor_api_for_display(dashboard_page):
    result = dashboard_page.evaluate("""async () => {
      const original = window.loadCardHelpers;
      const helpers = await original();
      let editorCalls = 0;
      const badge = {constructor: {getConfigElement() { editorCalls++; }}, setConfig() {}};
      window.loadCardHelpers = async () => ({...helpers, createBadgeElement: async () => badge});
      try {
        const component = document.createElement('browser-mod-badge');
        await component._badge;
        await new Promise(resolve => setTimeout(resolve, 0));
        return editorCalls;
      } finally { window.loadCardHelpers = original; }
    }""")
    assert result == 0


def test_browser_panel_waits_for_card_helpers(ha_page, ha_url):
    ha_page.add_init_script("""(() => {
      let helper, released = false;
      Object.defineProperty(window, 'loadCardHelpers', {
        configurable: true,
        get: () => released ? helper : undefined,
        set: value => { helper = value; }
      });
      window.testCardHelpersAssigned = () => typeof helper === 'function';
      window.releaseTestCardHelpers = () => { released = true; };
    })()""")
    ha_page.goto(f'{ha_url}/browser-mod', wait_until='networkidle')
    ha_page.wait_for_function('() => window.testCardHelpersAssigned()')
    assert ha_page.evaluate("() => !customElements.get('ha-form')")
    ha_page.evaluate('() => window.releaseTestCardHelpers()')
    ha_page.wait_for_function("() => !!customElements.get('ha-form')")
    ha_page.wait_for_function("() => !!customElements.get('ha-dialog')")


@pytest.mark.parametrize('kind', ['tile-card', 'badge'])
def test_direct_wrapper_resolves_entities_arriving_after_connection(dashboard_page, kind):
    result = dashboard_page.evaluate("""async kind => {
      const mod = window.browser_mod, previous = mod.browserEntities;
      const type = `custom:browser-mod-${kind}`;
      const tag = kind === 'badge' ? 'hui-badge' : 'hui-card';
      const host = document.createElement('div');
      let config = {type, entity: 'browser_entities.screen'}, assignments = 0;
      Object.defineProperty(host, 'config', {get: () => config,
        set: value => { config = value; assignments++; }});
      host.closest = selector => selector === tag ? host : null;
      const card = document.createElement(`browser-mod-${kind}`);
      try {
        mod.browserEntities = {};
        card.setConfig(config); host.append(card); document.body.append(host);
        await card.updateComplete;
        const before = {entity: config.entity, resolved: card._entitiesResolved};
        mod.browserEntities = {screen: {enabled: true, entity_id: 'light.late_screen'}};
        mod.dispatchEvent(new Event('browser-mod-entities-update'));
        const after = {entity: config.entity, resolved: card._entitiesResolved, assignments};
        card.remove();
        mod.browserEntities = {screen: {enabled: true, entity_id: 'light.other'}};
        mod.dispatchEvent(new Event('browser-mod-entities-update'));
        return {before, after, afterDisconnect: config.entity};
      } finally { host.remove(); mod.browserEntities = previous; mod.dispatchEvent(new Event('browser-mod-entities-update')); }
    }""", kind)
    assert result['before'] == {'entity': 'browser_entities.screen', 'resolved': False}
    assert result['after']['entity'] == result['afterDisconnect'] == 'light.late_screen'
    assert result['after']['resolved'] is True
    assert result['after']['assignments'] == 2


@pytest.mark.parametrize(
    ("legacy", "expected_label"),
    [
        ({"name": "Legacy name", "show_name": True}, "Legacy name"),
        ({"name": "Legacy name", "show_name": False}, None),
        ({"name": "Legacy name"}, None),
        ({"label": "Modern label"}, "Modern label"),
    ],
    ids=["legacy-visible", "legacy-hidden", "legacy-default", "modern-label"],
)
def test_badge_name_normalization_and_edit_round_trip(dashboard_page, legacy, expected_label):
    result = dashboard_page.evaluate("""async legacy => {
      const mod = window.browser_mod, previous = mod.browserEntities;
      const source = {type: 'custom:browser-mod-badge', entity: 'browser_entities.screen',
        card_mod: {style: 'keep'}, ...legacy};
      const editor = document.createElement('browser-mod-badge-editor');
      const display = document.createElement('browser-mod-badge');
      const events = [];
      editor.hass = mod.hass;
      editor.setConfig(source);
      editor.addEventListener('config-changed', event => events.push(event.detail.config));
      try {
        mod.browserEntities = {screen: {enabled: true, entity_id: 'sun.sun'}};
        document.body.append(editor);
        await editor.updateComplete;
        const native = editor.shadowRoot.querySelector('browser-mod-native-config-editor');
        await native._loadEditor();
        await native.updateComplete;
        if (!native._content) throw new Error(`Badge editor failed to load: ${native._error}`);
        const helpers = await window.loadCardHelpers();
        display.hass = mod.hass;
        display.setConfig(source);
        document.body.append(display);
        await display.updateComplete;
        const childBadge = await display._badge;
        const input = {...source, type: 'entity', entity: 'sun.sun'};
        const badge = await helpers.createBadgeElement(input);
        const handler = await badge.constructor.getConfigEditor();
        const haConfig = handler.normalizeConfig(input, mod.hass);
        const nativeConfig = native._nativeConfig;
        const dataLabel = native._content.data.label ?? null;
        const edited = handler.dataToConfig({...native._content.data, icon: 'mdi:test-tube'});
        native.shadowRoot.querySelector('hui-config-editor').dispatchEvent(
          new CustomEvent('config-changed', {detail: {config: edited}, bubbles: true, composed: true})
        );
        return {haConfig, nativeConfig, dataLabel, displayLabel: badge._config.label ?? null,
          browserModDisplayLabel: childBadge._config.label ?? null, event: events.at(-1)};
      } finally {
        editor.remove();
        display.remove();
        mod.browserEntities = previous;
        mod.dispatchEvent(new Event('browser-mod-entities-update'));
      }
    }""", legacy)
    assert result["nativeConfig"] == result["haConfig"]
    assert result["dataLabel"] == result["displayLabel"] == result["browserModDisplayLabel"] == expected_label
    assert result["event"]["type"] == "custom:browser-mod-badge"
    assert result["event"]["entity"] == "browser_entities.screen"
    assert result["event"]["card_mod"] == {"style": "keep"}
    assert result["event"]["icon"] == "mdi:test-tube"
    assert result["event"].get("label") == expected_label
    assert "name" not in result["event"]
