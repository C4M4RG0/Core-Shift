# CoreShift - listagem de servicos do Windows (SOMENTE LEITURA)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

$list = New-Object System.Collections.Generic.List[object]
$depMap = @{}
try {
  foreach ($s in @(Get-Service -ErrorAction SilentlyContinue)) {
    $deps = @()
    try { $deps = @($s.ServicesDependedOn | ForEach-Object { [string]$_.Name }) } catch {}
    $depMap[[string]$s.Name] = $deps
  }
} catch {}

try {
  $svcs = @(Get-CimInstance -ClassName Win32_Service -OperationTimeoutSec 15 -ErrorAction Stop | Sort-Object -Property DisplayName)
  foreach ($s in $svcs) {
    $name = [string]$s.Name
    $mode = switch ([string]$s.StartMode) {
      'Auto'     { 'Auto' }
      'Manual'   { 'Manual' }
      'Disabled' { 'Disabled' }
      default    { 'Unknown' }
    }
    $deps = if ($depMap.ContainsKey($name)) { $depMap[$name] } else { @() }
    $list.Add([PSCustomObject]@{
      name         = $name
      displayName  = if ($s.DisplayName) { [string]$s.DisplayName } else { $name }
      state        = if ($s.State) { [string]$s.State } else { 'Unknown' }
      startMode    = $mode
      pathName     = if ($s.PathName) { [string]$s.PathName } else { $null }
      description  = if ($s.Description) { ([string]$s.Description).Trim() } else { $null }
      dependencies = @($deps)
    })
  }
} catch {}

$out = [PSCustomObject]@{ services = @($list.ToArray()) }
[Console]::Out.Write(($out | ConvertTo-Json -Depth 5 -Compress))
