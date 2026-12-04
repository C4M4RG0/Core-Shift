# CoreShift - historico de atualizacoes do Windows e inventario de drivers (SOMENTE LEITURA)
# Fontes documentadas:
#  1. Windows Update Agent COM (Microsoft.Update.Session -> QueryHistory)
#  2. Win32_QuickFixEngineering (CIM/WMI)
#  3. Win32_PnPSignedDriver (CIM/WMI)
# Nao realiza download, instalacao ou rollback de atualizacoes ou drivers.
param(
  [int]$MaxUpdates = 80,
  [int]$MaxDrivers = 250
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

if ($MaxUpdates -lt 10) { $MaxUpdates = 10 }
if ($MaxUpdates -gt 200) { $MaxUpdates = 200 }
if ($MaxDrivers -lt 20) { $MaxDrivers = 20 }
if ($MaxDrivers -gt 500) { $MaxDrivers = 500 }

$updatesOut = New-Object System.Collections.Generic.List[object]
$driversOut = New-Object System.Collections.Generic.List[object]
$sourcesOut = New-Object System.Collections.Generic.List[object]

function Clean([object]$v) {
  if ($null -eq $v) { return $null }
  $s = ([string]$v).Trim()
  if ($s -eq '') { return $null }
  return $s
}

function IsoDate([object]$d) {
  if ($null -eq $d) { return $null }
  try { return ([datetime]$d).ToUniversalTime().ToString('o') } catch { return $null }
}

# 1. Windows Update Agent (historico com resultado de instalacao e horario exato)
$wuaCount = 0
try {
  $session = New-Object -ComObject Microsoft.Update.Session
  $searcher = $session.CreateUpdateSearcher()
  $totalHist = [int]$searcher.GetTotalHistoryCount()
  if ($totalHist -gt 0) {
    $take = [math]::Min($totalHist, $MaxUpdates)
    $hist = $searcher.QueryHistory(0, $take)
    foreach ($item in $hist) {
      $title = Clean $item.Title
      if (-not $title) { continue }
      $wuaCount += 1
      $updatesOut.Add([PSCustomObject]@{
        title       = $title
        description = if ($item.Description) { (Clean $item.Description) } else { $null }
        kb          = $null
        resultCode  = if ($null -ne $item.ResultCode) { [int]$item.ResultCode } else { 0 }
        installedAt = IsoDate $item.Date
        supportUrl  = Clean $item.SupportUrl
        source      = 'Windows Update Agent'
      })
    }
  }
  $sourcesOut.Add([PSCustomObject]@{
    name      = 'Windows Update Agent (COM)'
    status    = 'ok'
    itemsRead = $wuaCount
    detail    = $null
  })
} catch {
  $sourcesOut.Add([PSCustomObject]@{
    name      = 'Windows Update Agent (COM)'
    status    = 'unavailable'
    itemsRead = 0
    detail    = Clean $_.Exception.Message
  })
}

# 2. Win32_QuickFixEngineering (HotFixes / KBs instalados)
$qfeCount = 0
try {
  $qfes = @(Get-CimInstance -ClassName Win32_QuickFixEngineering -OperationTimeoutSec 10 -ErrorAction Stop)
  foreach ($q in $qfes) {
    $kb = Clean $q.HotFixID
    if (-not $kb) { continue }
    $qfeCount += 1
    $desc = Clean $q.Description
    $updatesOut.Add([PSCustomObject]@{
      title       = if ($desc) { "$kb — $desc" } else { $kb }
      description = $desc
      kb          = $kb
      resultCode  = 2
      installedAt = IsoDate $q.InstalledOn
      supportUrl  = Clean $q.Caption
      source      = 'Win32_QuickFixEngineering'
    })
  }
  $sourcesOut.Add([PSCustomObject]@{
    name      = 'Win32_QuickFixEngineering (CIM)'
    status    = 'ok'
    itemsRead = $qfeCount
    detail    = $null
  })
} catch {
  $sourcesOut.Add([PSCustomObject]@{
    name      = 'Win32_QuickFixEngineering (CIM)'
    status    = 'unavailable'
    itemsRead = 0
    detail    = Clean $_.Exception.Message
  })
}

# 3. Win32_PnPSignedDriver (drivers instalados)
$drvCount = 0
try {
  $allDrv = @(Get-CimInstance -ClassName Win32_PnPSignedDriver -OperationTimeoutSec 15 -ErrorAction Stop |
    Where-Object { $_.DeviceName -and $_.DriverVersion } |
    Sort-Object -Property DriverDate -Descending |
    Select-Object -First $MaxDrivers)

  foreach ($d in $allDrv) {
    $name = Clean $d.DeviceName
    if (-not $name) { continue }
    $drvCount += 1
    $driversOut.Add([PSCustomObject]@{
      deviceName     = $name
      deviceClass    = Clean $d.DeviceClass
      manufacturer   = Clean $d.Manufacturer
      driverProvider = Clean $d.DriverProviderName
      driverVersion  = Clean $d.DriverVersion
      driverDate     = IsoDate $d.DriverDate
      infName        = Clean $d.InfName
      isSigned       = if ($null -ne $d.IsSigned) { [bool]$d.IsSigned } else { $null }
      pnpDeviceId    = Clean $d.DeviceID
    })
  }
  $sourcesOut.Add([PSCustomObject]@{
    name      = 'Win32_PnPSignedDriver (CIM)'
    status    = 'ok'
    itemsRead = $drvCount
    detail    = $null
  })
} catch {
  $sourcesOut.Add([PSCustomObject]@{
    name      = 'Win32_PnPSignedDriver (CIM)'
    status    = 'unavailable'
    itemsRead = 0
    detail    = Clean $_.Exception.Message
  })
}

$out = [PSCustomObject]@{
  updates = @($updatesOut.ToArray())
  drivers = @($driversOut.ToArray())
  sources = @($sourcesOut.ToArray())
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 5 -Compress))
