# dsh-auto-resume

Auto-resume on `max-tokens`: when a turn is cut off at the output-token
ceiling, this host plugin automatically sends the agent back to work with
a **visible notice message** in the conversation — no "continue" text from
the user is needed.

The six Config fields are also editable from the DSH web UI: the package
ships a client face (a settings page on the Plugins page). See
[Settings UI](#settings-ui-plugins-page) below and DESIGN.md §7 for the
verified persistence and live-apply behaviour.

## Design: a visible notice, not an empty message

The resume is a notice message (`source: { kind: 'auto-resume', form:
'notice' }`) that appears in the chat and tells the model its previous
output was cut off and to continue from the last real progress. An empty
message cannot say what happened, so the model would resume only from
history. A visible "continue" in the conversation is accepted — the
notice is that continue, written by the plugin instead of the user.

## How it works

1. The plugin subscribes to `session/event` (global) and watches for
   `turn/end` with `reason.kind === 'max-tokens'`.
2. It checks the guards below. If they pass, it obtains
   `agent.whenIdle()` — the promise resolves only once the driver has
   really gone idle after the turn ended.
3. On idle it calls `agent.followup()` with the notice message. A
   generation counter discards the resume if a new turn started
   meanwhile, and a queued-input check discards it if the user already
   has a message waiting.
4. The agent opens a new turn whose request carries the truncated
   assistant message as history, plus the notice as its trailing message.

## Guards (all configurable)

| Config | Default | What it does |
|---|---|---|
| `mode` | `rescue` | `rescue`: auto-resume on max-tokens. `observe`: log only, never follow up. |
| `maxConsecutiveRescues` | `3` | Max consecutive auto-resumes per session. Resets when a turn ends `completed` / `error` / `aborted`, or when the user sends a real (non-empty) message. After the cap, the plugin injects an exhausted notice and stops. |
| `skipEmptyTurns` | `true` | Never auto-resume a truncated turn that produced no visible output at all (no assistant text, no tool calls). Such a turn is pure reasoning with nothing visible to continue from; resuming it just burns another output budget. |
| `retryTemperature` | — (unset) | Temperature to use for resume requests; unset means unchanged. |
| `retryReasoningEffort` | — (unset) | Reasoning effort ID to use for resume requests (e.g. `low`); unset means unchanged. |
| `retryRequests` | `1` | How many requests after a resume use the sampling parameters above. |
| `language` | `auto` | Prompt language; `auto` follows the UI, default English. |

Why these guards exist:

- **Cap (default 3):** without it, a turn that keeps truncating would
  resume itself indefinitely until the provider's quota runs out.
- **Skip-empty-turn guard (default on):** a reasoning-only truncated
  turn produced nothing visible to continue from, so a resume would
  spend a full output budget on more reasoning before being cut again.
- **The notice fixes the resume, not the token burn:** how much budget
  reasoning consumes is a sampling choice, not a resume mechanism —
  see the recommendation below.

## Recommendation: try `retryReasoningEffort: low`

The plugin fixes the resume; it does **not** fix the token waste.
Reasoning can consume most of the per-response output budget before the
model produces text or tool calls. Valid effort IDs for the official
DeepSeek provider are `off` | `low` | `high` | `max`
(`packages/llm/llm-deepseek/src/config.ts:101`,
`serialize.ts:147-148`); other providers define their own IDs, so check
the provider's catalog. Recommendation, not a default: set
`retryReasoningEffort: low` so the resume requests spend their budget on
text and tool calls instead of re-thinking at full length.

## Settings UI (Plugins page)

Once the package is installed, the six fields above (everything except
`language`) are editable in the web UI — no `cordis.patch.yml` edit
needed:

**Plugins → dsh-auto-resume → Configure.** The row opens a settings
page with one control per field and a Save button; only a save writes.
Leaving the page drops staged edits. A field left blank (or reset)
falls back to its default.

Persistence and live-apply were verified against DeepSeek Harness
`dsh-v0.2.3-alpha.3` (full citations in DESIGN.md §7):

- **(a) Persistence — yes, edits land in `cordis.patch.yml`.** The
  web form writes through DSH's own settings service, which rewrites
  the profile's `cordis.patch.yml` atomically and reconciles the
  Loader. The plugin itself never touches the file — it only declares
  the fields `volatile()` in its Config schema.
- **(b) Live-apply — yes, for the six fields, no restart.** A
  config-only change to volatile fields commits the new values into
  the running fiber in place (`loader/volatile-update`); the host
  reads them via `.get()` at each use, so the next truncated turn
  already uses the edited values. A non-volatile field (`language`)
  still needs a patch.yml edit and a fiber restart.

Controls are text inputs — the shared settings-field component is
text-only, and the repo has no boolean/select field helper. So `mode`
takes `rescue` / `observe` and `skipEmptyTurns` takes `true` /
`false` as text (the hints say so); anything else is rejected and
blocks the save instead of being written. The three number fields
take a number, `retryReasoningEffort` takes a free string.

## Install

This package ships its own bundle patch. Add the row to the web
composition's profile, e.g. in
`packages/bundle/web-app/cordis.patch.yml`:

```yaml
- insert:
    - id: auto-resume
      name: 'dsh-auto-resume'
```

With overrides:

```yaml
- set:
    - id: auto-resume
      config:
        mode: rescue            # rescue | observe
        maxConsecutiveRescues: 3
        skipEmptyTurns: true
        retryReasoningEffort: low  # cheaper resume requests; unset means unchanged
```

Then rebuild/redeploy the deployment that serves the profile. The
client face ships in the same package (`./client` export + `dsh.client`
manifest in package.json) and is served automatically once the package
is installed — no extra row or install step for the settings page. To
stop auto-resume without uninstalling, set `mode: observe` (or remove
the row). A client indicator + stop control (turnTail slot) is a known
follow-up, not included here.

## Tests

`npm install` (dev dependencies only) then `npm test` — `node --test`,
16 tests, all passing:

- max-tokens turn/end schedules a visible notice followup after idle
- cap of 3: the 4th max-tokens turn injects the exhausted notice
- reasoning-only truncated turn skipped when `skipEmptyTurns` is true
  (and resumed when it is false)
- `observe` mode sends nothing
- new turn starting before idle discards the pending resume
- queued user input before idle discards the pending resume
- completed turn and real user message each reset the consecutive count
- resume requests use `retryTemperature` / `retryReasoningEffort`, once
- (client face) mode and boolean field specs: format/parse round-trips,
  invalid drafts rejected
- (client face) live volatile reads: flipping `mode`, raising the cap,
  flipping `skipEmptyTurns`, and clearing `retryTemperature` between
  turns each change the next turn's behaviour with no restart

The tests use a fake `ctx`/`agent` harness; they prove the plugin's own
scheduling and guards, not a live deployment. The field-spec tests
import `src/client/field-specs.ts` directly (node 24 type stripping);
the live-read tests apply the host with duck-typed Volatile refs
standing in for the Loader's volatile commit on a web edit.

## What is still unproven

- **End-to-end in a live deployment**: the plugin loaded via a profile
  row, firing on a real truncated turn, has not run — and neither has
  the settings page rendering in the real web client or the
  edit → save → apply round trip.
- **Provider acceptance**: the notice is an ordinary user text message,
  so any provider accepts it; what the model does with it depends on the
  model, not on this plugin.
- **Live-model continue-vs-repeat**: the resume works from history (the
  truncated output is already there); whether the model continues vs
  re-derives depends on the model.

## Verification

- `node --test test/*.spec.mjs`: **16 tests, 16 pass, 0 fail**.
- `node -e "import('./src/index.js')"` loads cleanly; only the named
  exports `name` / `inject` / `Config` / `apply` are present — no
  default export, per the repo rule (see DESIGN.md §6).
- **Client bundle built with the repo's own preset**: `tsdown` with
  `packages/client/tsdown.client.ts` emits `lib/client.js` (CJS
  lazy-factory via `window.__ModuleLoader__.load`, externals as
  `require`) and `lib/index.js` (host); the emitted client registers
  `plugins.row.config` under `dsh-auto-resume#auto-resume` (verified
  by reading the emitted `lib/client.js`). `lib/` is built output and
  is committed on purpose — GitHub installs have no build step, so the
  repo must ship `lib/client.js` or the settings UI never loads.
  Rebuild with the DSH checkout's `tsdown` binary after changing
  `src/` (vendored under `packages/client/`, or a probe config — see
  DESIGN.md §7) and commit the result; `npm run bundle` does not work
  standalone.
- `oxlint src/ test/`: **0 warnings, 0 errors**.
- Client typecheck (`tsc -p tsconfig.client.json`, paths into the
  harness repo): **0 errors in this package's files, 623 errors all in
  repo sources** — the repo's own client packages cannot typecheck
  outside the repo tree because their referenced `lib/types` outputs
  are only produced by a repo build. So the typecheck proves this package's
  files are syntactically consistent, but their imports resolve to
  `any` through the unbuilt references — it is weak evidence. The
  stronger checks are the preset bundle above and the line-by-line
  mirror of the repo's own settings-page code (DESIGN.md §7).
- Not verified: loading through the real Cordis loader / a profile row,
  workspace constraints, and any runtime behaviour — all require
  vendoring the package into the repo first; and the real web rendering
  and edit→apply path require a live deployment.
