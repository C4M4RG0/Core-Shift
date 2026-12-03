# CoreShift - detalhes de memoria RAM e arquivo de paginacao (SOMENTE LEITURA)
$ErrorActionPreference = 'Continue'

$autoPage = $null
try {
  $cs = Get-CimInstance -ClassName Win32_ComputerSystem -OperationTimeoutSec 5 | Select-Object -First 1
  if ($cs -and $null -ne $cs.AutomaticManagedPagefile) { $autoPage = [bool]$cs.AutomaticManagedPagefile }
} catch {}

$pageFiles = @()
try {
  foreach ($pf in @(Get-CimInstance -ClassName Win32_PageFileUsage -OperationTimeoutSec 5)) {
    $pageFiles += [ordered]@{
      name           = [string]$pf.Name
      allocatedMB    = if ($null -ne $pf.AllocatedBaseSize) { [int]$pf.AllocatedBaseSize } else { $null }
      currentUsageMB = if ($null -ne $pf.CurrentUsage) { [int]$pf.CurrentUsage } else { $null }
      peakUsageMB    = if ($null -ne $pf.PeakUsage) { [int]$pf.PeakUsage } else { $null }
    }
  }
} catch {}

$topProcesses = @()
try {
  $procs = Get-Process -ErrorAction SilentlyContinue | Sort-Object -Property WorkingSet64 -Descending | Select-Object -First 15
  foreach ($p in $procs) {
    $topProcesses += [ordered]@{
      pid             = [int]$p.Id
      name            = [string]$p.ProcessName
      workingSetBytes = [double]$p.WorkingSet64
      privateBytes    = if ($null -ne $p.PrivateMemorySize64) { [double]$p.PrivateMemorySize64 } else { $null }
    }
  }
} catch {}

$out = [ordered]@{
  automaticPageFile = $autoPage
  pageFiles         = @($pageFiles)
  topProcesses      = @($topProcesses)
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 4 -Compress))
