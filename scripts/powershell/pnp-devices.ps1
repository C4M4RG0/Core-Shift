# CoreShift - Inventario PnP de dispositivos, plataforma e aplicativos auxiliares (SOMENTE LEITURA)
# Usa exclusivamente interfaces CIM/WMI e PnP documentadas da Microsoft sem exigir elevacao.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

function Clean([object]$v) {
  if ($null -eq $v) { return $null }
  $s = ([string]$v).Trim()
  if ($s -eq '') { return $null }
  return $s
}

# 1. Identidade do computador, placa-mae e Windows
$cs = $null
$board = $null
$os = $null
$enclosure = $null
try { $cs = Get-CimInstance -ClassName Win32_ComputerSystem -OperationTimeoutSec 8 -ErrorAction SilentlyContinue } catch {}
try { $board = Get-CimInstance -ClassName Win32_BaseBoard -OperationTimeoutSec 8 -ErrorAction SilentlyContinue } catch {}
try { $os = Get-CimInstance -ClassName Win32_OperatingSystem -OperationTimeoutSec 8 -ErrorAction SilentlyContinue } catch {}
try { $enclosure = Get-CimInstance -ClassName Win32_SystemEnclosure -OperationTimeoutSec 8 -ErrorAction SilentlyContinue | Select-Object -First 1 } catch {}

$isAdmin = $false
try {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  $isAdmin = $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
} catch {}

$chassisType = 'unknown'
$isLaptop = $false
if ($enclosure -and $enclosure.ChassisTypes) {
  $ct = [int](@($enclosure.ChassisTypes)[0])
  if ($ct -in @(8, 9, 10, 11, 14, 30, 31, 32)) {
    $chassisType = 'laptop'
    $isLaptop = $true
  } elseif ($ct -in @(3, 4, 5, 6, 7, 15, 16)) {
    $chassisType = 'desktop'
  }
}

$compMfr = Clean $cs.Manufacturer
$compModel = Clean $cs.Model
$boardMfr = Clean $board.Manufacturer
$boardProd = Clean $board.Product
$boardRev = Clean $board.Version

$oemBrands = @('dell', 'lenovo', 'hewlett-packard', 'hp', 'acer', 'samsung', 'razer', 'microsoft corporation', 'lg electronics', 'huawei', 'vaio', 'avell')
$customBoardBrands = @('asus', 'asustek', 'gigabyte', 'micro-star', 'msi', 'asrock', 'biostar', 'evga', 'colorful', 'maxsun')

$mfrLower = if ($compMfr) { $compMfr.ToLowerInvariant() } else { '' }
$boardLower = if ($boardMfr) { $boardMfr.ToLowerInvariant() } else { '' }

$platformType = 'unknown'
if ($isLaptop) {
  $platformType = 'oem-laptop'
} elseif (($oemBrands | Where-Object { $mfrLower.Contains($_) }).Count -gt 0) {
  $platformType = 'oem-desktop'
} elseif (($customBoardBrands | Where-Object { $boardLower.Contains($_) }).Count -gt 0 -or $mfrLower -match 'system manufacturer|to be filled|default string') {
  $platformType = 'custom-desktop'
} elseif ($compMfr) {
  $platformType = 'oem-desktop'
}

$archRaw = Clean $os.OSArchitecture
$windowsArch = 'x64'
if ($archRaw -match 'ARM64') { $windowsArch = 'arm64' }
elseif ($archRaw -match '32') { $windowsArch = 'x86' }

$platformObj = [PSCustomObject]@{
  computerManufacturer = $compMfr
  computerModel        = $compModel
  boardManufacturer    = $boardMfr
  boardProduct         = $boardProd
  boardRevision        = $boardRev
  chassis              = $chassisType
  platformType         = $platformType
  windowsCaption       = Clean $os.Caption
  windowsVersion       = Clean $os.Version
  windowsBuild         = if ($os -and $os.BuildNumber) { [int]$os.BuildNumber } else { 0 }
  windowsArch          = $windowsArch
  userIsAdmin          = [bool]$isAdmin
}

# 2. Mapeia drivers assinados por DeviceID para correlacionar versao/INF/fornecedor
$driverMap = @{}
try {
  $signed = @(Get-CimInstance -ClassName Win32_PnPSignedDriver -OperationTimeoutSec 15 -ErrorAction SilentlyContinue)
  foreach ($d in $signed) {
    $did = Clean $d.DeviceID
    if ($did) {
      $driverMap[$did.ToUpperInvariant()] = $d
    }
  }
} catch {}

# 3. Enumera dispositivos PnP relevantes (perifericos + componentes de placa-mae + armazenamento)
$allowedClasses = @(
  'HIDClass', 'Keyboard', 'Mouse', 'USB', 'Net', 'Bluetooth', 'MEDIA', 'AudioEndpoint',
  'System', 'SCSIAdapter', 'HDC', 'DiskDrive', 'Unknown', 'Ports'
)

$devicesOut = New-Object System.Collections.Generic.List[object]
$entities = @()
try {
  $entities = @(Get-CimInstance -ClassName Win32_PnPEntity -OperationTimeoutSec 15 -ErrorAction SilentlyContinue)
} catch {}

foreach ($e in $entities) {
  try {
    $instId = Clean $e.PNPDeviceID
    if (-not $instId) { continue }

    $cls = Clean $e.PNPClass
    $prob = if ($null -ne $e.ConfigManagerErrorCode) { [int]$e.ConfigManagerErrorCode } else { 0 }
    if ($cls -and ($allowedClasses -notcontains $cls) -and $prob -eq 0) { continue }

    $hwIds = @()
    if ($e.HardwareID) { $hwIds = @($e.HardwareID | ForEach-Object { [string]$_ }) }
    $compIds = @()
    if ($e.CompatibleID) { $compIds = @($e.CompatibleID | ForEach-Object { [string]$_ }) }

    $upperInst = $instId.ToUpperInvariant()
    $busType = 'OTHER'
    if ($upperInst.StartsWith('USB\') -or $upperInst.StartsWith('USBSTOR\')) { $busType = 'USB' }
    elseif ($upperInst.StartsWith('PCI\')) { $busType = 'PCI' }
    elseif ($upperInst.StartsWith('BTHENUM\') -or $upperInst.StartsWith('BTHLE') -or $upperInst.StartsWith('BTH\')) { $busType = 'BTHENUM' }
    elseif ($upperInst.StartsWith('HID\')) { $busType = 'HID' }
    elseif ($upperInst.StartsWith('ACPI\')) { $busType = 'ACPI' }

    # IMPORTANTE: nunca usar $pid em PowerShell pois $PID e variavel automatica somente leitura!
    $usbVid = $null
    $usbPid = $null
    $usbMi = $null
    $pciVen = $null
    $pciDev = $null
    $pciSubsys = $null
    $pciRev = $null
    $allIdText = ($instId + ' ' + ($hwIds -join ' '))

    # USB padrao (VID_XXXX&PID_YYYY) e Bluetooth HID/HOGP (VID&02XXXX_PID&YYYY ou VID&01XXXX_PID&YYYY)
    if ($allIdText -match 'VID_([0-9A-Fa-f]{4})') {
      $usbVid = $Matches[1].ToUpperInvariant()
    } elseif ($allIdText -match 'VID&[0-9A-Fa-f]{2}([0-9A-Fa-f]{4})') {
      $usbVid = $Matches[1].ToUpperInvariant()
    }

    if ($allIdText -match 'PID_([0-9A-Fa-f]{4})') {
      $usbPid = $Matches[1].ToUpperInvariant()
    } elseif ($allIdText -match 'PID&([0-9A-Fa-f]{4})') {
      $usbPid = $Matches[1].ToUpperInvariant()
    }

    if ($allIdText -match 'MI_([0-9A-Fa-f]{2})') { $usbMi = $Matches[1].ToUpperInvariant() }
    if ($allIdText -match 'VEN_([0-9A-Fa-f]{4})') { $pciVen = $Matches[1].ToUpperInvariant() }
    if ($allIdText -match 'DEV_([0-9A-Fa-f]{4})') { $pciDev = $Matches[1].ToUpperInvariant() }
    if ($allIdText -match 'SUBSYS_([0-9A-Fa-f]{8})') { $pciSubsys = $Matches[1].ToUpperInvariant() }
    if ($allIdText -match 'REV_([0-9A-Fa-f]{2,4})') { $pciRev = $Matches[1].ToUpperInvariant() }

    $drv = $driverMap[$upperInst]
    $drvDate = $null
    if ($drv -and $drv.DriverDate) {
      try { $drvDate = ([datetime]$drv.DriverDate).ToUniversalTime().ToString('o') } catch {}
    }

    $drvProvider = if ($drv) { Clean $drv.DriverProviderName } else { $null }
    $drvInf = if ($drv) { Clean $drv.InfName } else { $null }
    $isInbox = [bool](
      $drvProvider -and ($drvProvider -match '^Microsoft') -and
      $drvInf -and ($drvInf -notmatch '^oem\d+\.inf$')
    )

    $devName = Clean $e.Name
    if (-not $devName) { $devName = Clean $e.Caption }
    if (-not $devName) { $devName = $instId }

    $devicesOut.Add([PSCustomObject]@{
      instanceId     = $instId
      name           = $devName
      deviceClass    = $cls
      manufacturer   = Clean $e.Manufacturer
      hardwareIds    = $hwIds
      compatibleIds  = $compIds
      driverVersion  = if ($drv) { Clean $drv.DriverVersion } else { $null }
      driverProvider = $drvProvider
      driverInfName  = $drvInf
      driverDate     = $drvDate
      problemCode    = $prob
      busType        = $busType
      vid            = $usbVid
      pid            = $usbPid
      usbInterface   = $usbMi
      ven            = $pciVen
      dev            = $pciDev
      subsys         = $pciSubsys
      rev            = $pciRev
      isComposite    = [bool]($null -ne $usbMi)
      isBluetooth    = [bool]($busType -eq 'BTHENUM' -or $cls -eq 'Bluetooth' -or $upperInst.Contains('BTH'))
      isInboxDriver  = $isInbox
    })
  } catch {
    # Ignora apenas o dispositivo que falhou, sem interromper o restante do inventario
  }
}

# 4. Detecta aplicativos auxiliares de perifericos instalados (somente leitura no Registro)
$appPatterns = @(
  @{ id = 'logitech-ghub'; name = 'Logitech G HUB'; rx = 'Logitech G HUB|LGHUB' },
  @{ id = 'logi-options-plus'; name = 'Logi Options+'; rx = 'Logi Options\+|Logitech Options\+' },
  @{ id = 'razer-synapse-4'; name = 'Razer Synapse 4'; rx = 'Razer Synapse 4' },
  @{ id = 'razer-synapse-3'; name = 'Razer Synapse 3'; rx = 'Razer Synapse(?!\s*4)' },
  @{ id = 'akko-cloud'; name = 'AKKO Cloud Driver'; rx = 'Akko Cloud|MonsGeek' },
  @{ id = 'aula-driver'; name = 'AULA Software'; rx = '\bAULA\b' },
  @{ id = 'attack-shark-driver'; name = 'Attack Shark Software'; rx = 'Attack\s*Shark' },
  @{ id = 'redragon-software'; name = 'Redragon Software'; rx = 'Redragon' }
)

$regEntries = New-Object System.Collections.Generic.List[object]
$uninstallPaths = @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
foreach ($rp in $uninstallPaths) {
  try {
    $items = Get-ItemProperty -Path $rp -ErrorAction SilentlyContinue
    foreach ($it in $items) {
      $dn = Clean $it.DisplayName
      if ($dn) {
        $regEntries.Add([PSCustomObject]@{ name = $dn; version = Clean $it.DisplayVersion })
      }
    }
  } catch {}
}

$companionOut = New-Object System.Collections.Generic.List[object]
foreach ($ap in $appPatterns) {
  $match = $regEntries | Where-Object { $_.name -match $ap.rx } | Select-Object -First 1
  $companionOut.Add([PSCustomObject]@{
    appId       = $ap.id
    displayName = if ($match) { $match.name } else { $ap.name }
    installed   = [bool]($null -ne $match)
    version     = if ($match) { $match.version } else { $null }
  })
}

$result = [PSCustomObject]@{
  platform      = $platformObj
  devices       = $devicesOut
  companionApps = $companionOut
}

$result | ConvertTo-Json -Depth 6 -Compress
