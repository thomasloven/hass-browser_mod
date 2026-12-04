# ADR 0002: Approve executable Browser Mod payloads

- Status: Proposed
- Date: 2026-11-30
- Prerequisite: [PR #1432: enforce authorization for Browser settings](https://github.com/thomasloven/hass-browser_mod/pull/1432), and its ADR 0001
- Related: [PR #1423](https://github.com/thomasloven/hass-browser_mod/pull/1423)

## Context

Browser Mod can deliver actions to a browser running under a different Home Assistant user's authority. JavaScript is an obvious example, but popup callbacks, sequences, custom cards and stored actions can also lead to execution. A Browser ID can have multiple connections belonging to different users. Checking only the sender's user or the Browser ID therefore does not establish authority for every recipient.

Existing installations depend on JavaScript, popups and dynamic data. A secure default must have a practical migration path and must not silently approve observed traffic.

## Decision

Introduce a server-side payload broker with two layers: all Browser Mod action payloads traverse the server, and payloads with sensitive capabilities require authorization. The server resolves targets and makes authorization decisions for each authenticated connection. Browser IDs, frontend-reported user data, and caller-supplied claims of origin are not proof of authority. Fail closed if origin, target, classification or policy cannot be established.

Define a narrow, explicit schema for ordinary display-only operations that do not need individual approval. JavaScript is always sensitive. Sequences are classified recursively; callbacks, arbitrary card content, unknown structures and other potentially executable content are sensitive by default. Classification is server-controlled and versioned. Review all paths that can cause execution, including settings, nested popup and notification actions, card actions and direct frontend calls. A partial broker is not a security boundary.

An administrator can approve an immutable canonical payload revision with explicit allowed callers and recipient scope. The server binds the approval to the full payload, schema, capabilities, policy version and scope. Changing any of these requires a new approval. Approval permits future matching calls; it does not execute or replay a pending call. Store approvals separately from configuration broadcast to browsers. Restrict all approval and policy read/write endpoints on the server to administrators, and record approver, revision, timestamps and revocation. Recheck policy and approval at dispatch and callback execution; revocation invalidates outstanding capabilities.

Browser callbacks return an opaque server-issued capability rather than an action definition. Bind it to the originating authority, recipient connection, approved revision, action slot and expiry. Limit replay according to the action's intended lifecycle; one-shot callbacks are consumed atomically. Validate allowed form values server-side. A callback from a recipient cannot acquire that recipient's authority merely by returning through its connection. Do not trust an absent user ID as proof that a call came from a trusted automation.

### Same-connection convenience

Allow an optional automatic rule for an action returning to its exact authenticated originating connection, where the server can prove that origin and preserve it through callbacks. It grants no authority over other connections, including other tabs, browsers, or sessions of the same user or administrator. Service calls lacking a provable connection cannot use this rule. Define and test its interaction with all delivery paths before enabling it; disable it when origin is uncertain.

### Parameters

Approved templates may declare parameters with explicit types, bounds, allowed values, requiredness and insertion locations. The server validates values before dispatch. Start with bounded strings, numbers, booleans, enums and bounded lists; arbitrary objects, HTML, card configurations and URLs need separate safe schemas and review. Parameters cannot change code, service names, action structure, selectors or targets except through an explicitly approved constrained choice. Values are data, never interpolated into JavaScript source. The administrator reviews both the code and how it uses parameters. Schema or scope changes create a new revision.

### Migration and Repairs

Add a global Enforce mode. New installations start enforced. On upgrade, existing installations retain legacy behavior with enforcement off, identified through a durable installation/storage migration marker rather than version alone. Persist the policy choice; do not silently fall back to legacy mode on missing, corrupt or unreadable state. Define and test restore and reinstall behavior. While enforcement is off the existing exposure remains; discovery does not protect the installation.

Create a persistent Home Assistant Repair when an existing installation runs in legacy mode. Explain the risk, link to migration and identify the future enforcement release once it is committed. The admin may enable enforcement immediately; disabling it is an explicit admin action that restores the warning. Distinguish installations not yet migrated from an explicit legacy choice, and announce the future transition and treatment of that choice before changing defaults.

Provide an admin-only, rate-limited `browser_mod.discover_payloads` service and panel controls. Scan accessible configuration and optionally observe runtime calls for a bounded period. Discovery is incomplete: generated actions, custom cards, templates and inaccessible YAML may only be found when exercised. Display known sources, callers, targets and capabilities without claiming unverified provenance. Bound and deduplicate candidates, limit retention and size, render content safely, and avoid logging payloads and sensitive parameter values.

Discovery creates untrusted, unapproved candidates only. The panel supports reviewing the complete payload and nested actions, approving a static call in place by exact canonical match and scope, rejecting it, or creating a parameterized template. It supplies migration snippets or links where possible. It must not infer broad wildcards from examples. Under enforcement, an unknown sensitive call is blocked, reported to its caller and recorded as a candidate; it is not replayed after approval. Group pending work in Repairs to avoid issue floods.

## Implementation and verification

1. Land the prerequisite settings authorization and establish connection-level delivery and authenticated origin tracking.
2. Inventory every execution path and implement the broker, safe schemas, callback capabilities and fail-closed enforcement. Preserve sequencing and asynchronous callback behavior without elevating authority.
3. Implement versioned approval storage, parameter validation, admin endpoints, audit and revocation.
4. Add discovery, migration UI, Repairs and durable installation policy migration; ship discovery and enforcement with the rollout described above.
5. Test nested callbacks and sequences, custom card paths, mixed-user connections sharing a Browser ID, same-user different connections, automation provenance, parameter injection, target changes, token replay/expiry/revocation, concurrent approvals, unknown payloads, reconnects, storage failure and upgrade/restore cases. Exercise normal legacy popup and JavaScript migrations in Home Assistant.

## Consequences and open design work

Enforcement can block existing actions until they are approved, and routing actions through the server changes latency and offline behavior. Discovery cannot prove completeness, and legacy mode intentionally retains the existing risk. Exact matching of rendered dynamic calls can produce many candidates; parameterization must remain explicit. Detailed protocol, safe schemas, permitted callback data, repair flow and enforcement-release timing require implementation review. This ADR is a proposed architecture, not a claim that the existing frontend or Home Assistant action system is already sandboxed.

## Alternatives considered

- Restrict JavaScript and sequences by user or Browser ID: insufficient for nested callbacks and shared Browser IDs.
- Trust all automation calls or all calls from the same admin: insufficient evidence of authority for a recipient connection.
- Automatically approve discovered calls: allows untrusted activity to create its own authorization.
- Require users to rewrite every static call before approval: creates avoidable migration work; exact in-place approvals preserve existing configurations.
