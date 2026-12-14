# CoreShift - deteccao de jogos instalados e planos de energia (SOMENTE LEITURA)
# Plataformas: Steam, Epic Games, Xbox, GOG, EA App, Ubisoft Connect, Battle.net
# Nao modifica arquivos de jogos ou sistemas anticheat.
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

$games = New-Object System.Collections.Generic.List[object]
$seen = @{}

function Add-Game([string]$Platform, [string]$Id, [string]$Name, [string]$InstallDir, [string]$ExePath = $null) {
  if ([string]::IsNullOrWhiteSpace($Name)) { return }
  $cleanName = $Name.Trim()
  $key = "$Platform|$($cleanName.ToLower())"
  if ($seen.ContainsKey($key)) { return }
  $seen[$key] = $true
  $games.Add([PSCustomObject]@{
    id             = "$Platform-$Id"
    name           = $cleanName
    platform       = $Platform
    installDir     = if ($InstallDir) { $InstallDir.Trim() } else { $null }
    executablePath = if ($ExePath -and (Test-Path $ExePath)) { $ExePath.Trim() } else { $null }
  })
}

# 1. Steam (leitura de SteamPath + libraryfolders.vdf + appmanifest_*.acf)
try {
  $steamPath = (Get-ItemProperty -Path 'HKCU:\Software\Valve\Steam' -Name 'SteamPath' -ErrorAction Stop).SteamPath
  if ($steamPath) {
    $steamPath = $steamPath -replace '/', '\'
    $libs = New-Object System.Collections.Generic.List[string]
    $libs.Add((Join-Path $steamPath 'steamapps'))
    $vdf = Join-Path $steamPath 'steamapps\libraryfolders.vdf'
    if (Test-Path $vdf) {
      $content = Get-Content -Path $vdf -Raw -ErrorAction SilentlyContinue
      foreach ($m in [regex]::Matches($content, '"path"\s+"([^"]+)"')) {
        $p = ($m.Groups[1].Value -replace '\\\\', '\')
        $sa = Join-Path $p 'steamapps'
        if (-not $libs.Contains($sa)) { $libs.Add($sa) }
      }
    }
    foreach ($lib in $libs) {
      if (-not (Test-Path $lib)) { continue }
      foreach ($acf in @(Get-ChildItem -Path $lib -Filter 'appmanifest_*.acf' -File -ErrorAction SilentlyContinue)) {
        $txt = Get-Content -Path $acf.FullName -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
        $appId = [regex]::Match($txt, '"appid"\s+"(\d+)"').Groups[1].Value
        $name = [regex]::Match($txt, '"name"\s+"([^"]+)"').Groups[1].Value
        $dir = [regex]::Match($txt, '"installdir"\s+"([^"]+)"').Groups[1].Value
        if ($name -and $name -notmatch 'Steamworks Common Redistributables|Proton') {
          $fullDir = if ($dir) { Join-Path (Join-Path $lib 'common') $dir } else { $null }
          Add-Game 'steam' $appId $name $fullDir $null
        }
      }
    }
  }
} catch {}

# 2. Epic Games (Manifests/*.item)
try {
  $epicDir = Join-Path $env:ProgramData 'Epic\EpicGamesLauncher\Data\Manifests'
  if (Test-Path $epicDir) {
    foreach ($f in @(Get-ChildItem -Path $epicDir -Filter '*.item' -File -ErrorAction SilentlyContinue)) {
      $j = Get-Content -Path $f.FullName -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
      if ($j -and $j.DisplayName) {
        $exe = if ($j.InstallLocation -and $j.LaunchExecutable) { Join-Path $j.InstallLocation $j.LaunchExecutable } else { $null }
        Add-Game 'epic' ([string]$j.AppName) ([string]$j.DisplayName) ([string]$j.InstallLocation) $exe
      }
    }
  }
} catch {}

# 3. GOG (Registro)
try {
  $gogKey = 'HKLM:\SOFTWARE\WOW6432Node\GOG.com\Games\*'
  foreach ($g in @(Get-ItemProperty -Path $gogKey -ErrorAction SilentlyContinue)) {
    if ($g.gameName) {
      Add-Game 'gog' ([string]$g.gameID) ([string]$g.gameName) ([string]$g.path) ([string]$g.exe)
    }
  }
} catch {}

# 4. Ubisoft Connect (Registro)
try {
  $ubiKey = 'HKLM:\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\*'
  foreach ($u in @(Get-ItemProperty -Path $ubiKey -ErrorAction SilentlyContinue)) {
    if ($u.InstallDir) {
      $folderName = Split-Path ($u.InstallDir.TrimEnd('\')) -Leaf
      Add-Game 'ubisoft' ([string]$u.PSChildName) $folderName ([string]$u.InstallDir) $null
    }
  }
} catch {}

# 5. EA App / Origin (Registro)
try {
  foreach ($eaPath in @('HKLM:\SOFTWARE\WOW6432Node\EA Games\*', 'HKLM:\SOFTWARE\EA Games\*')) {
    foreach ($e in @(Get-ItemProperty -Path $eaPath -ErrorAction SilentlyContinue)) {
      if ($e.DisplayName) {
        Add-Game 'ea' ([string]$e.PSChildName) ([string]$e.DisplayName) ([string]$e.'Install Dir') $null
      }
    }
  }
} catch {}

# 6. Battle.net (Uninstall filtrado por Blizzard)
try {
  $uninst = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
  foreach ($b in @(Get-ItemProperty -Path $uninst -ErrorAction SilentlyContinue)) {
    if ($b.Publisher -match 'Blizzard Entertainment' -and $b.DisplayName -and $b.DisplayName -notmatch '^Battle\.net$') {
      Add-Game 'battlenet' ([string]$b.PSChildName) ([string]$b.DisplayName) ([string]$b.InstallLocation) $null
    }
  }
} catch {}

# 7. Xbox / Microsoft Store (pastas XboxGames nos volumes fixos)
try {
  foreach ($drv in @(Get-CimInstance -ClassName Win32_LogicalDisk -Filter 'DriveType=3' -ErrorAction SilentlyContinue)) {
    $xg = Join-Path ($drv.DeviceID + '\') 'XboxGames'
    if (Test-Path $xg) {
      foreach ($dir in @(Get-ChildItem -Path $xg -Directory -ErrorAction SilentlyContinue)) {
        Add-Game 'xbox' ($dir.Name -replace '\s+', '_') $dir.Name $dir.FullName $null
      }
    }
  }
} catch {}

# Preferencias atuais de GPU por aplicativo (HKCU\Software\Microsoft\DirectX\UserGpuPreferences)
$gpuPrefs = @{}
try {
  $gpKey = 'HKCU:\Software\Microsoft\DirectX\UserGpuPreferences'
  if (Test-Path $gpKey) {
    $props = Get-ItemProperty -Path $gpKey -ErrorAction Stop
    foreach ($p in $props.PSObject.Properties) {
      if ($p.Name -match '^PS') { continue }
      $gpuPrefs[$p.Name.ToLower()] = [string]$p.Value
    }
  }
} catch {}

# Planos de energia disponiveis (Unicode via Win32_PowerPlan, fallback powercfg /list)
$plans = New-Object System.Collections.Generic.List[object]
try {
  $cimPlans = @(Get-CimInstance -Namespace 'root\cimv2\power' -ClassName 'Win32_PowerPlan' -OperationTimeoutSec 5 -ErrorAction Stop)
  foreach ($p in $cimPlans) {
    $idStr = [string]$p.InstanceID
    if ($idStr -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') {
      $plans.Add([PSCustomObject]@{
        guid   = $Matches[1].ToLower()
        name   = ([string]$p.ElementName).Trim()
        active = [bool]$p.IsActive
      })
    }
  }
} catch {}
if ($plans.Count -eq 0) {
  try {
    $lines = @(powercfg.exe /list 2>$null)
    foreach ($line in $lines) {
      if ($line -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\s+\(([^)]+)\)\s*(\*)?') {
        $plans.Add([PSCustomObject]@{
          guid   = $Matches[1].ToLower()
          name   = $Matches[2].Trim()
          active = ($Matches[3] -eq '*')
        })
      }
    }
  } catch {}
}

$out = [PSCustomObject]@{
  games      = @($games.ToArray())
  gpuPrefs   = $gpuPrefs
  powerPlans = @($plans.ToArray())
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 5 -Compress))
