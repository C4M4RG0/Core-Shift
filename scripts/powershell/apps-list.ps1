# CoreShift - inventario de aplicativos instalados e pacotes Appx com metadados e icones (SOMENTE LEITURA)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

$apps = New-Object System.Collections.Generic.List[object]

function Clean([object]$v) {
  if ($null -eq $v) { return $null }
  $s = ([string]$v).Trim()
  if ($s -eq '') { return $null }
  return $s
}

# 1. Aplicativos tradicionais (Win32) preservando chaves distintas mesmo com o mesmo DisplayName
$uninstallSources = @(
  @{ path = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'; scope = 'Sistema'; arch = 'x64' },
  @{ path = 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'; scope = 'Sistema'; arch = 'x86' },
  @{ path = 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'; scope = 'Usuário'; arch = 'x64' }
)
$seenWin32 = @{}
foreach ($src in $uninstallSources) {
  foreach ($item in @(Get-ItemProperty -Path $src.path -ErrorAction SilentlyContinue)) {
    $dn = Clean $item.DisplayName
    if (-not $dn) { continue }
    if ($item.SystemComponent -eq 1) { continue }
    $regKey = Clean $item.PSChildName
    $ver = Clean $item.DisplayVersion
    $dedupKey = "$($dn.ToLowerInvariant())|$($ver)|$($src.scope)|$($regKey)"
    if ($seenWin32.ContainsKey($dedupKey)) { continue }
    $seenWin32[$dedupKey] = $true

    $apps.Add([PSCustomObject]@{
      name                 = if ($regKey) { $regKey } else { $dn }
      displayName          = $dn
      publisher            = Clean $item.Publisher
      publisherDisplayName = Clean $item.Publisher
      version              = $ver
      category             = 'win32'
      packageFullName      = $null
      packageFamilyName    = $null
      installScope         = $src.scope
      architecture         = $src.arch
      signatureKind        = $null
      installLocation      = Clean $item.InstallLocation
      displayIcon          = Clean $item.DisplayIcon
      manifestLogoRelPath  = $null
    })
  }
}

# 2. Mapa de nomes localizados via Get-StartApps (resolve ms-resource: oficialmente pelo Windows)
$startAppByPfn = @{}
try {
  foreach ($sa in @(Get-StartApps -ErrorAction SilentlyContinue)) {
    $appId = Clean $sa.AppID
    $saName = Clean $sa.Name
    if ($appId -and $saName -and $appId.Contains('!')) {
      $pfn = $appId.Split('!')[0].ToLowerInvariant()
      if (-not $startAppByPfn.ContainsKey($pfn)) {
        $startAppByPfn[$pfn] = $saName
      }
    }
  }
} catch {}

# 3. Aplicativos Appx/MSIX do usuario atual com leitura segura do AppxManifest.xml
try {
  foreach ($pkg in @(Get-AppxPackage -ErrorAction Stop)) {
    if ($pkg.IsFramework -or $pkg.IsResourcePackage) { continue }
    $n = Clean $pkg.Name
    if (-not $n) { continue }

    $pfn = Clean $pkg.PackageFamilyName
    $installLoc = Clean $pkg.InstallLocation
    $manifestDisplayName = $null
    $manifestPublisherDisplay = $null
    $manifestLogoRel = $null

    if ($installLoc) {
      $manifestPath = Join-Path $installLoc 'AppxManifest.xml'
      if (Test-Path -LiteralPath $manifestPath) {
        try {
          [xml]$xml = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 -ErrorAction Stop
          $props = $xml.Package.Properties
          if ($props) {
            $mdn = Clean $props.DisplayName
            if ($mdn -and ($mdn -notmatch '^ms-resource:')) {
              $manifestDisplayName = $mdn
            }
            $mpub = Clean $props.PublisherDisplayName
            if ($mpub -and ($mpub -notmatch '^ms-resource:')) {
              $manifestPublisherDisplay = $mpub
            }
            $manifestLogoRel = Clean $props.Logo
          }
          # Prefere Square44x44Logo ou StoreLogo do aplicativo real quando disponivel
          $appNode = $xml.Package.Applications.Application | Select-Object -First 1
          if ($appNode) {
            $ve = $appNode.VisualElements
            if ($ve) {
              $sq44 = Clean $ve.Square44x44Logo
              $sq150 = Clean $ve.Square150x150Logo
              if ($sq44) { $manifestLogoRel = $sq44 }
              elseif ($sq150 -and -not $manifestLogoRel) { $manifestLogoRel = $sq150 }
              $veName = Clean $ve.DisplayName
              if ($veName -and ($veName -notmatch '^ms-resource:') -and -not $manifestDisplayName) {
                $manifestDisplayName = $veName
              }
            }
          }
        } catch {}
      }
    }

    # Se o manifesto usava ms-resource:, usa o nome localizado oficial do Get-StartApps para o mesmo PackageFamilyName
    $resolvedDisplayName = $manifestDisplayName
    if (-not $resolvedDisplayName -and $pfn -and $startAppByPfn.ContainsKey($pfn.ToLowerInvariant())) {
      $resolvedDisplayName = $startAppByPfn[$pfn.ToLowerInvariant()]
    }

    $apps.Add([PSCustomObject]@{
      name                 = $n
      displayName          = $resolvedDisplayName
      publisher            = Clean $pkg.Publisher
      publisherDisplayName = $manifestPublisherDisplay
      version              = Clean $pkg.Version
      category             = if ($pkg.NonRemovable) { 'system-essential' } else { 'store-appx' }
      packageFullName      = Clean $pkg.PackageFullName
      packageFamilyName    = $pfn
      installScope         = 'Usuário'
      architecture         = Clean $pkg.Architecture
      signatureKind        = Clean $pkg.SignatureKind
      installLocation      = $installLoc
      displayIcon          = $null
      manifestLogoRelPath  = $manifestLogoRel
    })
  }
} catch {}

$out = [PSCustomObject]@{ apps = @($apps.ToArray()) }
[Console]::Out.Write(($out | ConvertTo-Json -Depth 4 -Compress))
