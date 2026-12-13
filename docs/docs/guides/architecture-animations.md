---
id: architecture-animations
title: Architecture animations
description: "Record a real Act app while simulated people use it, then replay what the framework did, narrated: commits, correlation, target streams, lanes, batches, leases, retries, timers and projections."
sidebar_position: 3.7
---

# Architecture animations

A [flow animation](./flow-animations.md) shows what an app means: actions, events and reactions. An architecture animation shows how Act runs it. You build the app from its own builder, let simulated people use it, record every call the framework makes to the store, and replay the recording, narrated, on a picture of Act's machinery.

**See one:** [WolfDesk at runtime](pathname:///architecture/wolfdesk.html) · [all architecture animations](pathname:///architecture/index.html)

## What you see

- **People.** Everyone who called an action in the run (customers, agents, a supervisor, an operator).
- **① Actions change state.** Each action as a card: who called it (a person, or a reaction), the state it loaded with its version before and after, and the events it committed.
- **② Settle**, the part the page is about:
  - **Subscriptions.** Each source stream splits into one target stream per reaction that reads it, drawn as a fork from the source to each target. A row shows how far the target has read, the events waiting in its queue, and its lease: leased by a lane, on a timer (with when it wakes), retrying, blocked, or caught up. A source whose targets are all resting folds into one line.
  - **A drain loop per lane**, stepping through claim, handle and ack with the batch it actually claimed.
- **③ Event log.** The newest events as big chips; the whole history before them as small dots.
- **④ Projections.** The read models as the app stored them, a few basic fields each, the latest changes first.
- **Colors that follow a stream.** A ticket's events and every target that reads it share one color, so you can follow one ticket across the whole picture.
- **Narration.** Each caption is spoken, and each beat lasts as long as its line. The first time Act does something (correlates, claims a batch, defers, retries, blocks, wakes a timer), it gets a line and a spotlight, and the rows it's about get a ring.
- **Scenarios that build on each other.** They run one after another on the same app and store, so tickets, subscriptions and read models pile up. The tabs jump ahead in the same run.

## Nothing is invented

The app is the one its module builds, with the same builder, the same build options and the same orchestration (auto settle, one drain loop per lane), on an in-memory store. The recording holds the store calls exactly as Act made them: commits with each event's cause, the correlation marks with each target's lane, each lane's claims with their leases and retry counts, acks with timers, blocks, and the operator's calls. Projection rows are read from the app's own tables after each batch. The player only replays them, slower than real time and skipping quiet stretches.

What the driver supplies is the people: who calls which action, and when. Outside services the app calls (a webhook receiver) are stubbed by the driver, so it can also take one down.

## Make one with Claude Code

The repo ships an `animate-act-architecture` skill. Ask for it in plain words:

```text
record and animate a day of packages/wolfdesk
```

The skill writes a driver for your app (`docs/architecture/<app>.driver.mts`), records a run into `docs/architecture/<app>.recording.json`, renders the narration and checks the replay.

## Record, narrate, preview

```bash
cd packages/wolfdesk
npx tsx ../../.claude/skills/animate-act-architecture/scripts/record.mts src/bootstrap.ts \
  --export app --driver ../../docs/architecture/wolfdesk.driver.mts \
  --out ../../docs/architecture/wolfdesk.recording.json
cd ../..

pnpm -F docs architecture:lines    # list every narrated line in docs/architecture/wolfdesk.voice.json
.venv/bin/python docs/scripts/architecture-voice.py --model <dir>   # render new lines with Kokoro (setup in the script)
pnpm -F docs architecture          # validate every recording and render docs/static/architecture/
open docs/static/architecture/wolfdesk.html
```

A line without a clip still shows its caption, timed for reading. Add `?seek=<seconds>` to the URL to open the replay at that point.

## Publish it

Commit the driver, the recording, the voice manifest and its clips, and merge them. `docs/architecture/*.recording.json` is part of the docs build (`pnpm -F docs build:all`), so the next docs deploy publishes the page at `/architecture/<app>.html` and adds it to the [gallery](pathname:///architecture/index.html).
