#!/usr/bin/env node
// night-shift: long-running agent work that survives the session.
// Four pieces: Objective (OBJECTIVE.md), Handoff log (HANDOFF.md),
// Alarm clock (alarms.json + the OS scheduler running `tick` every minute)
// and Detached job (a process of its own, recorded in jobs/<id>.json).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');

const SELF = path.resolve(__filename);
const WIN = process.platform === 'win32';
const DEFAULT_MESSAGE = 'night-shift: wake up. Read OBJECTIVE.md and HANDOFF.md in this folder and continue from the next step.';

// ---------- arguments ----------
function parse(argv) {
  const out = { _: [], rest: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { out.rest = argv.slice(i + 1); break; }
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) out[k] = true; else { out[k] = v; i++; }
    } else out._.push(a);
  }
  return out;
}

// ---------- the night-shift home ----------
let HOME_OVERRIDE = null;
function home() { return path.resolve(HOME_OVERRIDE || process.env.NIGHT_SHIFT_HOME || path.join(os.homedir(), '.night-shift')); }
function ensure(p) { fs.mkdirSync(p, { recursive: true }); return p; }
function readJson(p, dflt) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return dflt; } }
function writeJson(p, v) { ensure(path.dirname(p)); const t = p + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2)); fs.renameSync(t, p); }
function now() { return process.env.NIGHT_SHIFT_NOW ? new Date(process.env.NIGHT_SHIFT_NOW) : new Date(); }
function newId() { return crypto.randomBytes(3).toString('hex'); }

// ---------- Alarm clock ----------
const alarmsFile = () => path.join(home(), 'alarms.json');
const loadAlarms = () => readJson(alarmsFile(), []);
const saveAlarms = (a) => writeJson(alarmsFile(), a);

function alarmSet(o) {
  const dir = path.resolve(o.dir || process.cwd());
  let at;
  if (o.at) at = new Date(o.at);
  else if (o.in !== undefined) at = new Date(now().getTime() + Number(o.in) * 60000);
  else at = now();
  if (isNaN(at)) throw new Error('invalid --at');
  const alarm = { id: newId(), dir, at: at.toISOString(), message: typeof o.message === 'string' ? o.message : DEFAULT_MESSAGE };
  if (o.every) alarm.every = Number(o.every);
  if (o.until) alarm.until = new Date(o.until).toISOString();
  const all = loadAlarms(); all.push(alarm); saveAlarms(all);
  return alarm;
}

function alarmClear(o) {
  const all = loadAlarms();
  const dir = o.dir ? path.resolve(o.dir) : null;
  const keep = all.filter(a => !((o.id && a.id === o.id) || (dir && a.dir === dir) || o.all === true));
  saveAlarms(keep);
  return all.length - keep.length;
}

function sessionCommand(message) {
  let cmd = null;
  if (process.env.NIGHT_SHIFT_SESSION) cmd = JSON.parse(process.env.NIGHT_SHIFT_SESSION);
  else cmd = readJson(path.join(home(), 'config.json'), {}).session;
  if (!Array.isArray(cmd) || !cmd.length) cmd = ['claude', '-p', '{message}'];
  return cmd.map(x => x.split('{message}').join(message));
}

function openSession(alarm) {
  const logs = ensure(path.join(home(), 'sessions'));
  const stamp = now().toISOString().replace(/[:.]/g, '-');
  const log = path.join(logs, `${stamp}-${alarm.id}.log`);
  const fd = fs.openSync(log, 'a');
  const [bin, ...args] = sessionCommand(alarm.message);
  const child = spawn(bin, args, { cwd: alarm.dir, detached: true, stdio: ['ignore', fd, fd], windowsHide: true });
  child.on('error', e => fs.appendFileSync(log, `night-shift: could not start ${bin}: ${e.message}\n`));
  child.unref();
  return { pid: child.pid, log };
}

function tick() {
  const t = now();
  const all = loadAlarms();
  const keep = [];
  const fired = [];
  for (const a of all) {
    const at = new Date(a.at);
    if (at > t || !fs.existsSync(a.dir)) { keep.push(a); continue; }
    fired.push({ id: a.id, dir: a.dir, ...openSession(a) });
    if (a.every) {
      let next = at.getTime();
      while (next <= t.getTime()) next += a.every * 60000;
      if (!a.until || next <= new Date(a.until).getTime()) keep.push({ ...a, at: new Date(next).toISOString() });
    }
  }
  saveAlarms(keep);
  return fired;
}

// ---------- Detached job ----------
const jobsDir = () => ensure(path.join(home(), 'jobs'));
const jobFile = (id) => path.join(jobsDir(), id + '.json');

function jobStart(o, rest) {
  if (!rest || !rest.length) throw new Error('usage: night-shift job start [--dir d] [--no-wake] -- <command...>');
  const id = newId();
  const dir = path.resolve(o.dir || process.cwd());
  const log = path.join(jobsDir(), id + '.log');
  const job = { id, dir, command: rest, log, startedAt: now().toISOString(), wake: o['no-wake'] !== true, status: 'running' };
  writeJson(jobFile(id), job);
  const runner = spawn(process.execPath, [SELF, '_run', id, '--home', home()], { cwd: dir, detached: true, stdio: 'ignore', windowsHide: true });
  runner.unref();
  job.runnerPid = runner.pid; writeJson(jobFile(id), { ...readJson(jobFile(id), job), runnerPid: runner.pid });
  return job;
}

function jobRun(id) {
  const job = readJson(jobFile(id), null);
  if (!job) process.exit(2);
  const fd = fs.openSync(job.log, 'a');
  const line = job.command.length === 1 ? job.command[0] : job.command.map(q).join(' ');
  const child = spawn(line, { cwd: job.dir, shell: true, stdio: ['ignore', fd, fd], windowsHide: true });
  writeJson(jobFile(id), { ...readJson(jobFile(id), job), commandPid: child.pid });
  child.on('exit', (code, signal) => {
    const cur = readJson(jobFile(id), job);
    if (cur.status === 'stopped') return;
    const exitCode = code === null ? null : code;
    writeJson(jobFile(id), { ...cur, status: 'exited', exitCode, signal: signal || null, endedAt: now().toISOString() });
    if (cur.wake) alarmSet({ dir: cur.dir, message: `night-shift: job ${id} ended with exit code ${exitCode} (log: ${cur.log}). Read HANDOFF.md, record the result and continue.` });
  });
}
function q(s) { return /[\s"]/.test(s) ? '"' + s.replace(/"/g, '\\"') + '"' : s; }

function alive(pid) { if (!pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

function jobStop(id) {
  const job = readJson(jobFile(id), null);
  if (!job) throw new Error('no job ' + id);
  writeJson(jobFile(id), { ...job, status: 'stopped', endedAt: now().toISOString() });
  if (WIN) spawnSync('taskkill', ['/PID', String(job.runnerPid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else { try { process.kill(-job.runnerPid, 'SIGTERM'); } catch {} }
  return job;
}

function jobList() {
  return fs.readdirSync(jobsDir()).filter(f => f.endsWith('.json')).map(f => readJson(path.join(jobsDir(), f), null)).filter(Boolean)
    .map(j => (j.status === 'running' && !alive(j.runnerPid) ? { ...j, status: 'gone' } : j));
}

// ---------- the OS scheduler entry that runs `tick` every minute ----------
const TASK = 'night-shift-tick';
function schedulerInstall(print) {
  const node = process.execPath;
  const h = home();
  if (WIN) {
    const vbs = path.join(ensure(h), 'tick.vbs');
    const body = `CreateObject("WScript.Shell").Run """${node}"" ""${SELF}"" tick --home ""${h}""", 0, False\r\n`;
    const args = ['/Create', '/F', '/SC', 'MINUTE', '/MO', '1', '/TN', TASK, '/TR', `wscript.exe "${vbs}"`];
    if (print) return `write ${vbs}:\n${body}\nschtasks ${args.join(' ')}`;
    fs.writeFileSync(vbs, body);
    return run('schtasks', args);
  }
  if (process.platform === 'darwin') {
    const plist = path.join(os.homedir(), 'Library', 'LaunchAgents', 'dev.night-shift.tick.plist');
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>dev.night-shift.tick</string>
<key>ProgramArguments</key><array><string>${node}</string><string>${SELF}</string><string>tick</string><string>--home</string><string>${h}</string></array>
<key>StartInterval</key><integer>60</integer>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${process.env.PATH}</string></dict>
</dict></plist>
`;
    if (print) return `write ${plist}:\n${body}\nlaunchctl load -w ${plist}`;
    ensure(path.dirname(plist)); fs.writeFileSync(plist, body);
    return run('launchctl', ['load', '-w', plist]);
  }
  const line = `* * * * * PATH="${process.env.PATH}" "${node}" "${SELF}" tick --home "${h}" # ${TASK}`;
  if (print) return `crontab line:\n${line}`;
  const cur = spawnSync('crontab', ['-l'], { encoding: 'utf8' }).stdout || '';
  const next = cur.split('\n').filter(l => l && !l.includes('# ' + TASK)).concat(line).join('\n') + '\n';
  return run('crontab', ['-'], next);
}
function schedulerUninstall() {
  if (WIN) return run('schtasks', ['/Delete', '/F', '/TN', TASK]);
  if (process.platform === 'darwin') {
    const plist = path.join(os.homedir(), 'Library', 'LaunchAgents', 'dev.night-shift.tick.plist');
    const r = run('launchctl', ['unload', '-w', plist]); try { fs.unlinkSync(plist); } catch {} return r;
  }
  const cur = spawnSync('crontab', ['-l'], { encoding: 'utf8' }).stdout || '';
  return run('crontab', ['-'], cur.split('\n').filter(l => l && !l.includes('# ' + TASK)).join('\n') + '\n');
}
function run(bin, args, input) {
  const r = spawnSync(bin, args, { encoding: 'utf8', input, windowsHide: true });
  return `${bin} exited ${r.status}${r.stdout ? '\n' + r.stdout.trim() : ''}${r.stderr ? '\n' + r.stderr.trim() : ''}`;
}

// ---------- brief: what a session reads when it starts in a folder ----------
function brief(dir) {
  dir = path.resolve(dir || process.cwd());
  const parts = [];
  for (const f of ['OBJECTIVE.md', 'HANDOFF.md']) {
    const p = path.join(dir, f);
    if (fs.existsSync(p)) parts.push(`--- ${f} ---\n${fs.readFileSync(p, 'utf8').trim()}`);
  }
  if (!parts.length) return '';
  const alarms = loadAlarms().filter(a => a.dir === dir);
  const jobs = fs.existsSync(path.join(home(), 'jobs')) ? jobList().filter(j => j.dir === dir && j.status !== 'stopped') : [];
  parts.unshift(`night-shift is active in this folder. CLI: node "${SELF}"`);
  parts.push(`--- alarms for this folder ---\n${alarms.length ? alarms.map(a => `${a.id} at ${a.at}${a.every ? ` every ${a.every} min` : ''}${a.until ? ` until ${a.until}` : ''}`).join('\n') : 'none'}`);
  parts.push(`--- detached jobs for this folder ---\n${jobs.length ? jobs.map(j => `${j.id} ${j.status}${j.exitCode !== undefined ? ` exit ${j.exitCode}` : ''} started ${j.startedAt} log ${j.log}`).join('\n') : 'none'}`);
  return parts.join('\n\n');
}

// ---------- main ----------
const USAGE = `night-shift — long-running agent work that survives the session

  night-shift alarm set [--dir d] [--at ISO | --in MIN] [--every MIN] [--until ISO] [--message TEXT]
  night-shift alarm list [--dir d]
  night-shift alarm clear (--id ID | --dir d | --all)
  night-shift job start [--dir d] [--no-wake] -- <command...>
  night-shift job status [ID]
  night-shift job stop ID
  night-shift tick                 fire the alarms that are due (the OS scheduler runs this every minute)
  night-shift scheduler install [--print] | uninstall
  night-shift brief [--dir d]      what a session should read when it starts here
Global: --home DIR (default ~/.night-shift, or NIGHT_SHIFT_HOME)`;

function main(argv) {
  const o = parse(argv);
  if (o.home) HOME_OVERRIDE = o.home;
  const [a, b, c] = o._;
  const p = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2));
  if (a === 'alarm' && b === 'set') return p(alarmSet(o));
  if (a === 'alarm' && b === 'list') { const d = o.dir ? path.resolve(o.dir) : null; return p(loadAlarms().filter(x => !d || x.dir === d)); }
  if (a === 'alarm' && b === 'clear') return p(`cleared ${alarmClear(o)}`);
  if (a === 'job' && b === 'start') return p(jobStart(o, o.rest));
  if (a === 'job' && b === 'status') { const l = jobList(); return p(c ? l.find(j => j.id === c) || `no job ${c}` : l); }
  if (a === 'job' && b === 'stop') { jobStop(c); return p(`stopped ${c}`); }
  if (a === '_run') return jobRun(b);
  if (a === 'tick') return p(tick());
  if (a === 'scheduler' && b === 'install') return p(schedulerInstall(o.print === true));
  if (a === 'scheduler' && b === 'uninstall') return p(schedulerUninstall());
  if (a === 'brief') { const s = brief(o.dir); if (s) p(s); return; }
  p(USAGE); if (a && a !== 'help' && a !== '--help') process.exitCode = 1;
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) { console.error('night-shift: ' + e.message); process.exit(1); }
}
module.exports = { main };
