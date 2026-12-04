# Coleta somente leitura da presenca de AMD Software: Adrenalin Edition e NVIDIA App.
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

$amdInstalled = $false
$amdName = $null
$amdVersion = $null
$amdExe = $null

$nvidiaInstalled = $false
$nvidiaName = $null
$nvidiaVersion = $null
$nvidiaExe = $null

# 1. AMD Software: Adrenalin Edition (Registro + executavel oficial)
try {
  $cn = Get-ItemProperty -Path 'HKLM:\SOFTWARE\AMD\CN' -ErrorAction SilentlyContinue
  if ($cn) {
    if ($cn.RadeonSoftwareVersion) {
      $amdInstalled = $true
      $amdName = 'AMD Software: Adrenalin Edition'
      $amdVersion = [string]$cn.RadeonSoftwareVersion
    }
  }
} catch {}

$amdExeCandidates = @(
  'C:\Program Files\AMD\CNext\CNext\RadeonSoftware.exe',
  'C:\Program Files\AMD\CNext\CNext\AMDRSServ.exe'
)
foreach ($p in $amdExeCandidates) {
  if (Test-Path $p) {
    $amdInstalled = $true
    if (-not $amdName) { $amdName = 'AMD Software: Adrenalin Edition' }
    $amdExe = $p
    if (-not $amdVersion) {
      try {
        $pv = [string](Get-Item $p).VersionInfo.ProductVersion
        if ($pv) { $amdVersion = ($pv -split ';')[0].Trim() }
      } catch {}
    }
    break
  }
}

# 2. NVIDIA App (executavel oficial + chaves Uninstall)
$nvExeCandidates = @(
  'C:\Program Files\NVIDIA Corporation\NVIDIA App\CEF\NVIDIA App.exe',
  'C:\Program Files\NVIDIA Corporation\NVIDIA app\CEF\NVIDIA app.exe'
)
foreach ($p in $nvExeCandidates) {
  if (Test-Path $p) {
    $nvidiaInstalled = $true
    $nvidiaName = 'NVIDIA App'
    $nvidiaExe = $p
    try { $nvidiaVersion = (Get-Item $p).VersionInfo.ProductVersion } catch {}
    break
  }
}

# 3. Complementa via Uninstall (somente leitura)
$uninstallPaths = @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
foreach ($uPath in $uninstallPaths) {
  foreach ($entry in @(Get-ItemProperty -Path $uPath -ErrorAction SilentlyContinue)) {
    $dn = [string]$entry.DisplayName
    if (-not $dn) { continue }
    if (-not $amdInstalled -and $dn -match 'AMD Software|Adrenalin') {
      $amdInstalled = $true
      $amdName = $dn
      if ($entry.DisplayVersion) { $amdVersion = [string]$entry.DisplayVersion }
    }
    if (-not $nvidiaInstalled -and $dn -match '^NVIDIA App\b') {
      $nvidiaInstalled = $true
      $nvidiaName = $dn
      if ($entry.DisplayVersion) { $nvidiaVersion = [string]$entry.DisplayVersion }
    }
  }
}

$result = [PSCustomObject]@{
  amd = [PSCustomObject]@{
    installed      = $amdInstalled
    name           = $amdName
    version        = $amdVersion
    executablePath = $amdExe
  }
  nvidia = [PSCustomObject]@{
    installed      = $nvidiaInstalled
    name           = $nvidiaName
    version        = $nvidiaVersion
    executablePath = $nvidiaExe
  }
}

$result | ConvertTo-Json -Depth 4 -Compress
