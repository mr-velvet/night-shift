---
name: handoff
description: Write HANDOFF.md, the log a session leaves for the next one in a long-running task. Use after every milestone of night-shift work, before a session ends, or when the user asks "write down where we are", "leave notes for the next session", "handoff".
---

# handoff

`HANDOFF.md` is the shift's log book. The next session reads it cold, maybe hours later, with nothing else in its head. Write it for that reader.

## Format

```markdown
# Handoff — <objective in one line>
Updated: 2026-12-03 02:40 -03:00

## Done
- Migrated the users table. Proof: commit 4f2a91c, `npm test` green (log: ~/.night-shift/jobs/a1b2c3.log).

## In progress
- Job d4e5f6: full build, since 02:31. Check: `night-shift job status d4e5f6`. Restart: `night-shift job start -- npm run build`.

## Next
1. When the build ends, deploy to staging.
2. Then run the smoke test against staging.

## Blocked on
- Nothing.
```

## Rules of the book

- **Facts, not conclusions.** "The API answered 401 at 02:10" — not "the token is dead". A conclusion written down becomes truth for the next reader, and they act on it without checking.
- **Every "done" has proof**: a commit, a URL that answers, a file, a log line. No proof, it goes back to "next".
- **Every "in progress" has a way to check and a way to restart.** The session that wrote it will not be there.
- **"Next" is ordered and concrete.** The next shift should be able to start on item 1 without thinking.
- **Rewrite, don't append.** It is the current state, not a diary. History lives in git.
- **"Blocked on" names who unblocks and what they must do.**
