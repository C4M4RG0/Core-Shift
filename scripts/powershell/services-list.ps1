# CoreShift - listagem de servicos do Windows (SOMENTE LEITURA)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

$list = New-Object System.Collections.Generic.List[object]
$avList = New-Object System.Collections.Generic.List[object]
$depMap = @{}
try {
  foreach ($s in @(Get-Service -ErrorAction SilentlyContinue)) {
    $deps = @()
    try { $deps = @($s.ServicesDependedOn | ForEach-Object { [string]$_.Name }) } catch {}
    $depMap[[string]$s.Name] = $deps
  }
} catch {}

# Antivirus registrados no SecurityCenter2 (somente leitura).
# O estado separa 'nenhum antivirus' (ok) de falha na leitura e de Windows sem SecurityCenter2.
$avStatus = 'failed'
$svcStatus = 'failed'
try {
  $avs = @(Get-CimInstance -Namespace 'root/SecurityCenter2' -ClassName 'AntiVirusProduct' -OperationTimeoutSec 5 -ErrorAction Stop)
  foreach ($av in $avs) {
    if ($av.displayName) {
      $avList.Add([PSCustomObject]@{
        displayName            = [string]$av.displayName
        pathToSignedProductExe = if ($av.pathToSignedProductExe) { [string]$av.pathToSignedProductExe } else { $null }
      })
    }
  }
  $avStatus = 'ok'
} catch {
  if ([string]$_.Exception.NativeErrorCode -in @('InvalidNamespace', 'InvalidClass')) { $avStatus = 'unavailable' }
}

try {
  $svcs = @(Get-CimInstance -ClassName Win32_Service -OperationTimeoutSec 15 -ErrorAction Stop | Sort-Object -Property DisplayName)
  foreach ($s in $svcs) {
    $name = [string]$s.Name
    $mode = switch ([string]$s.StartMode) {
      'Auto'     { if ($s.DelayedAutoStart -eq $true) { 'AutoDelayed' } else { 'Auto' } }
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
  $svcStatus = 'ok'
} catch {}

$out = [PSCustomObject]@{
  services          = @($list.ToArray())
  servicesStatus    = $svcStatus
  antivirusProducts = @($avList.ToArray())
  antivirusStatus   = $avStatus
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 5 -Compress))
