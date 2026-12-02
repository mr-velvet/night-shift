---
name: night-shift
description: Work on one objective for hours or days, across many sessions, without losing the thread. Use when the user says "keep working on this overnight", "work on this until it's done", "pick up where you left off", "continue the long task", or when a folder has OBJECTIVE.md or HANDOFF.md. Each session is one shift: read the handoff, do the next step, write the handoff, set the next alarm.
---

# night-shift

A long task outlives any single session. Sessions end: they idle out, hit limits, crash, or the machine sleeps. So the work does not live in the session. It lives in two files in the work folder, and the session is the person on shift: it reads the log, works, writes the log, and leaves.

Think of a hospital night shift. Whoever comes on reads the handoff book: what was done, what is still running, what comes next. They work on the patient's objective. Before leaving, they write in the book. The alarm calls the next shift. Lab tests that take long run on their own, and the result is waiting in the book.

## The four pieces

| Piece | Lives in | Who writes it |
|---|---|---|
| Objective | `OBJECTIVE.md` in the work folder | the human. The shift reads it and never rewrites it. |
| Handoff log | `HANDOFF.md` in the work folder | the shift, after every milestone (skill `handoff`) |
| Alarm clock | `~/.night-shift/alarms.json`, fired by your OS scheduler | the shift sets and clears alarms (skill `alarm`) |
| Detached job | a process of its own, `~/.night-shift/jobs/<id>.json` | the shift starts, checks and stops jobs by id (skill `detached-job`) |

The CLI is `bin/night-shift.js` at the plugin root (zero dependencies, Node 18+). The session-start hook prints its exact path together with the objective, the handoff, the alarms and the jobs of the folder. Below, `night-shift` means `node <that path>`.

## Starting a long task

1. Ask the human for the objective if there is none, and write `OBJECTIVE.md` with their words: what they want, how we know it is done, and until when it is worth working.
2. Make sure the OS scheduler entry exists once per machine: `night-shift scheduler install` (it runs `night-shift tick` every minute; `--print` shows what it would do).
3. Write the first `HANDOFF.md` and set the alarms the human asked for, e.g. hourly until 07:00:
   `night-shift alarm set --every 60 --until 2026-12-03T07:00:00-03:00`

## Every shift (including the first)

1. Read `OBJECTIVE.md` and `HANDOFF.md` (the hook already printed them).
2. Check what is "in progress": for each job, `night-shift job status <id>`. Ended: record the result. Gone: restart it from the line in the log.
3. Do the next step. Anything that takes more than a couple of minutes runs as a detached job, never in the session: `night-shift job start -- <command>`. When it ends it sets an alarm for now, and the next shift starts with the result.
4. After each milestone, rewrite `HANDOFF.md` (skill `handoff`).
5. Before leaving, make sure something will wake the next shift: a running job, or an alarm.

## Ending

- **Objective met** (the "done when" in OBJECTIVE.md is true, with proof): write the final handoff, `night-shift alarm clear --dir .`, and tell the human.
- **Blocked on a human** (a password, a decision, a physical step): write it under "Blocked on" and set no alarm to insist. Waking up to find the same block costs money and changes nothing. The human unblocks and starts the next shift.
- **The human says stop**: `night-shift job stop <id>` for each running job (it kills the whole process tree) and `night-shift alarm clear --dir .`.

## What this is not

- Not a watchdog. Nothing counts silence or retries on its own; the next shift reads the handoff and decides.
- Not memory of everything. The handoff holds what the next shift needs, not a diary.
