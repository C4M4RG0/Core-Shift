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
          $map[$p.Name.ToLowerInvariant()] = (($bytes[0] % 2) -eq 0)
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
        $key = ([string]$p.Name).ToLowerInvariant()
        $en = if ($approved.ContainsKey($key)) { [bool]$approved[$key] } else { $true }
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

function Read-StartupFolder([string]$FolderPath, [string]$ApprovedPath, [bool]$ReqAdmin) {
  $approved = Read-ApprovedMap $ApprovedPath
  try {
    if ($FolderPath -and (Test-Path $FolderPath)) {
      foreach ($f in @(Get-ChildItem -Path $FolderPath -File -ErrorAction SilentlyContinue)) {
        if ($f.Name -ieq 'desktop.ini') { continue }
        $keyFull = $f.Name.ToLowerInvariant()
        $keyBase = $f.BaseName.ToLowerInvariant()
        $en = if ($approved.ContainsKey($keyFull)) {
          [bool]$approved[$keyFull]
        } elseif ($approved.ContainsKey($keyBase)) {
          [bool]$approved[$keyBase]
        } else {
          $true
        }
        $list.Add([PSCustomObject]@{
          name          = [string]$f.BaseName
          command       = [string]$f.FullName
          origin        = 'startup-folder'
          location      = $FolderPath
          enabled       = $en
          requiresAdmin = $ReqAdmin
        })
      }
    }
  } catch {}
}

# Chaves Run de usuario (64-bit), maquina (64-bit) e maquina (32-bit WOW6432Node)
Read-RunKey 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run' 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run' 'hkcu-run' $false
Read-RunKey 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run' 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run' 'hklm-run' $true
Read-RunKey 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run' 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32' 'hklm-run' $true

# Pasta Startup do usuario e Pasta Startup comum (todos os usuarios) com estado real de StartupApproved
Read-StartupFolder ([Environment]::GetFolderPath('Startup')) 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder' $false
Read-StartupFolder ([Environment]::GetFolderPath('CommonStartup')) 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder' $true

$out = [PSCustomObject]@{ items = @($list.ToArray()) }
[Console]::Out.Write(($out | ConvertTo-Json -Depth 4 -Compress))
