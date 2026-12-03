param(
  [ValidateSet('isolation-smoke', 'baseline-smoke', 'cpu-probe', 'ui-smoke', 'comments-smoke', 'layout-smoke', 'surface-smoke', 'recovery-smoke')]
  [string]$Check = 'isolation-smoke',
  [ValidateSet('backup', 'temporary', 'no-backup', 'archive-denied')]
  [string]$RecoveryMode = 'backup',
  [ValidatePattern('^([a-z0-9-]+(,[a-z0-9-]+)*)?$')]
  [string]$Cases = ''
)
$ErrorActionPreference = 'Stop'
if ($Cases -and $Check -notin @('ui-smoke', 'comments-smoke', 'layout-smoke')) { throw 'Cases are supported only for UI checks.' }
$sourceRoot = Split-Path $PSScriptRoot -Parent
$runtime = Join-Path $PSScriptRoot '.runtime'
$work = Join-Path ([IO.Path]::GetTempPath()) ('TaskNestZI-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
Copy-Item -Path (Join-Path $runtime 'electron-win') -Destination (Join-Path $work 'electron') -Recurse
New-Item -ItemType Directory -Path (Join-Path $work 'app') | Out-Null
$appRoot = Join-Path $work 'app'
foreach ($name in @('main.js', 'preload.js', 'package.json')) {
  Copy-Item (Join-Path $sourceRoot $name) (Join-Path $appRoot $name)
}
foreach ($name in @('src', 'build')) {
  Copy-Item (Join-Path $sourceRoot $name) (Join-Path $appRoot $name) -Recurse
}
New-Item -ItemType Directory -Path (Join-Path $appRoot 'tasks') | Out-Null
Copy-Item (Join-Path $PSScriptRoot ($Check + '.cjs')) (Join-Path $appRoot 'tasks')
if ($Check -in @('layout-smoke','surface-smoke')) { Copy-Item (Join-Path $PSScriptRoot 'layout-motion-oracle.cjs') (Join-Path $appRoot 'tasks') }
$stdout = Join-Path $work 'stdout.log'
$stderr = Join-Path $work 'stderr.log'
$process = [Diagnostics.Process]::new()
$process.StartInfo.FileName = Join-Path $work 'electron\electron.exe'
$process.StartInfo.Arguments = '"' + (Join-Path $appRoot ('tasks\' + $Check + '.cjs')) + '"'
if ($Check -eq 'recovery-smoke') { $process.StartInfo.Arguments += ' --mode=' + $RecoveryMode }
if ($Cases) { $process.StartInfo.Arguments += ' --case=' + $Cases }
$process.StartInfo.WorkingDirectory = $appRoot
$process.StartInfo.UseShellExecute = $false
$process.StartInfo.RedirectStandardOutput = $true
$process.StartInfo.RedirectStandardError = $true
if (-not $process.Start()) { throw 'Could not launch isolated Electron.' }
$outTask = $process.StandardOutput.ReadToEndAsync()
$errTask = $process.StandardError.ReadToEndAsync()
if (-not $process.WaitForExit(180000)) {
  Stop-Process -Id $process.Id -ErrorAction SilentlyContinue
  throw 'Isolated Windows check exceeded 180 seconds.'
}
$exitCode = $process.ExitCode
$outText = $outTask.GetAwaiter().GetResult()
$errText = $errTask.GetAwaiter().GetResult()
[IO.File]::WriteAllText($stdout, $outText)
[IO.File]::WriteAllText($stderr, $errText)
Write-Output $outText
if ($errText.Length -gt 0) {
  Write-Output '--- Electron diagnostics ---'
  Write-Output $errText
}
$record = @{ check = $Check; exitCode = $exitCode; workspace = $work }
[IO.File]::WriteAllText((Join-Path $runtime 'windows-last-run.json'), ($record | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText((Join-Path $runtime ('windows-' + $Check + '-run.json')), ($record | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
$artifacts = Join-Path $runtime ('windows-' + $Check)
New-Item -ItemType Directory -Path $artifacts -Force | Out-Null
foreach ($pattern in @('*-results.json', 'ui-*.png', 'ui-detail-geometry-*.json', 'comments-*.png', 'comments-layout-geometry.json', 'layout-*.png', 'layout-*.json')) {
  Get-ChildItem -Path (Join-Path $appRoot ('tasks\.runtime\' + $pattern)) -ErrorAction SilentlyContinue |
    Copy-Item -Destination $artifacts
}
if ($exitCode -ne 0) { throw "Windows check failed: $exitCode" }
if ($Check -eq 'surface-smoke') {
  # This path belongs to the unique child workspace, never to copied old artifacts.
  $report = Get-Content -LiteralPath (Join-Path $appRoot 'tasks\.runtime\surface-smoke-results.json') -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
  $expected = @('fixture-ready','startup-width','closed-shape','open-0','close-0','open-1','close-1','overlay-union','compact-toast-undo','zoom-toast','motion-mask','reverse-mask','rapid-mask','mini-mask','idle-shape','invalid-mask','compact-anchor')
  $observed = @($report.reached)
  if ($null -eq $report -or $report.name -cne 'fixed-surface' -or $report.status -cne 'PASS' -or $report.platform -cne 'win32' -or
      $report.reached -isnot [array] -or $observed.Count -ne $expected.Count -or
      @($observed | Select-Object -Unique).Count -ne $observed.Count -or
      @(Compare-Object $expected $observed -CaseSensitive).Count -ne 0 -or
      $report.errors -isnot [array] -or $report.errors.Count -ne 0 -or
      $report.nativeMutations -isnot [array] -or $report.nativeMutations.Count -ne 0 -or $report.error) {
    throw 'Windows surface report is incomplete or failed.'
  }
}
if ($Check -eq 'layout-smoke') {
  $report = Get-Content -LiteralPath (Join-Path $appRoot 'tasks\.runtime\layout-smoke-results.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $expected = @('category-initial','composer','fixed-panels','motion','native-frame','edge','rapid','late-close','reduced-motion','mini')
  if ($Cases) { $expected = @($Cases.Split(',')) }
  $observed = @($report.results | ForEach-Object { $_.name })
  if ($report.status -ne 'PASS' -or $report.platform -ne 'win32' -or $observed.Count -eq 0 -or
      $observed.Count -ne $expected.Count -or @($observed | Select-Object -Unique).Count -ne $observed.Count -or
      @(Compare-Object ($expected | Sort-Object) ($observed | Sort-Object)).Count -ne 0 -or
      @($report.results | Where-Object { $_.status -ne 'PASS' }).Count -ne 0) { throw 'Windows layout report is incomplete or failed.' }
}
if ($Check -eq 'comments-smoke') {
  $report = Get-Content -LiteralPath (Join-Path $appRoot 'tasks\.runtime\comments-smoke-results.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $expected = @('available','edit-hover','publish','keyboard','edit-time','retry','edit-buttons-refusal','draft-refusal','timestamp-24h','drafts','duplicate','layout','undo-clear-publish','undo-clear-edit')
  if ($Cases) {
    $requestedCases = @($Cases.Split(',') | Select-Object -Unique)
    foreach ($case in $requestedCases) { if ($case -notin $expected) { throw ('Unknown comments case: ' + $case) } }
    $expected = $requestedCases
  }
  $observed = @($report.results | ForEach-Object { $_.name })
  if ($report.status -ne 'PASS' -or $report.platform -ne 'win32' -or $report.restore -ne $false -or
      $observed.Count -ne $expected.Count -or @($observed | Select-Object -Unique).Count -ne $observed.Count -or
      @(Compare-Object ($expected | Sort-Object) ($observed | Sort-Object)).Count -ne 0 -or
      @($report.results | Where-Object { $_.status -ne 'PASS' }).Count -ne 0) { throw 'Windows comments report is incomplete or failed.' }
  if (-not $Cases) {
    # A second OS process uses the exact disposable profile from this unique run.
    $restore = [Diagnostics.Process]::new()
    $restore.StartInfo = $process.StartInfo
    $restore.StartInfo.Arguments += ' --restore'
    if (-not $restore.Start()) { throw 'Could not launch comments restart check.' }
    $restoreOut = $restore.StandardOutput.ReadToEndAsync()
    $restoreErr = $restore.StandardError.ReadToEndAsync()
    if (-not $restore.WaitForExit(90000)) { Stop-Process -Id $restore.Id -ErrorAction SilentlyContinue; throw 'Comments restart timed out.' }
    $restoreExitCode = $restore.ExitCode
    [IO.File]::WriteAllText((Join-Path $work 'restore-stdout.log'), $restoreOut.GetAwaiter().GetResult())
    [IO.File]::WriteAllText((Join-Path $work 'restore-stderr.log'), $restoreErr.GetAwaiter().GetResult())
    $restoreRecord = @{ check = 'comments-restore'; exitCode = $restoreExitCode; workspace = $work }
    [IO.File]::WriteAllText((Join-Path $runtime 'windows-comments-restore-run.json'), ($restoreRecord | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
    $restored = Get-Content -LiteralPath (Join-Path $appRoot 'tasks\.runtime\comments-restore-results.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    Copy-Item (Join-Path $appRoot 'tasks\.runtime\comments-restore-results.json') -Destination $artifacts
    if ($restoreExitCode -ne 0 -or $restored.status -ne 'PASS' -or $restored.platform -ne 'win32' -or
        $restored.restore -ne $true -or @($restored.results).Count -ne 1 -or
        $restored.results[0].name -ne 'restart-drafts-history' -or $restored.results[0].status -ne 'PASS') { throw 'Windows comments restart failed.' }
    Write-Output 'Comments restart: PASS, child exit 0'
  }
}
if ($Check -eq 'ui-smoke') {
  # Read only this unique run's report, never a previously copied local result.
  $reportPath = Join-Path $appRoot 'tasks\.runtime\ui-smoke-results.json'
  $report = Get-Content -LiteralPath $reportPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $expected = @('menu', 'category-scrollbar', 'category-wheel', 'list-layout', 'category-counters', 'quick-add', 'category-resize', 'task-menu', 'detail-layout', 'detail-tags', 'detail-time', 'detail-checkbox', 'detail-legacy', 'detail-editor', 'priority-none', 'priority-low', 'priority-medium', 'priority-high', 'list-remove-button', 'list-notes-icon', 'list-hover-stability', 'context-delete-undo', 'subtask-remove-preserved', 'inline-date', 'inline-time', 'inline-priority', 'clock-picker-24h', 'clock-created-24h', 'clock-completed-24h', 'row-priority-position', 'row-status-delegation', 'tag-picker-catalog-search', 'tag-picker-multi-persist', 'tag-picker-create-boundary', 'tag-picker-keyboard', 'tag-picker-session-removal', 'tag-picker-low-window', 'tag-unassigned-pills', 'tag-enter-create', 'tag-disclosure-add', 'tag-no-group-animation', 'tag-overflow-fade', 'tag-selected-backgrounds', 'tag-stable-colors', 'tag-enter-existing-upper', 'tag-enter-existing-lower', 'idle')
  if ($Cases) {
    $requestedCases = @($Cases.Split(',') | Select-Object -Unique)
    foreach ($case in $requestedCases) { if ($case -notin $expected) { throw ('Unknown UI case: ' + $case) } }
    $expected = $requestedCases
  }
  $observed = @($report.results | ForEach-Object { $_.name })
  if ($report.status -ne 'PASS' -or $report.platform -ne 'win32' -or
      $observed.Count -ne $expected.Count -or
      @(Compare-Object ($expected | Sort-Object) ($observed | Sort-Object)).Count -ne 0 -or
      @($report.results | Where-Object { $_.status -ne 'PASS' }).Count -ne 0) {
    throw 'Windows UI report is incomplete or failed.'
  }
}
