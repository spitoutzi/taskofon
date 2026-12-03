# Execute only the actual surface-report gate AST, never the GUI runner body.
$ErrorActionPreference = 'Stop'
$wrapper = Join-Path $PSScriptRoot 'windows-check.ps1'
$tokens = $null; $parseErrors = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($wrapper, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw 'Windows wrapper parse failure' }
$clauses = @($ast.FindAll({param($n) $n -is [Management.Automation.Language.IfStatementAst]}, $true) | Where-Object { $_.Clauses[0].Item1.Extent.Text -eq '$Check -eq ''surface-smoke''' })
if ($clauses.Count -gt 1) { throw 'Ambiguous surface gate' }
$gate = {}
if ($clauses.Count -eq 1) {
  $text = $clauses[0].Clauses[0].Item2.Extent.Text
  $gate = [scriptblock]::Create($text.Substring(1, $text.Length - 2))
}
$appRoot = Join-Path $PSScriptRoot ('.runtime/surface-report-' + [Guid]::NewGuid().ToString('N'))
$runtime = Join-Path $appRoot 'tasks/.runtime'
New-Item -ItemType Directory -Path $runtime -Force | Out-Null
$file = Join-Path $runtime 'surface-smoke-results.json'
$expected = @('fixture-ready','startup-width','closed-shape','open-0','close-0','open-1','close-1','overlay-union','compact-toast-undo','zoom-toast','motion-mask','reverse-mask','rapid-mask','mini-mask','idle-shape','invalid-mask','compact-anchor')
$valid = @{name='fixed-surface';status='PASS';platform='win32';reached=$expected;errors=@();nativeMutations=@()}
$results = [Collections.Generic.List[object]]::new()
function Check-Report([string]$Name, $Value, [bool]$Accept, [bool]$Missing=$false, [string]$Raw='') {
  if ($Missing) { if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file } }
  else {
    $text = if ($Raw) {$Raw} else {ConvertTo-Json -InputObject $Value -Depth 10 -Compress}
    [IO.File]::WriteAllText($file, $text, [Text.UTF8Encoding]::new($false))
  }
  $rejected=$false
  try { & $gate } catch { $rejected=$true }
  if ($rejected -eq $Accept) { throw ('Surface gate expectation failed: ' + $Name + '; accepted=' + (-not $rejected)) }
  $results.Add(@{name=$Name;status='PASS'})
}
# Missing fresh evidence must fail before a valid record is supplied.
Check-Report 'missing-fresh-file' $null $false $true
Check-Report 'valid' $valid $true
foreach ($case in @('empty-reached','duplicate-reached','extra-reached','wrong-platform','wrong-name','failed-status','renderer-error','missing-errors','scalar-errors','native-mutation','wrong-reached-type','missing-marker')) {
  $v = $valid | ConvertTo-Json -Depth 10 | ConvertFrom-Json
  switch ($case) {
    'empty-reached' {$v.reached=@()}
    'duplicate-reached' {$v.reached=@($expected[0]) + $expected[1..16];$v.reached[1]=$expected[0]}
    'extra-reached' {$v.reached=$expected+@('unexpected')}
    'wrong-platform' {$v.platform='linux'}
    'wrong-name' {$v.name='another-check'}
    'failed-status' {$v.status='FAIL'}
    'renderer-error' {$v.errors=@('Synthetic renderer error')}
    'missing-errors' {$v.PSObject.Properties.Remove('errors')}
    'scalar-errors' {$v.errors=''}
    'native-mutation' {$v.nativeMutations=@(@{name='setBounds'})}
    'wrong-reached-type' {$v.reached='fixture-ready'}
    'missing-marker' {$v.reached=$expected[0..15]}
  }
  Check-Report $case $v $false
}
Check-Report 'null-report' $null $false $false 'null'
Check-Report 'malformed-json' $null $false $false '{'
Check-Report 'empty-object' @{} $false
$report=@{status='PASS';results=@($results.ToArray());checks=$results.Count;guiExecuted=$false}
$report | ConvertTo-Json -Depth 10
