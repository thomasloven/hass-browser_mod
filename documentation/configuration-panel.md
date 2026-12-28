# The Browser Mod Configuration Panel

[![Open your Home Assistant instance and show an integration.](https://my.home-assistant.io/badges/integration.svg)](https://my.home-assistant.io/redirect/integration/?domain=browser_mod)

This panel is accessible by admins from the Browser Mod integration entry in Devices & services. Use the button above to go directly to the Browser Mod integration on your Home Assistant. From the integration entry, Use the settings cog to access the panel.

## Registered Browsers

This section shows all currently registered _Browsers_ and allows you to unregister them. This is useful e.g. if a `BrowserID` has changed or if you do not have access to a device anymore.

Only admin users can unregister Browsers, including unlocked Browsers. You can
also lock a Browser to prevent non-admin users from changing its registration
data. Admins can unregister a locked Browser from this panel.

Global, User and Browser settings can only be changed by admin users. Non-admin
users can still register their own Browser (for example, with auto-register),
but cannot change its settings.

### Register CAST browser

If you are using [Home Assistant Cast](https://www.home-assistant.io/integrations/cast/#home-assistant-cast) to display a lovelace view on a Chromecast device it will get a BrowserID of "`CAST`". Since you can't access the Browser Mod config panel from the device, clicking this button will register the `CAST` browser. Most Browser Mod services will work under Home Assistant Cast.

## Frontend Settings

This section is for settings that change the default behavior of the Home Assistant frontend.

For each option the first applicable value will be applied.

In the screenshot below, for example, the sidebar title would be set to "My home" - the GLOBAL setting - for any user on any browser (even unregistered). For any user logged in on the "kitchen-dashboard" browser, the sidebar title would instead be set to "FOOD", except for the user "dev" for whom the sidebar title would always be "DEV MODE".
![Example of a frontend setting being applied for a user, a browser and globally](https://user-images.githubusercontent.com/1299821/187984798-04e72fff-7cce-4394-ba69-42e62c5e0acb.png)

As settings here may mean you get yourself locked out of Browser Mod panel in some way, there is a Frontend Settings __Kill Switch__ available. Append `?disableBrowserModFrontendSettings` to the Home Assistant URL. e.g. `http://localhost:8123/lovelace/0?disableBrowserModFrontendSettings`

### Title template

This allows you to set and dynamically update the title text of the browser tab/window by means on a Jinja [template](https://www.home-assistant.io/docs/configuration/templating/). Variables available are `browser_id` and [`browser_entities`](./browser-entities.md) (undefined if Browser not registered).

> Ex:
>
> ```jinja
> {{ states.sensor |count}} sensors in Home Assistant
> ```

### Favicon template

This allows you to set and dynamically update the favicon of the browser tab/window. I.e. the little icon next to the page title. Favicons can be .png or .ico files and should be placed in your `<config>/www` directory. The box here should then contain a jinja [template](https://www.home-assistant.io/docs/configuration/templating/) which resolves to the path of the icon with `<config>/www/` replaced by `/local/` (see [Hosting files](https://www.home-assistant.io/integrations/http/#hosting-files)). Vairables available are `browser_id` and [`browser_entities`](./browser-entities.md) (undefined if Browser not registered).

> Ex:
>
> ```jinja
> {% if is_state("light.bed_light", "on") %}
> /local/icons/green.png
> {% else %}
> /local/icons/red.png
> {% endif %}
> ```

Note that this _only_ applies to the current favicon of the page, not any manifest icons such as the loading icon or the icon you get if you save the page to your smartphones homescreen. For those, please see the [hass-favicon](https://github.com/thomasloven/hass-favicon) custom integration.

### Kiosk mode

This will set Home Assistant Kiosk mode introduced in 2026.1. When launched, Kiosk mode has the same outcome as Hide sidebar, except it does not affect the 'Always hide the sidebar' user setting. In future Home Assistant Kiosk mode may gain more features.

> Tip: add `/browser-mod` to the end of your home assistant URL when you need to turn this off again...

### Hide sidebar

This will hide the sidebar with the navigation links. You can still access all the pages via normal links.

__IMPORTANT__: When this setting is cleared, the Browser will revert to a state in which the User Setting 'Always hide the sidebar' is in effect, with the sidebar menu icon showing. The 'Always hide the sidebar' user setting can be reset in User Settings. You may wish to use the [Kiosk Mode](#kiosk-mode) setting which does not affect 'Always hide the sidebar' user setting.

> Tip: add `/browser-mod` to the end of your home assistant URL when you need to turn this off again...

### Hide header

This will hide the header bar. Completely. It does not care if there are useful navigation links there or not. It's gone.

> Tip: See the big yellow warning box at the top of this card? For some reason, it seems to be really easy to forget you turned this on. Please do not bother the Home Assistant team about the header bar missing if you have hidden it yourself. Really, I've forgotten multiple times myself.

### Overlay icon

Allow for an overlay icon to apear on certain Dashboards/Panels and carry out an action when clicked. Even with good Dashboard design, you can end up on a Home Assistant panel that assumes header and sidebar navigation. E.g. History Panel, Energy Dashboard. An overlay icon allows for a method to show an icon and carry out an action.

The settings of the Overlay icon includes position parameters: `top`, `left`, `bottom`, `right`. Use a pair of `top` & `left` or `bottom` & `right` to position the icon at that distance away from the top/left or bottom/right of the screen. The parameters are entered as numbers and represent pixels. __IMPORTANT__: Using all position parameters will lead to undesired results creating a large overlay that may take up your entire screen.

The icon and button sizes are default Home Assistant sizes of 24px and 48px respectively. If you wish to have a different icon/button size, set the `class` parameter to give the icon a class, then set the `--mdc-icon-size` and `--ha-icon-button-size` CSS parameters for that class.

> Example: Your icon could be `mdi:chevron-left`, titled _Back_ with the following action using `browser_mod.javascript`.
>
>```yaml
>action: browser_mod.javascript
>data:
>  code: history.back()
>```
>
> Alternatively, use `mdi:home`, titled _Home_ with the following action using `browser_mod.navigate`
>
>```yaml
>action: browser_mod.navigate
>data:
>  path: /lovelace
>```

If you wish to style this icon for sizing and other CSS options, set a class and then enter a style for that class. With a class set to `my-icon-style` you can then use the following CSS.

```css
.my-icon-style {
  --mdc-icon-size: 48px;
  --ha-icon-button-size: 72px;
}
```

See [Default action](#default-action) below for tips on calling multiple actions.

__IMPORTANT__: Like actions popups and notifications, this setting DOES NOT support templates.

### Default dashboard

Set the default dashboard that is shown when you access Home Assistant base URL (e.g. https://homeassistant.local/)

Browser Mod supports three levels of default dashboard and applies them in the following priority order (highest first):

| Level | Scope | Overrides |
|-------|-------|-----------|
| **User** | Any browser, this user | Browser-level and global Browser Mod settings, and native Home Assistant defaults |
| **Browser** | This registered browser, any user | Global Browser Mod setting and native Home Assistant defaults |
| **Global** | All browsers, all users | Native Home Assistant defaults |

> NOTE: Browser-level default dashboard override requires **Sync Browser ID to login session** to be enabled. Global and User-level overrides work without sync session.
> When a Browser Mod default dashboard is active for a browser or user, the **Default Dashboard** row in the Home Assistant user profile is replaced with a notice that Browser Mod is managing the default dashboard. To restore the native picker, clear the relevant Browser Mod setting.

### Default action

Set the default action to be run when Browser is loaded or refreshed. This setting accepts the same action Config as per `browser_mod.popup` actions. For more information see the examples actions included in [Actionable popups](./popups.md#actionable-popups). If you are using Browser Mod [SERVICES](./services.md), in most cases you would omit `browser_id` or `user_id` so the service runs on the loading Browser.

__IMPORTANT__: Like actions popups and notifications, this setting DOES NOT support templates.

_Tips:_

1. Multiple actions can be called by using a list of actions. These are called in parallel, matching actions for popups and notifications.

    ```yaml
    - action: browser_mod.navigate
      data:
        path: /my-dashboard/second-view
    - action: browser_mod.notification
      data:
        message: Good Morning Dave
    ```

2. For fine grained control of timing, consider using `browser_mod.sequence`. Note here that only one top level action is used.

    ```yaml
    action: browser_mod.sequence
    data:
      sequence:
        - service: browser_mod.navigate
          data:
            path: /my-dashboard/second-view
        - service: browser_mod.delay
          data:
            time: 5000
        - service: browser_mod.notification
          data:
            message: Good Morning Dave
    ```

### Sidebar order

#### Home Assistant 2025.6 and onward

Home Assistant 2025.6 introduced a sidebar settings dialog to replace the in place edit mode. Browser Mod uses this dialog for editing sidebar order and visibility.

The editor allows any dashboard to be hidden and does not label a default, since settings can apply to multiple users with different defaults. Home Assistant still displays the active user's default dashboard in their sidebar, even if the saved settings hide it.

__IMPORTANT__: Home Assistant will store sidebar settings in the Home Assistant user profile. This will prevent Browser and Global sidebar settings from being applied. If a user has sidebar settings synced to their user profile, a warning will be display with an option to clear the synced settings to allow Browser Mod to take precedence.

#### Home Assistant prior to 2025.6

Set the order and hidden items of the sidebar. To change this setting:

- Click the "EDIT" button
- Change the sidebar to how you want it
- DO NOT click "DONE"
- Either add a new User or Browser setting or click one of the pencil icons to overwrite an old layout
- Click the "RESTORE" button

### Sidebar title

This changes the "Home Assistant" text that is displayed at the top of the sidebar.
Accepts Jinja [templates](https://www.home-assistant.io/docs/configuration/templating/). Variables available are `browser_id` and [`browser_entities`](./browser-entities.md) (undefined if Browser not registered).

### Hide interaction icon

This hides the icon in the bottom right corner which indicates that you need to interact with the browser window before Browser Mod will function completely. This does not remove the need for interaction. You can always check the need for interaction through the `video_interaction_required` and `audio_interaction_required` attributes of the `media_player` entity. For more information see [User interaction](#user-interaction).

### Full user interaction

This allows for a Full [user interaction](#user-interaction) check if required.

### Force full user interaction

The Force full [user interaction](#user-interaction) setting forces user interaction to always be Full user interaction, bypassing the minimal icon user interaction.

### Save screen state

This saves the screen state on browser disconnect and restores on browser reconnect. The screen state (on/off) and brightness are both saved. The state will be saved and restored for all browsers that have this setting applied, including those running Fully Kiosk.

### Camera resolution

Set the desired resolution for the camera in pixels using the format `width x height` (e.g., `1920 x 1080`). This [Frontend setting](#frontend-settings) allows you to control the quality and bandwidth usage of the camera stream. If not set, the browser will use its default resolution (typically 640 x 480).

Common resolutions:

- `640 x 480` - VGA (default if not specified)
- `1280 x 720` - HD (720p)
- `1920 x 1080` - Full HD (1080p)
- `2560 x 1440` - QHD (1440p)
- `3840 x 2160` - 4K (2160p)

> Note: The actual resolution used may depend on your camera's capabilities. The browser will try to use the closest available resolution to what you specify.

### go2rtc base URL

Set a go2rtc base URL to publish the Browser camera as a WHIP stream. Browser Mod will publish to `/api/webrtc?dst=<BrowserID>` under this base URL. For example, if the base URL is `https://go2rtc.example.local`, the Browser with ID `kitchen` publishes to `https://go2rtc.example.local/api/webrtc?dst=kitchen`.

See [go2rtc publishing](./go2rtc.md) for go2rtc setup, HTTPS, CORS, and troubleshooting notes.

---

#### Browser ID updates

While Browser Mod does its best to retain a Browser ID for browsers, it may change due to circumstances beyond Browser Mod's control (e.g. localStorage cleared due to Browser privacy settings). When a Browser ID changes, your Frontend settings tied to a Browser ID will not be applied.

The easiest way to handle this is to enable [Sync Browser ID to login session](./browser-panel.md#sync-browser-id-to-login-session), which automatically recalls the Browser ID from the server whenever local storage is cleared, as long as the same login session is used.

If you prefer a manual approach or cannot use session sync, you can follow the best practices listed below.

1. Turn off auto-register. This allows to control the register order, and also limits many new Browser IDs being registered in your environment of changing Browser IDs.
2. Don't lock the register but leave open to make the next step easy to accomplish.
3. When you need to change/revert the Browser ID, to restore Frontend settings, do the following in this exact order:
 a) Navigate to Browser Mod settings panel.
 b) Rename the automatically generated Browser ID string to be the same name as the Browser ID for existing Frontend settings you wish to apply.
 c) Enable Register toggle.

Using this method means that the new random Browser ID never has sent information to Browser Mod integration so no random Browser IDs to tidy up (though you can tidy up any rogue Browser IDs with browser_mod.deregister_browser).

---

#### User interaction

Due to Browser restrictions users may need to interact with a Browser after refresh to be able to play video/audio automatically with the media player created by Browser Mod for the Browser. Generally muted video will play automatically without needing interaction, but less so unmuted video and/or audio. To facilitate having the Browser ready to play video/audio, Browser Mod carries out interaction tests on Browser refresh. First Browser Mod checks if muted video can be played. If successful, Browser Mod next checks if unmuted video can be played. If one of these checks is not successful, Browser Mod will display an icon in the lower right of the Browser to show that user interaction is required.

![Tablet device showing interaction is required](https://github.com/user-attachments/assets/b98935b3-86e3-44bf-b745-4e0c4b6ad459)

When the user interaction icon is showing, a click/touch anywhere on the screen will cause Browser Mod to again check if video/audio can be played automatically. If successful, no further action is required. For some Browsers, user interaction is required __directly__ on an interactive element. If this is the case, a Frontend option is available to set [Full user interaction](#full-user-interaction) if user interaction is required. When this Frontend setting is set for a Browser, and the need for user interaction is detected, users will see a full interaction screen like that shown below. To facilitate successful Full user interaction, click the play button shown on the media controls. If successful, a short 'pop' sound will be heard and the Full interaction screen will be dismissed. If nothing happens it means there are further interaction issues and users will need to use the dismiss 'X' button to continue.

In some cases the icon-based minimal user interaction passes but playing unmuted video/audio automatically still fails. In this case you can try to set the [Force full user interaction](#force-full-user-interaction) setting for the Browser. This will bypass the minimal icon user interaction and use the Full user interaction directly on Browser load.

![Tablet device showing full interaction](https://github.com/user-attachments/assets/a1ce01af-091e-4618-bd8e-c50ebd05f9cf)

To allow for Full user interaction for a Browser, use the [Full user interaction](#full-user-interaction) Frontend setting.

To force Full user interaction for a Browser, use the Force full user interaction Frontend setting.

To not have any user interaction, the user interaction icon may be hidden using a [Frontend user setting](#hide-interaction-icon). This does not remove the need for interaction. You can always check the need for interaction through the `video_interaction_required` and `audio_interaction_required` attributes of the `media_player` entity for the Browser.

In some cases Browser Mod may not be able to detect the ability to play video/audio, but it works anyhow. In this case you may get warnings in Home Assistant logs when using media_player services. You can use one of the methods below to set logging levels and/or filters for these warnings. See Home Assistant [Logger](https://www.home-assistant.io/integrations/logger/) documentation for further information.

1. _Set logging level_

    ```yaml
    logger:
      logs:
        custom_components.browser_mod.media_player: error
    ```

2. _Filter warnings_

    ```yaml
    logger:
      filters:
        custom_components.browser_mod.media_player:
          - "Unmute browser.*"
          - "Playing video in browser.*"
          - "Playing audio in browser.*"
    ```
