const { test } = require('node:test');
const assert = require('node:assert/strict');
const pkg = require('../package.json');
const lock = require('../package-lock.json');

test('fork has a separate package, application and installer identity', () => {
  assert.equal(pkg.name, 'taskofon');
  assert.equal(lock.name, pkg.name);
  assert.equal(lock.packages[''].name, pkg.name);
  assert.equal(pkg.productName, 'Taskofon');
  assert.equal(pkg.build.productName, pkg.productName);
  assert.equal(pkg.build.appId, 'com.spitoutzi.tasknestzi');
  assert.equal(pkg.build.nsis.shortcutName, pkg.productName);
  assert.equal(pkg.build.nsis.artifactName, 'Taskofon-Setup-${version}.${ext}');
  assert.equal(pkg.build.nsis.runAfterFinish, false);
  assert.equal(pkg.build.nsis.deleteAppDataOnUninstall, false);
  assert.ok(pkg.build.files.includes('LICENSE'), 'Application MIT notice must ship inside app.asar');
});

test('NSIS registers Taskofon as the Windows uninstall publisher', async () => {
  const path = require('node:path');
  const { AppInfo } = require('app-builder-lib');
  const { readPackageJson } = require('app-builder-lib/out/util/packageMetadata');
  const { NsisTarget } = require('app-builder-lib/out/targets/nsis/NsisTarget');
  const metadata = await readPackageJson(path.join(__dirname, '../package.json'));
  const appInfo = new AppInfo({ metadata, config: pkg.build });
  const defines = { APP_FILENAME: 'Taskofon' };
  NsisTarget.prototype.configureDefinesForAllTypeOfInstaller.call({
    packager: { appInfo }, options: pkg.build.nsis, isWebInstaller: false,
  }, defines);
  assert.equal(defines.COMPANY_NAME, 'Taskofon',
    'NSIS writes COMPANY_NAME to the Windows uninstall Publisher field');
});

test('Taskofon uses supplied icons without changing the persistent profile identity', () => {
  const fs = require('node:fs');
  assert.equal(pkg.version, '1.0.1');
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.deepEqual(pkg.repository, {type: 'git', url: 'https://github.com/spitoutzi/taskofon.git'});
  assert.equal(pkg.build.win.icon, 'build/Taskofon.ico');
  for (const name of ['Taskofon.png', 'Taskofon.ico']) {
    assert.ok(pkg.build.files.includes('build/' + name));
    const bytes = fs.readFileSync(require('node:path').join(__dirname, '../build', name));
    assert.ok(bytes.length > 100, 'Icon must contain image data');
    assert.deepEqual(Array.from(bytes.subarray(0, name.endsWith('.png') ? 8 : 4)),
      name.endsWith('.png') ? [137,80,78,71,13,10,26,10] : [0,0,1,0]);
  }
});


for (const [label, prefix, suffix] of [['quit', 'Quit ', ''], ['startup', '', ' will open when you start your laptop'], ['load-error', 'restart ', ' to try again']]) {
  test('renderer uses Taskofon in ' + label + ' message', () => {
    const renderer = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/app.js'), 'utf8');
    assert.ok(!renderer.includes(prefix + 'Task Nest' + suffix), 'Old brand remains in a visible service message');
    assert.ok(renderer.includes(prefix + 'Taskofon' + suffix), 'New brand must replace the service message');
  });
}
