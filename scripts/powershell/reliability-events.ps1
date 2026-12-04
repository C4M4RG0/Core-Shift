# CoreShift - coleta de eventos de confiabilidade do Windows (SOMENTE LEITURA)
# Fontes documentadas via Get-WinEvent (Windows Event Log):
#  1. Application: Application Error (1000), Application Hang (1002), Windows Error Reporting (1001)
#  2. System (desligamentos/BSOD): Kernel-Power (41), EventLog (6008), BugCheck/WER-SystemErrorReporting (1001)
#  3. System (hardware/armazenamento): disk/Ntfs/storahci/stornvme (7,11,51,55,153,157), WHEA-Logger (17,18,19,20)
param(
  [int]$Days = 14,
  [int]$MaxPerSource = 120
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

if ($Days -lt 1) { $Days = 1 }
if ($Days -gt 30) { $Days = 30 }
if ($MaxPerSource -lt 10) { $MaxPerSource = 10 }
if ($MaxPerSource -gt 250) { $MaxPerSource = 250 }

$startTime = (Get-Date).AddDays(-$Days)
$eventsOut = New-Object System.Collections.Generic.List[object]
$sourcesOut = New-Object System.Collections.Generic.List[object]

function Trunc([string]$s, [int]$max = 600) {
  if ([string]::IsNullOrWhiteSpace($s)) { return $null }
  $clean = ($s -replace '\r\n', "`n").Trim()
  if ($clean.Length -le $max) { return $clean }
  return $clean.Substring(0, $max) + '…'
}

function Query-Log(
  [string]$LogName,
  [string]$Description,
  [hashtable]$Filter,
  [string[]]$AllowedProviders = $null
) {
  $count = 0
  try {
    $raw = @(Get-WinEvent -FilterHashtable $Filter -MaxEvents $MaxPerSource -ErrorAction Stop)
    foreach ($ev in $raw) {
      $prov = [string]$ev.ProviderName
      if ($AllowedProviders -and $AllowedProviders.Count -gt 0) {
        $matched = $false
        foreach ($p in $AllowedProviders) {
          if ($prov -ieq $p) { $matched = $true; break }
        }
        if (-not $matched) { continue }
      }
      $count += 1
      $timeIso = if ($ev.TimeCreated) { ([datetime]$ev.TimeCreated).ToUniversalTime().ToString('o') } else { (Get-Date).ToUniversalTime().ToString('o') }
      $eventsOut.Add([PSCustomObject]@{
        recordId    = if ($null -ne $ev.RecordId) { [double]$ev.RecordId } else { $null }
        logName     = $LogName
        source      = $prov
        eventId     = [int]$ev.Id
        level       = if ($null -ne $ev.Level) { [int]$ev.Level } else { 4 }
        timeCreated = $timeIso
        message     = Trunc $ev.Message 600
      })
    }
    $sourcesOut.Add([PSCustomObject]@{
      logName     = $LogName
      description = $Description
      status      = 'ok'
      eventsRead  = $count
      detail      = $null
    })
  } catch {
    $msg = $_.Exception.Message
    # "No events were found" nao e erro de acesso: apenas zero eventos no periodo
    if ($msg -match 'No events were found|Nenhum evento foi encontrado|nenhum evento') {
      $sourcesOut.Add([PSCustomObject]@{
        logName     = $LogName
        description = $Description
        status      = 'ok'
        eventsRead  = 0
        detail      = $null
      })
    } elseif ($msg -match 'UnauthorizedAccess|Acesso negado|Access is denied|privilege|privil') {
      $sourcesOut.Add([PSCustomObject]@{
        logName     = $LogName
        description = $Description
        status      = 'access-denied'
        eventsRead  = 0
        detail      = 'Permissão insuficiente para ler esta fonte.'
      })
    } else {
      $sourcesOut.Add([PSCustomObject]@{
        logName     = $LogName
        description = $Description
        status      = 'unavailable'
        eventsRead  = 0
        detail      = Trunc $msg 200
      })
    }
  }
}

Query-Log `
  -LogName 'Application' `
  -Description 'Falhas e travamentos de aplicativos (Application Error / Hang / WER)' `
  -Filter @{ LogName = 'Application'; Id = @(1000, 1002); StartTime = $startTime } `
  -AllowedProviders @('Application Error', 'Application Hang')

Query-Log `
  -LogName 'System' `
  -Description 'Reinicializações inesperadas e paradas críticas (Kernel-Power / EventLog / BugCheck)' `
  -Filter @{ LogName = 'System'; Id = @(41, 6008, 1001); StartTime = $startTime } `
  -AllowedProviders @('Microsoft-Windows-Kernel-Power', 'EventLog', 'Microsoft-Windows-WER-SystemErrorReporting', 'BugCheck')

Query-Log `
  -LogName 'System' `
  -Description 'Eventos de hardware e armazenamento (Disk / NTFS / NVMe / AHCI / WHEA)' `
  -Filter @{ LogName = 'System'; Id = @(7, 11, 17, 18, 19, 20, 51, 55, 153, 157); StartTime = $startTime } `
  -AllowedProviders @('disk', 'Ntfs', 'Microsoft-Windows-Ntfs', 'storahci', 'stornvme', 'Microsoft-Windows-WHEA-Logger')

$out = [PSCustomObject]@{
  days        = $Days
  windowStart = $startTime.ToUniversalTime().ToString('o')
  windowEnd   = (Get-Date).ToUniversalTime().ToString('o')
  events      = @($eventsOut.ToArray())
  sources     = @($sourcesOut.ToArray())
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 5 -Compress))
