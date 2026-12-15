# ADR 0002: Sign Browser Mod payloads

- Status: Proposed
- Date: 2026-11-30; revised 2026-12-14
- Prerequisite: [PR #1432: enforce authorization for Browser settings](https://github.com/thomasloven/hass-browser_mod/pull/1432), and its ADR 0001
- Related: [PR #1423](https://github.com/thomasloven/hass-browser_mod/pull/1423)

## Context

Browser Mod can deliver actions to a browser running under another Home Assistant user's authority. JavaScript, sequences, popup callbacks and arbitrary card content can cause actions to run in the recipient's session. Browser IDs can be shared by multiple connections; the same user can have several sessions. Neither a Browser ID nor a claimed origin establishes who may execute an action.

The earlier proposed approval registry would require users to manage separate records for payloads already present in configuration. An inline signature can record an administrator's authorization alongside the action, while preserving a local path for actions that originate and execute within the same browser document.

## Decision

Use signed payloads for sensitive actions that cross a browser or authority boundary, and allow unsigned actions that originate and remain within the same browser document to execute locally without an approval check or server round trip. A locally triggered action with an explicit remote target crosses the boundary. The exception never applies simply because a callback is now executing in the receiving browser.

Enforcement is applied at every entry and execution path, not only at the top-level service. Server delivery verifies authorization per authenticated recipient connection, never by Browser ID or frontend-reported user data alone. Delivery and execution must fail closed when provenance, signature, signed scope or target cannot be established. Define a small, versioned schema of display-only actions that may cross the boundary without a signature; classify JavaScript, unknown payloads, arbitrary cards and executable callbacks as sensitive by default. Inspect sequences and nested actions recursively. Keep any delivery proof or authorization metadata separate from user-controlled payload fields.

### Local provenance and callbacks

Track provenance internally through sequences, popups, notification actions and deferred callbacks. Locally originated means the action was initiated in the current document and is not derived from a server-delivered or otherwise remote payload; it is not a browser ID, a matching user, an untrusted flag, or a new origin assigned at callback time. A server-delivered popup's timeout, button, icon or nested action retains its original remote provenance. A local sequence can execute locally until it requests a remote target; that request is checked at the boundary.

The current frontend exposes document events and callable service methods, so determining trustworthy provenance is a prerequisite for this exception, not an assumption. Remote-delivered card configurations and their nested actions must not be able to masquerade as fresh local events. Audit Home Assistant and custom-card execution paths and implement an unforgeable internal provenance mechanism where possible; if the distinction cannot be guaranteed for a path, require a valid signature or block that path under enforcement. The same-document exception does not defend against already malicious JavaScript or a compromised custom card running in that document.

### Signing and verification

Create a signing key pair once on first integration setup or upgrade of an existing installation, using a supported modern algorithm and cryptographically secure randomness. The private key stays server-side in protected, backup-aware integration storage; it is never delivered to any browser or exposed by an admin read API. Only an authenticated administrator can request signing through a server-authorized endpoint, after reviewing the exact scope. Admin-only UI visibility is not authorization. A public verification key, or a self-signed certificate containing it, can be distributed to verifiers with an installation-specific key identifier. The trust anchor is the key obtained from this installation through an authenticated channel, not the certificate's issuer. A certificate authority is not required, and a certificate alone does not prove a payload is authorized. Signing is separate from HTTPS/TLS and does not replace it.

The signed envelope covers a versioned, deterministic canonical representation of the complete outer Browser Mod action, nested executable content, permitted parameter schema and positions, caller and recipient restrictions, policy version, and key ID. Exclude only the signature field itself. Specify exact handling of types, duplicate keys, aliases, Unicode, default values and unsupported YAML constructs; reject ambiguity. Signatures are reusable authorization of that exact scope, not proof of a current user's identity or of one-time intent. Changes to a covered field invalidate the signature. Verify before dispatch and before any delayed sensitive action, and check each recipient against the signed scope. A valid signature cannot widen Home Assistant permissions or bypass explicit caller/target restrictions.

Maintain an administrator-controlled revocation mechanism for individual signature digests or signing keys, with audit metadata; check it at execution, including delayed callbacks. Signature validation alone cannot implement revocation. A compromised private key permits forged signatures until revoked. Define explicit rotation, recovery and backup/restore behavior: do not silently generate a new trusted key when existing key material is missing, corrupted or unavailable. Provide a Repair and recovery path, and communicate whether old signatures remain valid or must be re-signed. A clean new installation must not inherit another installation's trust without an explicit administrative restore or import. Browser-side verification requires authenticated distribution and rotation of trusted public keys and revocation state; without current trustworthy state, fail closed for remote actions.

### Inline editor workflow

Offer administrators a “Sign Browser Mod action” button in supported YAML editors. Parse the current document and locate the outermost Browser Mod action containing the cursor, including its targets and nested actions. If there are multiple possible scopes, malformed YAML, unsupported constructs or uncertain cursor context, ask the user to select or correct the scope; never sign a guessed subset. Show the complete action, recipients, callers, capabilities and parameter constraints for review. The authenticated server signs the reviewed canonical scope and returns only signature metadata, which the editor inserts without unnecessarily reformatting the YAML. Recheck that the editor document and selected scope have not changed while signing; cancel on a mismatch. Editing a signed field requires re-signing.

Home Assistant editor integration points and reliable cursor/scope detection must be investigated; this ADR does not assume a public extension API exists for every editor. Provide an admin-only Browser Mod panel workflow to paste, review and sign an action, with copyable YAML, when the button cannot be supported. Signing must not silently grant broad target or caller scopes. Configurations that refer to external popup cards or other mutable configuration cannot be treated as fully signed merely by signing a reference: include and bind the resolved executable content, require it to be separately signed, or fail closed until a safe design exists.

### Dynamic parameters and templates

Signing rendered values would invalidate signatures whenever values change; signing only an unverified YAML template would allow rendered values to alter executable structure. Provide an explicit signed template/envelope with declared typed, bounded parameters and approved insertion locations. Verify the signed template and schema, validate runtime values server-side before materialization, and ensure substitution changes only declared data fields. Never interpolate parameters into JavaScript source, service names, arbitrary actions or unrestricted target selectors. Parameter values do not need to be signed individually; schema, insertion points, code and allowed scopes do. Start with bounded strings, numbers, booleans, enums and bounded lists. Arbitrary HTML, card configurations, URLs and objects require separately reviewed constraints.

Home Assistant may render templates before Browser Mod receives a service call. Do not assume the integration can recover or verify the original YAML after rendering. The implementation must define a concrete envelope and supported invocation path that preserves the signed template until verification; ordinary dynamically rendered legacy calls cannot be treated as signed merely because their source once had a signature. Offer migration guidance or require re-signing for unsupported paths.

### Migration and Repairs

Add a global Enforce mode. New installations start enforced; existing installations retain legacy behavior with enforcement off through an explicit, durable installation migration marker. Do not infer legacy mode from a missing or corrupt store. Persist the policy choice and test upgrade, restore and reinstall behavior. Legacy mode retains the existing cross-browser exposure.

Create a persistent Home Assistant Repair while legacy mode is active, explaining the risk and linking to migration. Name the future release that changes the default only once maintainers commit to it; announce how explicit legacy choices will be treated. Enabling enforcement takes effect immediately; disabling it is an explicit administrator action that restores the Repair.

Provide an admin-only, rate-limited discovery service and panel to scan accessible configuration and optionally observe calls for a bounded period. Present untrusted, deduplicated candidates with known sources and scopes, and help the administrator locate and sign them. Discovery is incomplete and must never automatically sign or authorize observed payloads. Bound candidate retention and size; render safely and avoid logging code or sensitive values. Under enforcement, block unsigned or invalid sensitive cross-boundary actions, report a useful error, and surface a grouped Repair. Do not replay blocked actions after signing.

## Implementation and verification

1. Land the prerequisite settings authorization. Inventory all action entry points, delivery paths, rendering and callback chains; establish connection-level targeting and prove the local-provenance boundary.
2. Specify the canonical envelope, algorithm, key storage and lifecycle, revocation, signed scopes and authenticated public-key distribution. Implement admin-only signing and server verification.
3. Implement local execution, remote enforcement and provenance propagation across sequences, popups, cards and delayed callbacks. Fail closed for any path whose provenance or content cannot be bound.
4. Prototype editor integration and the panel fallback. Define and implement a signed parameter envelope that survives the chosen Home Assistant invocation path.
5. Implement discovery, Repairs and durable enforcement-mode migration. Test installation, upgrade, backup, restore, rotation, key loss and invalid or revoked signatures.
6. Test local unsigned actions, remote unsigned denial, mixed-user Browser IDs, same-user other sessions, forged provenance, remote popup callbacks, mutable referenced cards, target or code tampering, canonicalization ambiguity, signing races, template rendering, parameter injection and legacy migration. Run end-to-end tests in Home Assistant with supported editors and representative dashboards.

## Consequences and open work

Signatures keep authorization with YAML and avoid a registry lookup for each static payload, but revocation and key trust still require managed state. Signed YAML can be copied and replayed within its authorized scope; explicit caller and target constraints and any required expiry or one-use rules must be specified per capability. Existing legacy calls may need re-signing or migration, especially dynamically rendered calls. An administrator who can request signatures can authorize execution in other users' sessions. Exact editor support, canonical format, parameter envelope, propagation across frontend event paths and revocation checks remain implementation work and must be demonstrated before claiming enforcement.

## Alternatives considered

- A central approved-payload registry: offers straightforward revocation but requires separate records and management for YAML actions.
- A public certificate authority: does not establish that a signing key belongs to this installation or that its admin approved a payload; adds operational dependency without solving authorization.
- Same-user or same-Browser-ID automatic trust: can cross session or privilege boundaries.
- Auto-signing discovered traffic: lets untrusted traffic acquire authorization.
