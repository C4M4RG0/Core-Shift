# CoreShift - inventario de aplicativos instalados e pacotes Appx (SOMENTE LEITURA)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

$apps = New-Object System.Collections.Generic.List[object]

function Clean([object]$v) {
  if ($null -eq $v) { return $null }
  $s = ([string]$v).Trim()
  if ($s -eq '') { return $null }
  return $s
}

# 1. Aplicativos tradicionais (Win32)
$uninstallKeys = @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$seenWin32 = @{}
foreach ($k in $uninstallKeys) {
  foreach ($item in @(Get-ItemProperty -Path $k -ErrorAction SilentlyContinue)) {
    $dn = Clean $item.DisplayName
    if (-not $dn) { continue }
    if ($item.SystemComponent -eq 1) { continue }
    $key = $dn.ToLower()
    if ($seenWin32.ContainsKey($key)) { continue }
    $seenWin32[$key] = $true
    $apps.Add([PSCustomObject]@{
      name            = $dn
      displayName     = $dn
      publisher       = Clean $item.Publisher
      version         = Clean $item.DisplayVersion
      category        = 'win32'
      packageFullName = $null
    })
  }
}

# 2. Aplicativos Microsoft Store (Appx do usuario atual)
try {
  foreach ($pkg in @(Get-AppxPackage -ErrorAction Stop)) {
    if ($pkg.IsFramework -or $pkg.IsResourcePackage) { continue }
    $n = Clean $pkg.Name
    if (-not $n) { continue }
    $apps.Add([PSCustomObject]@{
      name            = $n
      displayName     = $n
      publisher       = Clean $pkg.Publisher
      version         = Clean $pkg.Version
      category        = if ($pkg.NonRemovable) { 'system-essential' } else { 'store-appx' }
      packageFullName = Clean $pkg.PackageFullName
    })
  }
} catch {}

$out = [PSCustomObject]@{ apps = @($apps.ToArray()) }
[Console]::Out.Write(($out | ConvertTo-Json -Depth 4 -Compress))
