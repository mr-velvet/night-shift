---
name: detached-job
description: Run a long command (build, test suite, data load, deploy, download) as a process of its own that survives the session, wakes the next session when it ends, and stops cleanly by id. Use instead of `nohup`, `&`, `disown`, `Start-Process` or background tool calls whenever something takes more than a couple of minutes, or when the user says "run this in the background", "let it run", "this will take a while".
---

# detached-job

Like a lab test: you send the sample, go on with your shift, and the result is waiting in the book. A detached job is not a child of the session, so the session can end and the job keeps going. When it ends, it records its exit code and sets an alarm for now in its folder, so the next session starts with the result.

```sh
night-shift job start -- npm run build          # in this folder; prints the job id
night-shift job start --dir ./api -- make test
night-shift job start --no-wake -- ./sync.sh    # don't wake anyone when it ends
night-shift job status [<id>]                   # running | exited (with exitCode) | stopped | gone
night-shift job stop <id>                       # kills the whole process tree
```

Output goes to `~/.night-shift/jobs/<id>.log`. Write the id, how to check and how to restart under "In progress" in HANDOFF.md.

## Why not `&` or `nohup`

- A background child of the session dies with it on many setups, and nobody hears when it ends.
- `nohup` survives, but leaves orphans: nothing knows its id, nothing stops its children, nothing wakes up for the result.

`job stop` uses `taskkill /T` on Windows and the process group elsewhere, so nothing is left hanging. Stop only jobs you started, by their id.
