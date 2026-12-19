---
name: animate-act-architecture
description: Records a real Act app (built from its own builder) while simulated people use it, then replays what the framework did (commits, correlation, source-to-target splits, lanes, batches, leases, retries, timers, projections) as a narrated animation of Act's machinery on the docs site. Use when the user asks to animate, visualize, record or explain how an Act app runs inside the framework (for example "animate how wolfdesk runs", "record a day of the calculator", "show wolfdesk's lanes and timers").
---

# Animate Act architecture

The sibling of `animate-act-flows`. A flow map shows the domain (actions → events → reactions). This skill shows Act running the app: it builds the real app, lets simulated people use it, records every store call the framework makes, and replays the recording, narrated, on a picture of Act's machinery, top to bottom in the order the data moves: people, actions changing state, the event log, settle (subscriptions as source → target forks, and a drain loop per lane with its real batches), then the projections' read models and the outside world. A rail on the right carries each reaction's call back up to the actions.

**Nothing in the picture is invented.** The app, its lanes, targets, retries and timers are whatever its builder makes; every move is a recorded store call; projection rows come from the app's own tables. The only authored part is the animation spec: the people, and which outside services are up. Don't simulate, don't invent a deployment, don't use metaphors. Deliver the animated page; record video only when asked.

| Path | What it is |
|---|---|
| `.claude/skills/animate-act-architecture/scripts/record.mts` | Runs the app under its animation spec and writes the recording. |
| `.claude/skills/animate-act-architecture/scripts/play.mts` | The generic driver: plays a spec's steps (the step and template reference is at its top). |
| `.claude/skills/animate-act-architecture/scripts/record-cells.mts` | The recorder for an app with cells: many tenants, a process per machine (`machine.mts`), a Postgres database of its own (`cell-database.mts`). `record.mts` hands over to it when the spec has `cells`. |
| `.claude/skills/animate-act-architecture/scripts/trace.mts` | How one store call is written in a recording, shared by both recorders. |
| `.claude/skills/animate-act-architecture/scripts/config.mts` | Reads lanes, reactions and action states from a built app. |
| `docs/architecture/<app>.animation.json` | The simulated people for one app, as data. All app knowledge lives here. |
| `docs/architecture/<app>.hooks.mts` | Optional: what can't be data (read models as rows, a clean database). |
| `docs/architecture/<app>.recording.json` | The recording the docs build replays. |
| `docs/architecture/<app>.voice.json`, `docs/architecture/voice/` | The narrated lines and their Kokoro clips. |
| `docs/architecture/player.html` | The generic replay player: the page, the clock, the captions and the dots. Never put app-specific code in it. |
| `docs/architecture/views/` | The two pictures the player can draw: `app.js` (one app on one store) and `cells.js` (an app on cells and machines). The build puts the one the recording needs into the page. |
| `docs/scripts/architecture.mjs` | `build`, `lines`, `render`, `video`, the captions, and the validator. |
| `docs/scripts/architecture-cells.mjs` | The captions for a recording with cells. |
| `docs/scripts/architecture-voice.py` | Renders a clip per new line with Kokoro, and records its length. |

User guide: `docs/docs/guides/architecture-animations.md`. Keep it in step when the player or the commands change.

## Steps

### 1. Write the animation spec

Read the app's actions, preconditions, its `main.ts` and its tests, and play believable people through the real actions. Copy the shape of `docs/architecture/wolfdesk.animation.json`:

- `app`, `title`, `subtitle`; `module` (the file that builds the app as shipped, relative to the spec) and `export`.
- `env`: what the app reads before it loads.
- `externals`: `{ <id>: { label, fetch } }` for each outside service. `fetch` is a URL substring (or `"*"`) the stubbed fetch answers for; a `{ "external": id, "down": true }` step makes it answer 503.
- `hooks` (optional): a module exporting `setup()` (before the app loads), `start(app)` (after), and `projections()`, the app's read models as plain rows with only the fields a reader needs (`{ tickets: [{ ticket, agent, status }] }`). The recorder snapshots it after every batch a projection acks.
- `scenarios`: `[{ title, summary, steps }]`, run in order on the same app and store. Steps and templates are listed at the top of `play.mts`. Put a `mark` before each chapter; marks become captions. Name streams explicitly (`ticket-3`), and use `{uuid:<key>}` for ids so one person keeps one id across scenarios.

Only add a step kind to `play.mts` when an app needs something no step can say, and keep it generic. Name actors by role (`customer 3`, `agent Ben`, `supervisor`): the player groups people by the first word when the rest is a number or a name. Pick timings that make the app's own timers fire in the run (WolfDesk: short `escalateAfter`, `reassignAfter`, `closeAfter` as `{date:<ms>}`). Cover what the app has: a burst that fills a batch, each timer waking, a retry, a block and an operator's `unblock`, reactions that commit back, a projection catching up.

### 2. Record

```bash
cd packages/<app>
npx tsx ../../.claude/skills/animate-act-architecture/scripts/record.mts \
  ../../docs/architecture/<app>.animation.json --out ../../docs/architecture/<app>.recording.json
```

For an app with cells, copy the shape of `docs/architecture/cells.animation.json` (its options and steps are listed at the top of `record-cells.mts`), and run the same command from `recipes/` or the app's package, with the docker Postgres up on port 5431:

```bash
cd recipes
npx tsx ../.claude/skills/animate-act-architecture/scripts/record.mts \
  ../docs/architecture/cells.animation.json --out ../docs/architecture/cells.recording.json
```

Then format it the way the repo lints it: `pnpm -s exec biome format --write docs/architecture/<app>.recording.json`.

Run it from the app's package, so its tsconfig resolves. A failed precondition in a step stops the run with the error: fix the spec, not the app. If the recording shows the app doing something wasteful (targets that never do work, timers that block each other), raise it with the user: the fix belongs in the app or in Act, not in the animation.

### 3. Narrate

```bash
pnpm -F docs architecture:lines
.venv/bin/python docs/scripts/architecture-voice.py --model <dir with kokoro-v1.0.onnx and voices-v1.0.bin>
```

Captions are worked out from the recording in `architecture.mjs` (`captions()`), so every app gets the same explanations; only the spec's marks are app-specific. `speakable()` turns a caption into what the voice says (stream names as words, short prefixes spelled out). Read every new line in `<app>.voice.json` before rendering: it must sound right.

### 4. Check the replay

```bash
pnpm -F docs architecture
node docs/scripts/architecture.mjs render docs/architecture/<app>.recording.json <scratch>/<app>.html --standalone
```

In Chrome or playwright, `window.__archTimeline()` lists each caption with its start in playback seconds, and `window.__archIdle(1)` lists the stretches where nothing moves and no line is read (there should be none; `__archIdle(1, true)` also counts stillness while a line plays); open `<scratch>/<app>.html?seek=<seconds>` for a frame. Look at the frame for every caption: the picture must show what the caption says, and the rows it names must be ringed. Then open the page itself for the user.

### 5. Publish

Work on a branch, commit the spec (and hooks), the recording, the voice manifest and clips, open a PR, and link the page from the app's example page. Never merge without the user's approval.

## Changing the player

`docs/architecture/player.html` replays any recording, with the view from `docs/architecture/views/` that fits it. They read only the recorded store calls, the config record.mts writes, and the captions architecture.mjs adds. When Act changes what a store call means (how a retry or a defer shows on a lease or an ack), update the player and the captions, re-record WolfDesk and the cells recipe, and look at every caption's frame again.
