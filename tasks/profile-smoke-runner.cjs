// Run fresh/restart and manual-copy/restart in distinct real Electron processes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
assert.equal(process.argv.length, 2, 'Profile runner accepts no scenario arguments');
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const evidence = fs.mkdtempSync(path.join(runtime, 'profile-run-'));
const executable = require('electron');
const results = [];
const manualData = {
  version: 2, activeCat: 'copied', categories: [{ id: 'copied', name: 'Copied list', icon: '📝' }],
  tasks: ['a', 'b'].map(id => ({ id: 'copied-' + id, catId: 'copied', title: 'Copied task ' + id.toUpperCase(),
    status: 'todo', done: false, date: '', time: '', desc: 'Original ' + id, priority: 'none',
    tags: [id], subtasks: [{ id: 'sub-' + id, text: 'Subtask ' + id, done: false }],
    comments: [{ id: 'history-' + id, text: 'History ' + id, createdAt: 1700000000000, updatedAt: null, source: 'user' }],
    commentDraft: { id: 'draft-' + id, text: '  Draft ' + id + '\n' },
    commentEditDraft: { commentId: 'history-' + id, text: 'Edit draft ' + id },
    createdAt: 1700000000000, extra: { owner: id } })),
  extra: { keep: 'Unknown envelope field' },
};
function prepare(manual) {
  const root = fs.mkdtempSync(path.join(runtime, 'profile-electron-'));
  const old = path.join(root, 'Task Nest ZI');
  fs.mkdirSync(path.join(old, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(old, 'tasknest.json'), JSON.stringify(manualData, null, 2));
  fs.writeFileSync(path.join(old, 'tasknest.bak.json'), JSON.stringify(manualData));
  fs.writeFileSync(path.join(old, 'window.json'), '{"v2":true,"pinned":true,"autoStartInit":true,"autoStart":false}');
  fs.writeFileSync(path.join(old, 'tasknest.json.pre-comments-synthetic.json'), 'Exact pre-comments archive\r\n');
  fs.writeFileSync(path.join(old, 'tasknest.json.corrupt-synthetic.json'), '{"damaged": [');
  fs.writeFileSync(path.join(old, 'backups', 'tasknest-2099-01-01.json'), JSON.stringify(manualData));
  fs.writeFileSync(path.join(old, 'nest.log'), 'Must not be copied\n');
  if (manual) {
    const profile = path.join(root, 'Taskofon');
    fs.mkdirSync(profile);
    // Deliberate user-side copy BEFORE Electron starts, never application migration.
    for (const name of ['tasknest.json', 'tasknest.bak.json', 'window.json', 'backups',
      'tasknest.json.pre-comments-synthetic.json', 'tasknest.json.corrupt-synthetic.json']) {
      fs.cpSync(path.join(old, name), path.join(profile, name), { recursive: true, errorOnExist: true, force: false });
    }
    fs.writeFileSync(path.join(root, 'manual-expected.json'), JSON.stringify(manualData));
  }
  return root;
}
function run(mode, root) {
  const args = [path.join(__dirname, 'profile-smoke.cjs'), '--mode=' + mode, '--root=' + root];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = process.platform === 'linux'
    ? spawnSync('xvfb-run', ['-a', executable, ...args], { env, encoding: 'utf8', timeout: 45000 })
    : spawnSync(executable, args, { env, encoding: 'utf8', timeout: 45000 });
  fs.writeFileSync(path.join(evidence, mode + '.stdout.log'), child.stdout || '');
  fs.writeFileSync(path.join(evidence, mode + '.stderr.log'), child.stderr || '');
  const lines = (child.stdout || '').split(/\r?\n/).filter(line => line.startsWith('TASKOFON_PROFILE_RESULT '));
  assert.ifError(child.error);
  assert.equal(child.status, 0, mode + ' child failed; inspect ' + evidence);
  assert.equal(lines.length, 1, mode + ' must emit exactly one fresh report');
  const report = JSON.parse(lines[0].slice('TASKOFON_PROFILE_RESULT '.length));
  assert.equal(report.mode, mode);
  assert.equal(report.platform, process.platform);
  assert.equal(report.status, 'PASS', report.error);
  assert.deepEqual(report.errors, []);
  results.push({ ...report, exitCode: child.status });
  console.log(mode + ': PASS (child exit 0)');
}
try {
  const fresh = prepare(false);
  run('fresh', fresh);
  run('restart', fresh);
  const manual = prepare(true);
  run('manual', manual);
  run('manual-restart', manual);
  assert.deepEqual(results.map(result => result.mode), ['fresh', 'restart', 'manual', 'manual-restart']);
  fs.writeFileSync(path.join(evidence, 'results.json'), JSON.stringify({ status: 'PASS', results }, null, 2));
  console.log('Profile evidence: ' + path.relative(path.dirname(__dirname), evidence));
} catch (error) {
  fs.writeFileSync(path.join(evidence, 'results.json'), JSON.stringify({ status: 'FAIL', results, error: error.stack }, null, 2));
  throw error;
}
