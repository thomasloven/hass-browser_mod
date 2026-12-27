# ADR 0001: Authorize Browser Mod settings writes on the server

- Status: Proposed
- Date: 2026-11-30
- Related: [PR #1432](https://github.com/thomasloven/hass-browser_mod/pull/1432)

## Context

Browser Mod settings can contain actions that run in a browser under its logged-in user's authority. Hiding configuration controls from non-admin users does not protect the WebSocket endpoints that write these settings. A non-admin could otherwise arrange for actions to run in another user's browser.

## Decision

Enforce authorization at the server endpoint. Global and user settings require an administrator. For Browser registration requests, discard non-admin changes to Browser settings and locks, and reject non-admin changes to locked Browsers. Unregistering any Browser requires an administrator, both through the WebSocket command and the deregistration service; this matches the admin-only frontend controls. Preserve auto-registration and camera and go2rtc toggles on unlocked Browsers. Validate Browser renames and move the stored record before yielding to persistence, so competing requests cannot take the destination between validation and the move.

These checks apply to requests regardless of which frontend or client sends them. The frontend's admin-only controls remain useful for presentation but are not the authorization boundary.

## Consequences

Existing stored actions are not reviewed or removed by this change. Non-admin self-service remains available within the limits above. Direct cross-user Browser service calls and approval of executable payloads are separate problems; this decision does not make them safe. Changes to those paths need their own design and tests.

## Alternatives considered

- Frontend-only restrictions: rejected because clients can call WebSocket endpoints directly.
- Reject every non-admin registration request: rejected because it would break supported auto-registration and device controls.
