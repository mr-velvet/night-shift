---
name: alarm
description: Wake a future session at a set time, or repeatedly, in a given folder — even after this session is gone and the machine restarted. Use when the user says "check back in an hour", "work on this every hour until morning", "remind yourself to continue at 9", "wake up when", or when night-shift work needs the next shift scheduled.
---

# alarm

The alarm clock belongs to the room, not to the person on shift. Scheduling inside the agent dies with the session, so night-shift uses your OS scheduler: one entry per machine runs `night-shift tick` every minute, and `tick` opens a new session in the folder of every alarm that is due.

## Once per machine

```sh
night-shift scheduler install          # Windows Task Scheduler, macOS launchd or Linux cron
night-shift scheduler install --print  # show what it would do, change nothing
night-shift scheduler uninstall
```

## Setting and clearing

```sh
night-shift alarm set --in 30                                   # once, in 30 minutes, in this folder
night-shift alarm set --at 2026-12-03T09:00:00-03:00            # once, at a time
night-shift alarm set --every 60 --until 2026-12-03T07:00:00-03:00   # hourly until 07:00
night-shift alarm set --dir ../other --message "Run the nightly report and update HANDOFF.md"
night-shift alarm list [--dir .]
night-shift alarm clear --id <id> | --dir . | --all
```

The default message tells the new session to read OBJECTIVE.md and HANDOFF.md and continue.

## What the new session is

By default `tick` runs `claude -p "<message>"` in the folder, with output in `~/.night-shift/sessions/`. Change it in `~/.night-shift/config.json`, for example to set permissions or use another agent:

```json
{ "session": ["claude", "-p", "{message}", "--permission-mode", "acceptEdits"] }
```

Headless sessions only do what their permissions allow. Decide that before leaving a task running overnight.

## Good habits

- Set the alarm before the session ends, not "later".
- Clear the folder's alarms when the objective is met.
- Don't set an alarm to insist on something blocked on a human.
