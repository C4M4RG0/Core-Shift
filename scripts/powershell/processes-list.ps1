# CoreShift - listagem de processos ativos (SOMENTE LEITURA)
param([int]$Limit = 250)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
if ($Limit -lt 20) { $Limit = 20 }
if ($Limit -gt 500) { $Limit = 500 }

$list = New-Object System.Collections.Generic.List[object]
$procs = @(Get-Process | Sort-Object -Property WorkingSet64 -Descending | Select-Object -First $Limit)
foreach ($p in $procs) {
  $path = $null; $company = $null; $desc = $null; $startIso = $null
  try { $path = $p.Path } catch {}
  try { $company = $p.Company } catch {}
  try { $desc = $p.Description } catch {}
  try { $startIso = $p.StartTime.ToUniversalTime().ToString('o') } catch {}
  $cpu = $null
  try { if ($null -ne $p.CPU) { $cpu = [math]::Round([double]$p.CPU, 1) } } catch {}
  $status = if ($p.Responding) { 'Em execução' } else { 'Não respondendo' }

  $list.Add([PSCustomObject]@{
    pid             = [int]$p.Id
    name            = [string]$p.ProcessName
    executablePath  = if ($path) { [string]$path } else { $null }
    company         = if ($company) { ([string]$company).Trim() } else { $null }
    description     = if ($desc) { ([string]$desc).Trim() } else { $null }
    cpuSeconds      = $cpu
    workingSetBytes = [double]$p.WorkingSet64
    status          = $status
    startTimeIso    = $startIso
  })
}
$out = [PSCustomObject]@{ processes = @($list.ToArray()) }
[Console]::Out.Write(($out | ConvertTo-Json -Depth 4 -Compress))
