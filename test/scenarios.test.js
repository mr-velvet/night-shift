// The five scenarios of the spec, as automatic proofs. No network; clock and home are injected.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CLI = path.join(__dirname, '..', 'bin', 'night-shift.js');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(100); } throw new Error('timed out'); }

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'night-shift-'));
  const home = path.join(root, 'home');
  const dir = path.join(root, 'work');
  fs.mkdirSync(dir, { recursive: true });
  // the "session" a tick opens: a tiny program that records the wake-up message in the work folder
  const session = JSON.stringify([process.execPath, '-e', "require('fs').appendFileSync('woke.txt', process.argv[1] + String.fromCharCode(10))", '{message}']);
  const ns = (args, now) => {
    const env = { ...process.env, NIGHT_SHIFT_HOME: home, NIGHT_SHIFT_SESSION: session };
    if (now) env.NIGHT_SHIFT_NOW = now; else delete env.NIGHT_SHIFT_NOW;
    const r = spawnSync(process.execPath, [CLI, ...args], { cwd: dir, env, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr || r.stdout);
    try { return JSON.parse(r.stdout); } catch { return r.stdout.trim(); }
  };
  const woke = () => (fs.existsSync(path.join(dir, 'woke.txt')) ? fs.readFileSync(path.join(dir, 'woke.txt'), 'utf8').trim().split('\n') : []);
  return { root, home, dir, ns, woke };
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

test('C1 the session dies mid-job: the job ends on its own, sets an alarm for now, and the next session wakes with the result', async () => {
  const w = world();
  const job = w.ns(['job', 'start', '--', process.execPath, '-e', 'setTimeout(()=>console.log("build ok"),500)']);
  const done = await until(() => { const j = w.ns(['job', 'status', job.id]); return j.status === 'exited' && j; });
  assert.strictEqual(done.exitCode, 0);
  assert.match(fs.readFileSync(done.log, 'utf8'), /build ok/);
  const alarms = w.ns(['alarm', 'list', '--dir', w.dir]);
  assert.strictEqual(alarms.length, 1);
  w.ns(['tick']);
  const lines = await until(() => w.woke().length && w.woke());
  assert.match(lines[0], new RegExp(`job ${job.id} ended with exit code 0`));
  assert.deepStrictEqual(w.ns(['alarm', 'list']), []);
});

test('C2 a whole night: hourly alarms from 22:00 to 07:00 wake ten sessions and then stop', async () => {
  const w = world();
  w.ns(['alarm', 'set', '--at', '2026-12-02T22:00:00Z', '--every', '60', '--until', '2026-12-03T07:00:00Z']);
  let fired = 0;
  for (let m = 0; m <= 10 * 60; m += 30) {
    const t = new Date(Date.parse('2026-12-02T21:30:00Z') + m * 60000).toISOString();
    fired += w.ns(['tick'], t).length;
  }
  assert.strictEqual(fired, 10);
  assert.deepStrictEqual(w.ns(['alarm', 'list']), []);
  await until(() => w.woke().length === 10);
});

test('C3 objective met: clearing the folder alarms means nothing wakes again', () => {
  const w = world();
  w.ns(['alarm', 'set', '--in', '0', '--every', '60']);
  w.ns(['alarm', 'set', '--in', '120']);
  assert.strictEqual(w.ns(['alarm', 'clear', '--dir', w.dir]), 'cleared 2');
  assert.deepStrictEqual(w.ns(['tick'], new Date(Date.now() + 86400000).toISOString()), []);
});

test('C4 blocked on a human: a session that sets no alarm is not woken again', () => {
  const w = world();
  fs.writeFileSync(path.join(w.dir, 'HANDOFF.md'), '## Blocked on\nThe deploy key. Waiting for the owner.\n');
  assert.deepStrictEqual(w.ns(['tick'], new Date(Date.now() + 86400000).toISOString()), []);
  assert.match(w.ns(['brief']), /Blocked on/);
});

test('C5 stop clean: stopping a job by id kills the whole process tree and wakes no one', async () => {
  const w = world();
  const pidFile = path.join(w.dir, 'grandchild.pid');
  const script = `const {spawn}=require('child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});require('fs').writeFileSync(${JSON.stringify(pidFile)},String(c.pid));setInterval(()=>{},1000)`;
  const job = w.ns(['job', 'start', '--', process.execPath, '-e', script]);
  const gpid = Number(await until(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8')));
  assert.ok(alive(gpid));
  w.ns(['job', 'stop', job.id]);
  await until(() => !alive(gpid));
  assert.strictEqual(w.ns(['job', 'status', job.id]).status, 'stopped');
  await sleep(500);
  assert.deepStrictEqual(w.ns(['alarm', 'list']), []);
});
