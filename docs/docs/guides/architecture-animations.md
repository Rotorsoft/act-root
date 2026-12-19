---
id: architecture-animations
title: Architecture animations
description: "Record a real Act app while simulated people use it, then replay what the framework did, narrated: commits, correlation, target streams, lanes, batches, leases, retries, timers and projections."
sidebar_position: 3.7
---

# Architecture animations

A [flow animation](./flow-animations.md) shows what an app means: actions, events and reactions. An architecture animation shows how Act runs it. You build the app from its own builder, let simulated people use it, record every call the framework makes to the store, and replay the recording, narrated, on a picture of Act's machinery.

**See one:** [WolfDesk at runtime](pathname:///architecture/wolfdesk.html) · [Many customers, a few cells](pathname:///architecture/cells.html) · [all architecture animations](pathname:///architecture/index.html)

## What you see

The zones run top to bottom in the order the data moves.

- **People.** Everyone who called an action in the run (customers, agents, a supervisor, an operator).
- **① Actions change state.** Each action as a card: who called it, the state it loaded with its version before and after, and the events it committed. A card a reaction made has a dashed outline and names the reaction and its lane.
- **② Event log.** The newest events as big chips; the whole history before them as small dots. Each event carries a four-character tag made from its whole **correlation id** (hover for the full id), in that correlation's color, so an action and everything its reactions commit after it share one tag (the action's card carries it too). A cursor marks how far correlate has read the log: events past it are faded until it reaches them. Events a reaction's action committed carry the same dashed outline as its card, and a ↻.
- **③ Settle**, the part the page is about:
  - **Subscriptions.** Each source stream splits into one target stream per reaction that reads it, drawn as a fork from the source to each target. A row shows how far the target has read, the events waiting in its queue, and its lease: leased by a lane, on a timer (with when it wakes), retrying, blocked, or caught up. A source whose targets are all resting folds into one line.
  - **A drain loop per lane**, stepping through claim, handle and ack with the batch it actually claimed.
- **Reactions call actions.** A rail on the right carries a reaction's call from the lane that ran it back up to the actions, where its events start the loop again: `Actions → {State} ← Reactions`.
- **④ Projections.** The read models as the app stored them, a few basic fields each, the latest changes first.
- **Outside world.** The services the app calls (a webhook's receiver), with the status each call got.
- **Colors that follow a stream.** A ticket's events and every target that reads it share one color, so you can follow one ticket across the whole picture.
- **Narration.** Each caption is spoken, and the replay keeps moving while it is, timed to reach the next caption as the line ends. A scenario's title card holds the picture while it's read. The first time Act does something (correlates, claims a batch, defers, retries, blocks, wakes a timer), it gets a line and a spotlight, and the rows it's about get a ring.
- **Scenarios that build on each other.** They run one after another on the same app and store, so tickets, subscriptions and read models pile up. The tabs jump ahead in the same run.

## Nothing is invented

The app is the one its module builds, with the same builder, the same build options and the same orchestration (auto settle, one drain loop per lane), on an in-memory store. The recording holds the store calls exactly as Act made them: commits with each event's cause, the correlation marks with each target's lane, each lane's claims with their leases and retry counts, acks with timers, blocks, and the operator's calls. Projection rows are read from the app's own tables after each batch. The player only replays them, slower than real time and skipping quiet stretches.

What the animation spec supplies is the people: who calls which action, and when. Outside services the app calls (a webhook receiver) are stubbed, so a scenario can also take one down.

## The animation spec

Each app's animation is one JSON file, `docs/architecture/<app>.animation.json`, like a flow animation's spec. It names the module that builds the app, the env it needs, its outside services, and the scenarios as steps that one generic player runs:

```json
{
  "app": "WolfDesk",
  "title": "WolfDesk at Runtime",
  "module": "../../packages/wolfdesk/src/bootstrap.ts",
  "export": "app",
  "hooks": "wolfdesk.hooks.mts",
  "env": { "NODE_ENV": "development" },
  "externals": { "tracker": { "label": "Incident tracker", "fetch": "*" } },
  "scenarios": [
    {
      "title": "The desk opens",
      "summary": "Two agents join, and the first ticket is opened.",
      "steps": [
        { "mark": "Ada joins the support desk" },
        { "do": "AddAgent", "stream": "agent-{uuid:Ada}", "actor": "desk admin",
          "payload": { "name": "Ada", "supportCategoryId": "{uuid:category}" } },
        { "until": { "rows": { "agents": 1 } } },
        { "do": "OpenTicket", "stream": "ticket-1", "actor": "customer 1", "payload": { "...": "..." } },
        { "sleep": 1200 }
      ]
    }
  ]
}
```

| Step | What it does |
|---|---|
| `{ "mark": "..." }` | A caption for this moment. |
| `{ "sleep": ms }` | Waits. |
| `{ "do": "<Action>", "stream", "actor", "payload" }` | Calls an action. An actor is a role name (`"customer 1"`) or `{ "id", "name" }`. |
| `{ "parallel": [steps] }` | Runs steps at the same time. |
| `{ "until": { "rows": { "<table>": n } } }` | Waits until a read model holds `n` rows. |
| `{ "until": { "state", "stream", "field" }, "as": "<name>" }` | Waits until a state's field is set, and names its value. |
| `{ "external": "<id>", "down": true }` | Takes an outside service down (`false` brings it back). |
| `{ "unblock": { ... } }` | Calls `app.unblock` with these arguments, as an operator would. |
| `{ "chain": [steps] }` | Runs steps in order, as one step of a `parallel`. |
| `{ "repeat": n, "every": ms, "step": { ... } }` | Runs a step `n` times, with a pause after each. `{n}` in the step counts from 1, or from `from`. |

Strings take templates: `{uuid:<key>}` is the same random id every time for one key, `{date:<ms>}` is a `Date` that many milliseconds from now, `{<name>}` is a value named with `as`, and `{name:<name>}` is the key whose uuid that value is (the agent's name for an agent id). A string that is only a template keeps the value's type, so a `{date:...}` payload field is a real `Date`. What can't be data goes in the optional hooks module: `setup()` before the app loads, `start(app)` after, and `projections()`, the app's read models as plain rows.

## Apps with cells

An app that serves [many customers from a few cells](https://github.com/Rotorsoft/act-root/blob/master/recipes/scaling/cells/README.md) gets a picture of its own: the people on top, then the machines and the table that says where each customer lives, then the cells with their events, subscriptions and read models. Each color is one customer. [Many customers, a few cells](pathname:///architecture/cells.html) shows signing up, finding the cell, who sees what, reactions, a machine that joins and one that stops, and moving a customer.

Add `cells` to the animation spec to record one. Every machine then runs as a process of its own, and they share a Postgres database that is made for the recording and dropped after it. It needs the repo's docker Postgres on port 5431.

```json
{
  "cells": ["us1", "us2"],
  "readModels": { "invoices": ["stream", "tenant", "amount", "paid"] },
  "people": { "Ann": "acme", "Bo": "beta", "a visitor": null },
  "replay": { "slow": 0.035 }
}
```

`readModels` names the tables of a cell to show and their columns, the key first. Include `tenant`, which gives a row its color. `people` says which customer each person works for, `null` for nobody. `replay.slow` is how many recorded milliseconds play in one: a smaller number is slower. These steps are for cells:

| Step | What it does |
|---|---|
| `{ "start": "machine 1", "cells": ["us1"] }` | Starts a machine. Without `cells`, it opens all of them. |
| `{ "stop": "machine 1" }` | Shuts a machine down cleanly. |
| `{ "ask": "sendInvoice", "by": "Ann", "stream", "payload" }` | Sends a request. The machines take turns, unless `on` names one. `of` asks about another customer, and `expect` names the status of a refusal you want. A 503 is sent again after its `Retry-After`. |
| `{ "read": "invoices", "cell": "us1", "by": "Ann" }` | Reads a whole table as that person, with no filter. |
| `{ "call": "move", "args": ["acme", "us2"] }` | Does what an operator does. |
| `{ "frozen": "acme" }` | Waits until that customer is frozen, in the middle of a move. |

`until.rows` names a table with its cell: `{ "us1.invoices": 2 }`. The hooks module is required here. It exports `open({ cells, connection })`, which opens the app's real machine and returns its `app`, `request`, `read`, `calls` and `close`, as [cells.hooks.mts](https://github.com/Rotorsoft/act-root/blob/master/docs/architecture/cells.hooks.mts) does. Record it from the `recipes` folder, or from your app's package if it has `pg`.

Start machines one after the other when the cells are new, as the example does.

## Make one with Claude Code

The repo ships an `animate-act-architecture` skill. Ask for it in plain words:

```text
record and animate a day of packages/wolfdesk
```

The skill writes the animation spec for your app (`docs/architecture/<app>.animation.json`, and a hooks module if it needs one), records a run into `docs/architecture/<app>.recording.json`, renders the narration and checks the replay.

## Record, narrate, preview

```bash
cd packages/wolfdesk
npx tsx ../../.claude/skills/animate-act-architecture/scripts/record.mts \
  ../../docs/architecture/wolfdesk.animation.json --out ../../docs/architecture/wolfdesk.recording.json
cd ../..

pnpm -F docs architecture:lines    # list every narrated line in docs/architecture/wolfdesk.voice.json
.venv/bin/python docs/scripts/architecture-voice.py --model <dir>   # render new lines with Kokoro (setup in the script)
pnpm -F docs architecture          # validate every recording and render docs/static/architecture/
open docs/static/architecture/wolfdesk.html
```

A line without a clip still shows its caption, timed for reading. Add `?seek=<seconds>` to the URL to open the replay at that point.

## Publish it

Commit the animation spec (and its hooks), the recording, the voice manifest and its clips, and merge them. `docs/architecture/*.recording.json` is part of the docs build (`pnpm -F docs build:all`), so the next docs deploy publishes the page at `/architecture/<app>.html` and adds it to the [gallery](pathname:///architecture/index.html).
