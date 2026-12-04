# CoreShift - itens de inicializacao do Windows (SOMENTE LEITURA)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

$list = New-Object System.Collections.Generic.List[object]

function Read-ApprovedMap([string]$Path) {
  $map = @{}
  try {
    if (Test-Path $Path) {
      $props = Get-ItemProperty -Path $Path -ErrorAction Stop
      foreach ($p in $props.PSObject.Properties) {
        if ($p.Name -match '^PS') { continue }
        $bytes = $p.Value
        if ($bytes -is [byte[]] -and $bytes.Length -ge 1) {
          # Primeiro byte par (0x02 / 0x06) = habilitado; impar (0x03) = desabilitado
          $map[$p.Name] = (($bytes[0] % 2) -eq 0)
        }
      }
    }
  } catch {}
  return $map
}

function Read-RunKey([string]$RegPath, [string]$ApprovedPath, [string]$Origin, [bool]$ReqAdmin) {
  $approved = Read-ApprovedMap $ApprovedPath
  try {
    if (Test-Path $RegPath) {
      $props = Get-ItemProperty -Path $RegPath -ErrorAction Stop
      foreach ($p in $props.PSObject.Properties) {
        if ($p.Name -match '^PS') { continue }
        $en = if ($approved.ContainsKey($p.Name)) { [bool]$approved[$p.Name] } else { $true }
        $list.Add([PSCustomObject]@{
          name          = [string]$p.Name
          command       = [string]$p.Value
          origin        = $Origin
          location      = $RegPath
          enabled       = $en
          requiresAdmin = $ReqAdmin
        })
      }
    }
  } catch {}
}

Read-RunKey 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run' 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run' 'hkcu-run' $false
Read-RunKey 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run' 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run' 'hklm-run' $true

# Pasta Startup do usuario
try {
  $stDir = [Environment]::GetFolderPath('Startup')
  if ($stDir -and (Test-Path $stDir)) {
    foreach ($f in @(Get-ChildItem -Path $stDir -File -ErrorAction SilentlyContinue)) {
      if ($f.Name -ieq 'desktop.ini') { continue }
      $list.Add([PSCustomObject]@{
        name          = [string]$f.BaseName
        command       = [string]$f.FullName
        origin        = 'startup-folder'
        location      = $stDir
        enabled       = $true
        requiresAdmin = $false
      })
    }
  }
} catch {}

$out = [PSCustomObject]@{ items = @($list.ToArray()) }
[Console]::Out.Write(($out | ConvertTo-Json -Depth 4 -Compress))
