# Somente leitura: identifica exclusivamente a unidade do Windows via Win32_OperatingSystem
# e resolve apenas esse volume (sem consultar outros discos externos ou removíveis).
$os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
$osDrive = if ($os -and $os.SystemDrive) { $os.SystemDrive.Trim().ToUpperInvariant() } else { $null }

$volumeId = $null
$fileSystem = $null
$driveType = $null
$busType = $null
$isReadOnly = $null
$errMsg = $null

if ($osDrive -and $osDrive -match '^[A-Z]:$') {
  $letter = $osDrive.Substring(0, 1)
  try {
    $vol = Get-CimInstance -ClassName Win32_Volume -Filter "DriveLetter='$osDrive'" -ErrorAction Stop | Select-Object -First 1
    if ($vol) {
      $volumeId = $vol.DeviceID
      $fileSystem = $vol.FileSystem
      $driveType = [int]$vol.DriveType
    }
  } catch {
    $errMsg = $_.Exception.Message
  }

  try {
    $part = Get-Partition -DriveLetter $letter -ErrorAction Stop | Select-Object -First 1
    if ($part) {
      $isReadOnly = [bool]$part.IsReadOnly
      $disk = Get-Disk -Number $part.DiskNumber -ErrorAction Stop | Select-Object -First 1
      if ($disk) {
        $busType = [string]$disk.BusType
        if ($disk.IsReadOnly) { $isReadOnly = $true }
      }
    }
  } catch {
    # Fallback somente leitura caso Storage cmdlets não estejam disponíveis
    if ($null -eq $isReadOnly) { $isReadOnly = $false }
  }
}

[PSCustomObject]@{
  osSystemDrive = $osDrive
  volumeId      = $volumeId
  fileSystem    = $fileSystem
  driveType     = $driveType
  busType       = $busType
  isReadOnly    = $isReadOnly
  error         = $errMsg
} | ConvertTo-Json -Compress
