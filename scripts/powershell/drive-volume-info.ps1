# CoreShift - consulta somente leitura do tipo de disco e barramento de UMA unidade (^[A-Z]:$)
param(
  [string]$DriveLetter = ''
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

$target = $DriveLetter.Trim().ToUpperInvariant()
if ($target -notmatch '^[A-Z]:$') {
  [PSCustomObject]@{
    osSystemDrive = $null
    driveType     = $null
    busType       = $null
    error         = "Unidade invalida: $DriveLetter"
  } | ConvertTo-Json -Compress
  exit 0
}

$osDrive = $null
$cimAvailable = $true
try {
  $os = Get-CimInstance -ClassName Win32_OperatingSystem -Property SystemDrive -ErrorAction Stop
  if ($os -and $os.SystemDrive) {
    $osDrive = $os.SystemDrive.Trim().ToUpperInvariant()
  }
} catch {
  $cimAvailable = $false
  try {
    $sysDir = [System.Environment]::SystemDirectory
    if ($sysDir -and $sysDir.Length -ge 2 -and $sysDir[1] -eq ':') {
      $osDrive = $sysDir.Substring(0, 2).ToUpperInvariant()
    }
  } catch {
    $osDrive = $null
  }
}

$driveType = $null
$busType = $null
$errMsg = $null
$letter = $target.Substring(0, 1)

if ($cimAvailable) {
  try {
    $ld = Get-CimInstance -ClassName Win32_LogicalDisk -Filter "DeviceID='$target'" -Property DriveType -ErrorAction Stop | Select-Object -First 1
    if ($ld) {
      $driveType = [int]$ld.DriveType
    }
  } catch {
    $errMsg = $_.Exception.Message
  }
}

if ($null -eq $driveType) {
  try {
    $di = New-Object System.IO.DriveInfo($target)
    $driveType = switch ($di.DriveType.ToString()) {
      'Removable' { 2 }
      'Fixed'     { 3 }
      'Network'   { 4 }
      'CDRom'     { 5 }
      'Ram'       { 6 }
      default     { $null }
    }
    if ($null -ne $driveType) { $errMsg = $null }
  } catch {
    # mantem $driveType = $null (fail-closed)
  }
}

if ($cimAvailable) {
  try {
    $part = Get-CimInstance -Namespace root/Microsoft/Windows/Storage -ClassName MSFT_Partition -Filter "DriveLetter='$letter'" -Property DiskNumber -ErrorAction Stop | Select-Object -First 1
    if ($part) {
      $disk = Get-CimInstance -Namespace root/Microsoft/Windows/Storage -ClassName MSFT_Disk -Filter "Number=$($part.DiskNumber)" -Property BusType -ErrorAction Stop | Select-Object -First 1
      if ($disk) {
        $busType = switch ([int]$disk.BusType) {
          7  { 'USB' }
          11 { 'SATA' }
          12 { 'SD' }
          13 { 'MMC' }
          15 { 'File Backed Virtual' }
          17 { 'NVMe' }
          4  { '1394' }
          default { [string]$disk.BusType }
        }
      }
    }
  } catch {
    # BusType indisponivel em ambientes restritos
  }
}

[PSCustomObject]@{
  osSystemDrive = $osDrive
  driveType     = $driveType
  busType       = $busType
  error         = $errMsg
} | ConvertTo-Json -Compress
