# CoreShift - amostrador continuo de desempenho (SOMENTE LEITURA)
# Emite uma linha JSON por intervalo em stdout com metricas reais do Windows.
# Valores nao acessiveis sao retornados como null (nunca inventados).
param(
  [int]$IntervalMs = 1000,
  [int]$OwnPid = 0
)

$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
if ($IntervalMs -lt 500) { $IntervalMs = 500 }
if ($IntervalMs -gt 10000) { $IntervalMs = 10000 }

# Descobre frequencia base da CPU para calcular clock real a partir de % Processor Performance
$baseMHz = $null
try {
  $m = (Get-ItemProperty -Path 'HKLM:\HARDWARE\DESCRIPTION\System\CentralProcessor\0' -Name '~MHz' -ErrorAction Stop).'~MHz'
  if ($m) { $baseMHz = [double]$m }
} catch {}

# Contadores de desempenho independentes de idioma via CIM (Win32_PerfFormattedData)
function Sample-Once {
  $freqMHz = $null
  $committed = $null
  $commitLimit = $null
  $cached = $null
  $diskRead = $null
  $diskWrite = $null
  $diskActive = $null
  $netDown = $null
  $netUp = $null
  $gpuPct = $null
  $gpuVram = $null
  $procCount = $null
  $threadCount = $null
  $tempC = $null

  try {
    $pi = Get-CimInstance -ClassName Win32_PerfFormattedData_Counters_ProcessorInformation -Filter "Name='_Total'" -OperationTimeoutSec 3
    if ($pi) {
      if ($pi.PercentProcessorPerformance -and $baseMHz) {
        $freqMHz = [math]::Round($baseMHz * ([double]$pi.PercentProcessorPerformance / 100.0))
      } elseif ($pi.ProcessorFrequency) {
        $freqMHz = [double]$pi.ProcessorFrequency
      }
    }
  } catch {}

  try {
    $mem = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Memory -OperationTimeoutSec 3
    if ($mem) {
      if ($null -ne $mem.CommittedBytes) { $committed = [double]$mem.CommittedBytes }
      if ($null -ne $mem.CommitLimit) { $commitLimit = [double]$mem.CommitLimit }
      if ($null -ne $mem.CacheBytes) { $cached = [double]$mem.CacheBytes }
    }
  } catch {}

  try {
    $sys = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_System -OperationTimeoutSec 3
    if ($sys) {
      if ($null -ne $sys.Processes) { $procCount = [int]$sys.Processes }
      if ($null -ne $sys.Threads) { $threadCount = [int]$sys.Threads }
    }
  } catch {}

  try {
    $disk = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'" -OperationTimeoutSec 3
    if ($disk) {
      if ($null -ne $disk.DiskReadBytesPersec) { $diskRead = [double]$disk.DiskReadBytesPersec }
      if ($null -ne $disk.DiskWriteBytesPersec) { $diskWrite = [double]$disk.DiskWriteBytesPersec }
      if ($null -ne $disk.PercentDiskTime) {
        $pct = [double]$disk.PercentDiskTime
        if ($pct -gt 100) { $pct = 100 }
        $diskActive = [math]::Round($pct, 1)
      }
    }
  } catch {}

  try {
    $nics = @(Get-CimInstance -ClassName Win32_PerfFormattedData_Tcpip_NetworkInterface -OperationTimeoutSec 3)
    if ($nics.Count -gt 0) {
      $r = 0.0; $s = 0.0
      foreach ($n in $nics) {
        if ($n.BytesReceivedPersec) { $r += [double]$n.BytesReceivedPersec }
        if ($n.BytesSentPersec) { $s += [double]$n.BytesSentPersec }
      }
      $netDown = [math]::Round($r)
      $netUp = [math]::Round($s)
    }
  } catch {}

  try {
    $gpuEng = @(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -OperationTimeoutSec 3)
    if ($gpuEng.Count -gt 0) {
      $sum = 0.0
      foreach ($e in $gpuEng) {
        if ($e.UtilizationPercentage) { $sum += [double]$e.UtilizationPercentage }
      }
      if ($sum -gt 100) { $sum = 100 }
      $gpuPct = [math]::Round($sum, 1)
    }
  } catch {}

  try {
    $gpuMem = @(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -OperationTimeoutSec 3)
    if ($gpuMem.Count -gt 0) {
      $used = 0.0
      foreach ($m in $gpuMem) {
        if ($m.DedicatedUsage) { $used += [double]$m.DedicatedUsage }
      }
      $gpuVram = $used
    }
  } catch {}

  try {
    $tz = @(Get-CimInstance -ClassName Win32_PerfFormattedData_Counters_ThermalZoneInformation -OperationTimeoutSec 2)
    if ($tz.Count -gt 0) {
      $valid = @()
      foreach ($z in $tz) {
        if ($z.Temperature) {
          $c = [double]$z.Temperature - 273.15
          if ($c -ge 20 -and $c -le 110) {
            $valid += $c
          }
        }
      }
      if ($valid.Count -gt 0) {
        $tempC = [math]::Round(($valid | Measure-Object -Maximum).Maximum, 1)
      }
    }
  } catch {}

  return [ordered]@{
    freqMHz            = $freqMHz
    committedBytes     = $committed
    commitLimitBytes   = $commitLimit
    cachedBytes        = $cached
    diskReadBps        = $diskRead
    diskWriteBps       = $diskWrite
    diskActivePct      = $diskActive
    netDownBps         = $netDown
    netUpBps           = $netUp
    gpuUsagePct        = $gpuPct
    gpuDedicatedBytes  = $gpuVram
    processes          = $procCount
    threads            = $threadCount
    thermalZoneC       = $tempC
  }
}

while ($true) {
  if ($OwnPid -gt 0) {
    $parent = Get-Process -Id $OwnPid -ErrorAction SilentlyContinue
    if (-not $parent) { break }
  }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $sample = Sample-Once
  [Console]::Out.WriteLine(($sample | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
  $sw.Stop()
  $wait = $IntervalMs - [int]$sw.ElapsedMilliseconds
  if ($wait -lt 250) { $wait = 250 }
  Start-Sleep -Milliseconds $wait
}
