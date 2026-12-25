# ADR 0002: Approve Browser Mod calls at the backend

- Status: Proposed
- Date: 2026-11-30; revised 2026-12-24
- Prerequisite: [PR #1432: enforce authorization for Browser settings](https://github.com/thomasloven/hass-browser_mod/pull/1432), and ADR 0001
- Related: [PR #1423](https://github.com/thomasloven/hass-browser_mod/pull/1423)

## Context

A Browser Mod service call received by the backend can deliver a payload to other browsers, where it runs in the receiving user's session. Payloads can include JavaScript, popup callbacks, sequences and other actions. A user able to submit an unrestricted call could therefore cause behavior in another user's browser.

Users need to retain existing service-call YAML, including rendered dynamic values, while an administrator can control which calls the backend delivers. Calls executed locally in the frontend do not cross this boundary.

## Decision

The backend includes a built-in, read-only deny rule for `browser_mod.javascript` service calls, including calls nested in incoming sequences, popup callbacks, notification actions and other supported nested action structures. The rule is visible in the rules list, fixed ahead of user-managed rules, and cannot be edited, disabled, deleted or reordered through the UI or backend APIs. No user-managed rule can be placed above it. It applies before delivery in every mode, to every caller and target, even when an allow template or broadcast rule matches. Reject the entire incoming call rather than silently removing a nested action. Detect supported action and service aliases and nested lists, and fail closed when a potentially executable incoming structure cannot be reliably inspected. Future updates may add further protected deny rules for other attack vectors.

The ban applies to the incoming call and its embedded action definitions. It does not block a `browser_mod.javascript` action that executes locally without reaching the backend. A `popup_card_id` reference is matched as a reference; the backend does not resolve or inspect the referenced card. If an action from that card later sends a Browser Mod call to the backend, the same unconditional ban and approval rules apply.

When Enforce mode is enabled, the backend also checks every other browser-directed Browser Mod service call it receives against administrator-managed allow and deny rules before delivery. Evaluate those rules in their displayed order after the protected rules; the first match determines the decision, and no match means deny. An allow rule matches the complete incoming action, data and targets against its template and must be enabled. This applies regardless of whether the call came from a browser, automation, script or another server source; a missing user ID does not itself imply trust. Component management services have their own authorization and are not browser-directed payloads.

Browser-directed calls from Home Assistant scripts and automations are subject to the same check, including when a client triggers the script or automation. An administrator having created the script or automation is not an exemption: triggers and their data can influence the resulting call. Match the actual Browser Mod call received by the backend, including rendered data and targets, against an approved template. Calls outside Browser Mod remain subject to their own Home Assistant authorization, not this template check.

Existing callers continue using normal Browser Mod calls. There is no signature, signed envelope, special parameter syntax in the calling configuration, or signing key. The backend matches the effective values it receives after any Home Assistant rendering. A local Browser Mod action that never reaches the backend remains local and requires no approval round trip. A new Browser Mod call that does reach the backend is checked independently, including one initiated by a popup or card.

The administrator creates, reviews, enables, orders and revokes user-managed rules through a Browser Mod rules panel. The panel distinguishes protected rules and explains why they cannot be changed; the server enforces those restrictions as well as administrator authorization for management APIs. User-managed rules and policy are stored durably on the server, separate from configuration broadcast to browsers. Changes take effect for subsequent calls; revocation does not undo actions already delivered. When Enforce mode is off, protected deny rules still apply while the user-managed rules and default-deny behavior are not enforced.

The panel includes an administrator-only test mode. An administrator can paste ordinary Browser Mod action YAML and evaluate it against the rules without sending the action, invoking a service, changing rules or creating a discovery candidate. The backend uses the same parsing, normalization, target interpretation, protected rules and matching logic as enforcement. Show the allow or deny outcome, the first matching rule or default-deny result, and a useful explanation. Show the actual outcome for the current mode; optionally simulate Enforce mode when it is off, clearly labeling the simulated result. A protected deny must appear in both outcomes. Report unresolved or invalid targets and inputs explicitly rather than claiming a successful match. For unrendered Home Assistant templates, require representative rendered values or a clearly identified supported preview; do not present a guessed result as the runtime decision. Treat pasted values as potentially sensitive and do not log or persist them by default.

### Template matching

Match the whole incoming structure recursively. Fixed fields must have the approved values and types; extra fields, actions or changed nested structure do not match unless explicitly permitted. Normalize only documented equivalent representations, without discarding fields that influence behavior. A template may declare bounded variables and where they may appear. Repeated occurrences of a variable in one match bind to the same value. Match literal text and values deterministically; do not treat variable values as regular expressions or templates. Reject ambiguous, invalid or unsupported templates. Bound template size, variable count and matching work.

For example, the following is illustrative approval syntax, not existing service-call YAML:

```yaml
action: browser_mod.popup
data:
  dismissable: true
  autoclose: false
  $browser_id:
    - browser_1
    - browser_2
  $user_id:
    - person.dev
    - person.dev2
  title: Test Title for ||$room||
  content: My popup content for ||$room||
  $room:
    - Kitchen
    - Bedroom
    - Lounge
```

A normal call specifying an allowed non-empty subset of each requested target list, and using the same allowed room in both strings, can match. Variables in this example stand for enumerated literal choices; they do not expand into arbitrary patterns. The approval editor explains which fields are variable and previews examples. The exact serialized syntax, escaping rules, types and supported variable positions are implementation work; approval metadata is not sent as part of ordinary calls.

The unconditional ban cannot be overridden by a template for fixed JavaScript code or variable data. Popup string content is rendered as HTML by the existing frontend, so a variable used there can change markup: make the permitted values visible during approval and do not infer an unrestricted safe-text wildcard. New parameter types or broad matching rules require explicit design and tests.

### Targets and broadcast

Browser and user selectors are combined as a union, consistent with existing behavior. An approval for a Browser ID permits that Browser's selected connections regardless of their logged-in user; an approval for a user selector permits that user's matching connections across browsers. The UI explains both effects. A more restrictive Browser-and-user intersection is not implied by specifying both selectors; any such constraint must be a separate explicit feature.

Match requested target lists as subsets of the approved lists, after handling strings, lists, aliases, device IDs, area IDs and person/user resolution according to documented service semantics. Unknown or unapproved selectors cannot widen the allowed set. Resolve user-directed recipients using authenticated connection identities, not frontend-reported user data. Resolve the target set and enforce the decision for every recipient connection before sending; a Browser ID can have several connections. Keep authorization and delivery consistent if connections or relevant mappings change.

Absent or empty targets that have broadcast semantics require explicit broadcast approval, such as approval metadata `allow_broadcast: true`. A specific-target approval never implies broadcast. Broadcast approval also permits a targeted subset of the same otherwise-matching action. Do not confuse a selector that resolves to no recipients with an absent selector that means all.

### Callbacks and popup cards

A popup's incoming payload, including callback definitions and their nested fields, is matched as part of the parent call. The approval panel displays a tree of callbacks so an administrator can review them together. Matching the parent permits those included callbacks to run locally; no separate callback approval, callback token or forced server round trip is required. If a callback later makes a Browser Mod call to the backend, that call is checked as a new call.

A `popup_card_id` is a reference in the incoming call. An approval may fix or constrain that ID; it does not approve, inspect or bind the contents of the referenced card. The card behaves like other cards: local actions execute locally and any Browser Mod call sent to the backend is checked there.

Form inputs and callback data follow the same check boundary. When form values are submitted in a new browser-directed Browser Mod call to the backend, the backend matches that call, including the submitted values, against approved templates before delivery. When a callback uses form values only in the receiving browser, it remains local and does not make a backend call to check. The current frontend merges form values into callback data; the approval UI can show form fields and callback structure where present. Neither case needs a separate callback approval mechanism.

### Enforce mode, discovery and Repairs

New installations start with Enforce mode on. Existing installations retain legacy behavior with enforcement off when upgraded, using a durable installation/storage migration marker. A missing or corrupt store must not silently enable legacy mode. Persist policy choices and define restore and reinstall behavior. When enforcement is off, the unconditional backend JavaScript ban still applies; other existing cross-browser behavior and its exposure remain.

Raise a persistent Home Assistant Repair while legacy mode is active. Explain the exposure, link to migration, and identify the future enforcement release once maintainers have committed to one. Enabling enforcement takes effect immediately; disabling it is an explicit administrator action that restores the warning. Before changing the default for existing installations, announce how an explicit choice to stay in legacy mode will be treated.

Provide an admin-only, rate-limited discovery service and panel. Scan accessible configuration where practical and optionally observe calls for a bounded period. Discovery creates untrusted candidates, never approvals. Administrators can paste a call or select a candidate, inspect the full action and callback tree, mark values as bounded variables, review target and broadcast permissions, and approve the resulting template. Identify sources only when known. Deduplicate and bound candidates, avoid sensitive payloads in logs and Repair text, and make clear that discovery cannot find every dynamically generated or unexercised call.

When enforcement blocks a call, return a useful error and make it available as a candidate where appropriate. Group pending work in Repairs and do not replay blocked calls after approval.

## Implementation and verification

1. Land the prerequisite settings authorization and inventory browser-directed service entry points and target resolution. Implement the unconditional backend JavaScript ban independently of Enforce mode, covering nested incoming actions while preserving local calls.
2. Specify and implement the template grammar, normalization, deterministic recursive matching and admin-only storage and APIs. Define target, user, area, device and broadcast semantics before enabling enforcement.
3. Add the approval panel, callback review tree, discovery, Repairs and durable policy migration. Preserve ordinary local frontend calls.
4. Test exact and variable matches; repeated variables; extra fields and nested callbacks; permitted and denied browser/user subsets; their union; authenticated mixed-user connections; all selector aliases; missing, empty and broadcast targets; revocation; storage failures; upgrades and restores; and calls from browsers, automations and scripts. Include client-triggered scripts and automations, varying rendered values and targets, and calls without a user ID. Verify that rule testing has no execution or discovery side effects and reports the same decision and matching rule as enforcement, including protected denies and mode simulation.
5. Exercise popup cards, form callbacks and JavaScript in Home Assistant. Confirm that the protected rule cannot be edited, disabled, removed, bypassed or reordered through UI or API; direct and nested backend JavaScript calls are rejected in every mode and cannot be allowed by another rule, including calls from scripts and automations. Confirm that JavaScript which remains local still works, that a changed incoming callback is rejected, that a local callback stays local, and that a subsequent backend call is matched with the submitted form values.

## Consequences and limitations

The security boundary is delivery of a browser-directed Browser Mod call by the backend. Direct or embedded `browser_mod.javascript` actions are rejected at that boundary in every mode. Other payloads' included local callbacks run in the recipient browser; any subsequent browser-directed Browser Mod call received by the backend is checked independently with the values it contains. A referenced card's contents are outside the incoming call's match, and the card's later backend calls are checked in the same way. Local `browser_mod.javascript` calls remain unaffected.

Approval of a fixed Browser ID can reach any authenticated connection on that ID, including an administrator. Template authors should deliberately choose permitted targets and variable values. Discovery is incomplete, and existing installations remain exposed while legacy mode is active. The grammar, scope controls, handling of dynamically changing target mappings and UI need implementation review. This decision does not assert that the complete system is already secured.

## Alternatives considered

- Inline signatures: add key lifecycle and editing complexity while the backend already has access to an approval store.
- Separate approval for every local callback: unnecessary when its definition is included in the incoming approved payload; later backend calls remain independently checked.
- Inspect or bind referenced popup card contents: unnecessary for checking the incoming call; the reference is matched and the card follows normal action behavior.
- Automatically approve discovered calls: lets observed, potentially untrusted activity create its own authorization.
