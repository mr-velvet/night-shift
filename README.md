# night-shift

**Long-running agent work that survives the session.**

Agent sessions end. They idle out, hit a limit, crash, or the laptop goes to sleep. Everything that lived inside the session goes with them: background processes, scheduled checks, the plan in its head. night-shift moves the work out of the session, so any session can be the one that continues it.

It is a [Claude Code](https://docs.claude.com/en/docs/claude-code) plugin with four skills, one session-start hook and a zero-dependency Node CLI that also works with any other agent.

## The idea: a hospital night shift

Whoever comes on shift reads the handoff book: what was done, what is still running, what comes next. They work on the patient's objective. Before leaving, they write in the book. The alarm calls the next shift. Lab tests that take long run on their own, and the result is waiting in the book.

| Piece | What it is |
|---|---|
| **Objective** | `OBJECTIVE.md`: what you want and how we know it is done. You write it; the agent never rewrites it. |
| **Handoff log** | `HANDOFF.md`: done (with proof), in progress (how to check, how to restart), next, blocked on. Rewritten after every milestone. |
| **Alarm clock** | Wakes a new session in a folder at a time or on a schedule. Run by your OS scheduler (Task Scheduler, launchd, cron), so it survives the session and a reboot. |
| **Detached job** | A long command as a process of its own. When it ends it records the exit code and sets an alarm for now, so the next session starts with the result. Stops cleanly by id, process tree included. |

The session is the person on shift: disposable. The work lives in files and in processes of their own.

## Install

In Claude Code:

```
/plugin marketplace add mr-velvet/night-shift
/plugin install night-shift@night-shift
```

Then, once per machine, let your OS scheduler run the alarm clock:

```sh
node ~/.claude/plugins/marketplaces/night-shift/bin/night-shift.js scheduler install
```

(The session-start hook prints the exact CLI path in any folder that has an `OBJECTIVE.md`.)

Without Claude Code, use the CLI and copy the skills into your agent's instructions:

```sh
npm install -g github:mr-velvet/night-shift
night-shift help
```

## Use

Tell the agent what you want and until when:

> Migrate the billing service to the new schema. Done when the integration tests pass on staging. Keep working every hour until 7am.

The `night-shift` skill writes `OBJECTIVE.md`, the first `HANDOFF.md`, and the alarms. Each hour a new session wakes in the folder, reads the handoff, does the next step, starts long builds as detached jobs, rewrites the handoff and leaves. In the morning, `HANDOFF.md` says what is done, with proof.

The CLI on its own:

```sh
night-shift alarm set --every 60 --until 2026-12-03T07:00:00-03:00
night-shift alarm list
night-shift job start -- npm run build
night-shift job status
night-shift job stop <id>
night-shift alarm clear --dir .
```

## Five scenarios it is built for

These are the automatic tests (`npm test`, no network, seconds):

1. **The session dies mid-build.** The build ends on its own, sets an alarm for now; the next session wakes with the exit code and the log.
2. **A whole night.** Hourly alarms from 22:00 to 07:00 wake ten sessions, then stop.
3. **Objective met.** The folder's alarms are cleared and nothing wakes again.
4. **Blocked on a human.** The session writes what it needs and sets no alarm to insist.
5. **Stop clean.** Stopping a job by id kills its whole process tree, and nobody is woken.

## Design choices

- **The OS scheduler, not the agent's.** Scheduling inside an agent session dies with it.
- **Facts in the handoff, not conclusions.** "The API answered 401 at 02:10", not "the token is dead". A written conclusion becomes truth for the next reader.
- **No watchdog.** Nothing counts silence or retries by itself. The next shift reads the book and decides.
- **Headless sessions do only what their permissions allow.** Configure the session command in `~/.night-shift/config.json` before leaving work running overnight.

## Where it comes from

A small, standalone extract of the practices we use to run a fleet of AI agents that ships production software every day. It has no dependency on our platform and none of its internals.

## License

MIT
