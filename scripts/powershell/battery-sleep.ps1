# CoreShift - saude da bateria e historico de suspensao/retomada (SOMENTE LEITURA)
# Fontes documentadas:
#  1. Win32_Battery (root/cimv2)
#  2. BatteryStaticData / BatteryFullChargedCapacity / BatteryCycleCount / BatteryStatus (root/wmi)
#  3. Windows Event Log System: Kernel-Power (42, 107, 506, 507) e Power-Troubleshooter (1)
param(
  [int]$Days = 14,
  [int]$MaxEvents = 120
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

if ($Days -lt 1) { $Days = 1 }
if ($Days -gt 30) { $Days = 30 }
if ($MaxEvents -lt 10) { $MaxEvents = 10 }
if ($MaxEvents -gt 250) { $MaxEvents = 250 }

$startTime = (Get-Date).AddDays(-$Days)
$sourcesOut = New-Object System.Collections.Generic.List[object]
$eventsOut = New-Object System.Collections.Generic.List[object]

function Clean([object]$v) {
  if ($null -eq $v) { return $null }
  $s = ([string]$v).Trim()
  if ($s -eq '') { return $null }
  return $s
}

function Trunc([string]$s, [int]$max = 500) {
  if ([string]::IsNullOrWhiteSpace($s)) { return $null }
  $clean = ($s -replace '\r\n', "`n").Trim()
  if ($clean.Length -le $max) { return $clean }
  return $clean.Substring(0, $max) + '…'
}

# 1. Win32_Battery (presenca e estado basico)
$hasBattery = $false
$batName = $null
$batChargePct = $null
$batDesignCim = $null
$batChem = $null
$chemMap = @{ 1 = 'Outra'; 2 = 'Desconhecida'; 3 = 'Chumbo-ácido'; 4 = 'NiCd'; 5 = 'NiMH'; 6 = 'Íons de Lítio'; 7 = 'Zinco-Ar'; 8 = 'Polímero de Lítio' }

try {
  $bats = @(Get-CimInstance -ClassName Win32_Battery -OperationTimeoutSec 8 -ErrorAction Stop)
  if ($bats.Count -gt 0) {
    $b = $bats[0]
    $hasBattery = $true
    $batName = Clean $b.Name
    if ($null -ne $b.EstimatedChargeRemaining) { $batChargePct = [int]$b.EstimatedChargeRemaining }
    if ($null -ne $b.DesignCapacity) { $batDesignCim = [double]$b.DesignCapacity }
    if ($null -ne $b.Chemistry -and $chemMap.ContainsKey([int]$b.Chemistry)) { $batChem = $chemMap[[int]$b.Chemistry] }
  }
  $sourcesOut.Add([PSCustomObject]@{ name = 'Win32_Battery (CIM)'; status = 'ok'; detail = if ($hasBattery) { 'Bateria detectada' } else { 'Nenhuma bateria reportada' } })
} catch {
  $sourcesOut.Add([PSCustomObject]@{ name = 'Win32_Battery (CIM)'; status = 'unavailable'; detail = Trunc $_.Exception.Message 160 })
}

# 2. root/wmi (capacidade de projeto, carga maxima atual, ciclos e serial)
$wmiStatus = 'unavailable'
$wmiDetail = $null
$wmiDesign = $null
$wmiFull = $null
$wmiCycles = $null
$wmiMfg = $null
$wmiSerial = $null
$wmiAcOnline = $null

if ($hasBattery) {
  $wmiOkCount = 0
  $wmiAccessDenied = $false
  $wmiMissing = New-Object System.Collections.Generic.List[string]
  $wmiLastErr = $null

  try {
    $static = Get-CimInstance -Namespace root/wmi -ClassName BatteryStaticData -OperationTimeoutSec 8 -ErrorAction Stop | Select-Object -First 1
    if ($static) {
      if ($null -ne $static.DesignedCapacity) { $wmiDesign = [double]$static.DesignedCapacity }
      $wmiMfg = Clean $static.ManufactureName
      $wmiSerial = Clean $static.SerialNumber
      $wmiOkCount++
    }
  } catch {
    $m = $_.Exception.Message
    if ($m -match 'Access is denied|Acesso negado|UnauthorizedAccess') { $wmiAccessDenied = $true }
    $wmiMissing.Add('BatteryStaticData')
    $wmiLastErr = $m
  }

  try {
    $full = Get-CimInstance -Namespace root/wmi -ClassName BatteryFullChargedCapacity -OperationTimeoutSec 8 -ErrorAction Stop | Select-Object -First 1
    if ($full -and $null -ne $full.FullChargedCapacity) {
      $wmiFull = [double]$full.FullChargedCapacity
      $wmiOkCount++
    }
  } catch {
    $m = $_.Exception.Message
    if ($m -match 'Access is denied|Acesso negado|UnauthorizedAccess') { $wmiAccessDenied = $true }
    $wmiMissing.Add('BatteryFullChargedCapacity')
    $wmiLastErr = $m
  }

  try {
    $cyc = Get-CimInstance -Namespace root/wmi -ClassName BatteryCycleCount -OperationTimeoutSec 8 -ErrorAction Stop | Select-Object -First 1
    if ($cyc -and $null -ne $cyc.CycleCount) {
      $wmiCycles = [int]$cyc.CycleCount
      $wmiOkCount++
    }
  } catch {
    $m = $_.Exception.Message
    if ($m -match 'Access is denied|Acesso negado|UnauthorizedAccess') { $wmiAccessDenied = $true }
    $wmiMissing.Add('BatteryCycleCount')
    $wmiLastErr = $m
  }

  try {
    $st = Get-CimInstance -Namespace root/wmi -ClassName BatteryStatus -OperationTimeoutSec 8 -ErrorAction Stop | Select-Object -First 1
    if ($st -and $null -ne $st.PowerOnline) {
      $wmiAcOnline = [bool]$st.PowerOnline
      $wmiOkCount++
    }
  } catch {
    $m = $_.Exception.Message
    if ($m -match 'Access is denied|Acesso negado|UnauthorizedAccess') { $wmiAccessDenied = $true }
    $wmiMissing.Add('BatteryStatus')
    $wmiLastErr = $m
  }

  if ($wmiOkCount -gt 0) {
    $wmiStatus = 'ok'
    if ($wmiMissing.Count -gt 0) {
      $wmiDetail = "Leitura parcial (não exposto pelo firmware/ACPI: $($wmiMissing -join ', '))"
    }
  } elseif ($wmiAccessDenied) {
    $wmiStatus = 'access-denied'
    $wmiDetail = 'Permissão insuficiente para ler root/wmi. Tente executar como Administrador.'
  } else {
    $wmiStatus = 'unavailable'
    $wmiDetail = if ($wmiLastErr) {
      "$(Trunc $wmiLastErr 120) (firmware/driver ACPI não expôs os sensores ou requer execução como Administrador)"
    } else {
      'Classes root/wmi de bateria indisponíveis neste equipamento.'
    }
  }

  $sourcesOut.Add([PSCustomObject]@{ name = 'WMI Battery (root/wmi)'; status = $wmiStatus; detail = $wmiDetail })
}

# 3. Eventos de suspensao e retomada no Event Log System
try {
  $rawEv = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = @(1, 42, 107, 506, 507); StartTime = $startTime } -MaxEvents $MaxEvents -ErrorAction Stop)
  $allowed = @('Microsoft-Windows-Kernel-Power', 'Microsoft-Windows-Power-Troubleshooter')
  $evCount = 0
  foreach ($ev in $rawEv) {
    $prov = [string]$ev.ProviderName
    if ($allowed -notcontains $prov) { continue }
    $evCount += 1
    $timeIso = if ($ev.TimeCreated) { ([datetime]$ev.TimeCreated).ToUniversalTime().ToString('o') } else { (Get-Date).ToUniversalTime().ToString('o') }
    $eventsOut.Add([PSCustomObject]@{
      recordId    = if ($null -ne $ev.RecordId) { [double]$ev.RecordId } else { $null }
      source      = $prov
      eventId     = [int]$ev.Id
      timeCreated = $timeIso
      message     = Trunc $ev.Message 500
    })
  }
  $sourcesOut.Add([PSCustomObject]@{ name = 'System Event Log (Suspensão/Retomada)'; status = 'ok'; detail = "$evCount evento(s) no período" })
} catch {
  $msg = $_.Exception.Message
  if ($msg -match 'No events were found|Nenhum evento foi encontrado|nenhum evento') {
    $sourcesOut.Add([PSCustomObject]@{ name = 'System Event Log (Suspensão/Retomada)'; status = 'ok'; detail = '0 eventos no período' })
  } elseif ($msg -match 'UnauthorizedAccess|Acesso negado|Access is denied') {
    $sourcesOut.Add([PSCustomObject]@{ name = 'System Event Log (Suspensão/Retomada)'; status = 'access-denied'; detail = 'Permissão insuficiente para ler eventos de energia.' })
  } else {
    $sourcesOut.Add([PSCustomObject]@{ name = 'System Event Log (Suspensão/Retomada)'; status = 'unavailable'; detail = Trunc $msg 160 })
  }
}

$out = [PSCustomObject]@{
  days        = $Days
  windowStart = $startTime.ToUniversalTime().ToString('o')
  windowEnd   = (Get-Date).ToUniversalTime().ToString('o')
  battery     = [PSCustomObject]@{
    hasBattery            = $hasBattery
    name                  = $batName
    manufacturer          = $wmiMfg
    serialNumber          = $wmiSerial
    chemistry             = $batChem
    designCapacityMWh     = if ($null -ne $wmiDesign) { $wmiDesign } else { $batDesignCim }
    fullChargeCapacityMWh = $wmiFull
    cycleCount            = $wmiCycles
    chargePct             = $batChargePct
    acOnline              = $wmiAcOnline
    wmiStatus             = $wmiStatus
    wmiDetail             = $wmiDetail
  }
  events      = @($eventsOut.ToArray())
  sources     = @($sourcesOut.ToArray())
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 5 -Compress))
