# CoreShift - coleta de informacoes de hardware e sistema (SOMENTE LEITURA)
# Executado pelo processo principal via registro fechado de scripts.
# Saida: um unico objeto JSON. Nao altera nenhuma configuracao do sistema.

$ErrorActionPreference = 'Continue'
$warnings = New-Object System.Collections.Generic.List[string]

function Get-Cim([string]$Class, [string]$Namespace = 'root/cimv2', [string]$Filter = $null) {
  try {
    if ($Filter) { return @(Get-CimInstance -ClassName $Class -Namespace $Namespace -Filter $Filter -ErrorAction Stop -OperationTimeoutSec 15) }
    return @(Get-CimInstance -ClassName $Class -Namespace $Namespace -ErrorAction Stop -OperationTimeoutSec 15)
  } catch {
    $warnings.Add("Falha ao consultar ${Class}: $($_.Exception.Message)")
    return @()
  }
}

function Clean([object]$v) {
  if ($null -eq $v) { return $null }
  $s = ([string]$v).Trim()
  if ($s -eq '' -or $s -match '^(To Be Filled By O\.E\.M\.|Default string|System Product Name|System manufacturer|Not Applicable|None|N/A|0+)$') { return $null }
  return $s
}

function IsoDate([object]$d) {
  if ($null -eq $d) { return $null }
  try { return ([datetime]$d).ToString('o') } catch { return $null }
}

# ---------------- Sistema operacional ----------------
$os = Get-Cim 'Win32_OperatingSystem' | Select-Object -First 1
$cv = $null
try { $cv = Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -ErrorAction Stop } catch { $warnings.Add('Falha ao ler CurrentVersion') }
$build = $null
if ($cv -and $cv.CurrentBuildNumber) { $build = [int]$cv.CurrentBuildNumber } elseif ($os) { $build = [int]$os.BuildNumber }
$edition = if ($cv) { Clean $cv.EditionID } else { $null }
$isAdmin = $false
try {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $isAdmin = (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
} catch {}

$osOut = [ordered]@{
  caption        = if ($os) { Clean $os.Caption } else { $null }
  editionId      = $edition
  displayVersion = if ($cv) { Clean $cv.DisplayVersion } else { $null }
  build          = $build
  ubr            = if ($cv -and $null -ne $cv.UBR) { [int]$cv.UBR } else { $null }
  architecture   = if ($os) { Clean $os.OSArchitecture } else { $null }
  isWindows11    = ($null -ne $build -and $build -ge 22000)
  isLtsc         = ($null -ne $edition -and $edition -match 'EnterpriseS|IoTEnterpriseS|EnterpriseSN')
  installDate    = if ($os) { IsoDate $os.InstallDate } else { $null }
  lastBoot       = if ($os) { IsoDate $os.LastBootUpTime } else { $null }
  computerName   = $env:COMPUTERNAME
  userIsAdmin    = $isAdmin
}

# ---------------- Processador ----------------
$cpus = @(Get-Cim 'Win32_Processor')
$cpu = $cpus | Select-Object -First 1
$cores = $null; $threads = $null
if ($cpus.Count -gt 0) {
  $cSum = 0; $tSum = 0
  foreach ($c in $cpus) {
    if ($c.NumberOfCores -and [int]$c.NumberOfCores -gt 0) {
      $cSum += [int]$c.NumberOfCores
    } elseif ($c.NumberOfEnabledCore -and [int]$c.NumberOfEnabledCore -gt 0) {
      $cSum += [int]$c.NumberOfEnabledCore
    }
    if ($c.NumberOfLogicalProcessors -and [int]$c.NumberOfLogicalProcessors -gt 0) {
      $tSum += [int]$c.NumberOfLogicalProcessors
    }
  }
  if ($cSum -gt 0) { $cores = $cSum }
  if ($tSum -gt 0) { $threads = $tSum }
}
# Alternativa somente leitura via GetLogicalProcessorInformationEx caso CIM nao retorne NumberOfCores
if ($null -eq $cores) {
  try {
    $typeDef = @"
using System;
using System.Runtime.InteropServices;
public static class CoreShiftCpuTopology {
  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool GetLogicalProcessorInformationEx(int relationshipType, IntPtr buffer, ref uint returnedLength);
  public static int CountPhysicalCores() {
    uint len = 0;
    GetLogicalProcessorInformationEx(0, IntPtr.Zero, ref len);
    if (len == 0) return 0;
    IntPtr buf = Marshal.AllocHGlobal((int)len);
    try {
      if (!GetLogicalProcessorInformationEx(0, buf, ref len)) return 0;
      int count = 0;
      long offset = 0;
      while (offset < len) {
        int size = Marshal.ReadInt32(new IntPtr(buf.ToInt64() + offset + 4));
        if (size <= 0) break;
        count++;
        offset += size;
      }
      return count;
    } finally {
      Marshal.FreeHGlobal(buf);
    }
  }
}
"@
    if (-not ('CoreShiftCpuTopology' -as [type])) {
      Add-Type -TypeDefinition $typeDef -ErrorAction Stop | Out-Null
    }
    $phys = [CoreShiftCpuTopology]::CountPhysicalCores()
    if ($phys -gt 0) { $cores = $phys }
  } catch {}
}
$cpuOut = [ordered]@{
  name                  = if ($cpu) { Clean $cpu.Name } else { $null }
  manufacturer          = if ($cpu) { Clean $cpu.Manufacturer } else { $null }
  cores                 = $cores
  threads               = $threads
  baseClockMHz          = $null
  maxClockMHz           = if ($cpu -and $cpu.MaxClockSpeed) { [int]$cpu.MaxClockSpeed } else { $null }
  l2CacheKB             = if ($cpu -and $cpu.L2CacheSize) { [int]$cpu.L2CacheSize } else { $null }
  l3CacheKB             = if ($cpu -and $cpu.L3CacheSize) { [int]$cpu.L3CacheSize } else { $null }
  socket                = if ($cpu) { Clean $cpu.SocketDesignation } else { $null }
  virtualizationEnabled = if ($cpu -and $null -ne $cpu.VirtualizationFirmwareEnabled) { [bool]$cpu.VirtualizationFirmwareEnabled } else { $null }
}
try {
  $mhz = (Get-ItemProperty -Path 'HKLM:\HARDWARE\DESCRIPTION\System\CentralProcessor\0' -Name '~MHz' -ErrorAction Stop).'~MHz'
  if ($mhz) { $cpuOut.baseClockMHz = [int]$mhz }
} catch {}

# ---------------- GPU ----------------
# AdapterRAM (Win32_VideoController) e limitado a 4 GB; o tamanho real fica em
# HardwareInformation.qwMemorySize na chave da classe de video.
$vramByDesc = @{}
try {
  $classKey = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
  Get-ChildItem -Path $classKey -ErrorAction Stop | Where-Object { $_.PSChildName -match '^\d{4}$' } | ForEach-Object {
    $p = Get-ItemProperty -Path $_.PSPath -ErrorAction SilentlyContinue
    if ($p -and $p.DriverDesc) {
      $q = $p.'HardwareInformation.qwMemorySize'
      if ($null -ne $q) { $vramByDesc[[string]$p.DriverDesc] = [double]$q }
      elseif ($null -ne $p.'HardwareInformation.MemorySize') {
        $m = $p.'HardwareInformation.MemorySize'
        if ($m -is [byte[]]) { $vramByDesc[[string]$p.DriverDesc] = [double][BitConverter]::ToUInt32($m, 0) } else { $vramByDesc[[string]$p.DriverDesc] = [double]$m }
      }
    }
  }
} catch { $warnings.Add('Falha ao ler VRAM pelo registro') }

$gpus = @()
foreach ($g in (Get-Cim 'Win32_VideoController')) {
  $name = Clean $g.Name
  if (-not $name) { continue }
  $vendor = 'Outro'
  $pnp = [string]$g.PNPDeviceID
  if ($name -match 'NVIDIA' -or $pnp -match 'VEN_10DE') { $vendor = 'NVIDIA' }
  elseif ($name -match 'AMD|Radeon' -or $pnp -match 'VEN_1002') { $vendor = 'AMD' }
  elseif ($name -match 'Intel' -or $pnp -match 'VEN_8086') { $vendor = 'Intel' }
  elseif ($name -match 'Microsoft') { $vendor = 'Microsoft' }
  $vram = $null
  if ($vramByDesc.ContainsKey($name)) { $vram = $vramByDesc[$name] }
  elseif ($g.AdapterRAM -and [double]$g.AdapterRAM -gt 0) { $vram = [double]$g.AdapterRAM }
  $gpus += [ordered]@{
    name          = $name
    vendor        = $vendor
    driverVersion = Clean $g.DriverVersion
    driverDate    = IsoDate $g.DriverDate
    vramBytes     = $vram
    pnpDeviceId   = Clean $pnp
    status        = Clean $g.Status
  }
}

# ---------------- Placa-mae, BIOS e chassi ----------------
$cs = Get-Cim 'Win32_ComputerSystem' | Select-Object -First 1
$bb = Get-Cim 'Win32_BaseBoard' | Select-Object -First 1
$bios = Get-Cim 'Win32_BIOS' | Select-Object -First 1
$enc = Get-Cim 'Win32_SystemEnclosure' | Select-Object -First 1
$bat = Get-Cim 'Win32_Battery'
$chassis = 'desconhecido'
if ($enc -and $enc.ChassisTypes) {
  $t = [int]($enc.ChassisTypes | Select-Object -First 1)
  if (@(3, 4, 5, 6, 7, 15, 16, 24, 35, 36) -contains $t) { $chassis = 'desktop' }
  elseif (@(8, 9, 10, 11, 12, 14, 18, 21, 30, 31, 32) -contains $t) { $chassis = 'notebook' }
  elseif ($t -gt 2) { $chassis = 'outro' }
}
if ($chassis -eq 'desconhecido' -and $cs -and $cs.PCSystemType) {
  if ([int]$cs.PCSystemType -eq 2) { $chassis = 'notebook' } elseif ([int]$cs.PCSystemType -eq 1) { $chassis = 'desktop' }
}
$fw = $null
try {
  $pe = (Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control' -Name 'PEFirmwareType' -ErrorAction Stop).PEFirmwareType
  if ($pe -eq 2) { $fw = 'UEFI' } elseif ($pe -eq 1) { $fw = 'BIOS' }
} catch {}
$boardOut = [ordered]@{
  systemManufacturer = if ($cs) { Clean $cs.Manufacturer } else { $null }
  systemModel        = if ($cs) { Clean $cs.Model } else { $null }
  boardManufacturer  = if ($bb) { Clean $bb.Manufacturer } else { $null }
  boardProduct       = if ($bb) { Clean $bb.Product } else { $null }
  biosVendor         = if ($bios) { Clean $bios.Manufacturer } else { $null }
  biosVersion        = if ($bios) { Clean $bios.SMBIOSBIOSVersion } else { $null }
  biosDate           = if ($bios) { IsoDate $bios.ReleaseDate } else { $null }
  firmwareType       = $fw
  chassis            = $chassis
  hasBattery         = ($bat.Count -gt 0)
}

# ---------------- Memoria ----------------
$typeMap = @{ 20 = 'DDR'; 21 = 'DDR2'; 24 = 'DDR3'; 26 = 'DDR4'; 27 = 'LPDDR'; 28 = 'LPDDR2'; 29 = 'LPDDR3'; 30 = 'LPDDR4'; 34 = 'DDR5'; 35 = 'LPDDR5' }
$ffMap = @{ 8 = 'DIMM'; 12 = 'SODIMM'; 13 = 'SRIMM'; 0 = $null }
$modules = @()
foreach ($m in (Get-Cim 'Win32_PhysicalMemory')) {
  $mt = $null
  if ($m.SMBIOSMemoryType -and $typeMap.ContainsKey([int]$m.SMBIOSMemoryType)) { $mt = $typeMap[[int]$m.SMBIOSMemoryType] }
  $ff = $null
  if ($null -ne $m.FormFactor -and $ffMap.ContainsKey([int]$m.FormFactor)) { $ff = $ffMap[[int]$m.FormFactor] }
  $modules += [ordered]@{
    slot               = Clean $m.DeviceLocator
    capacityBytes      = if ($m.Capacity) { [double]$m.Capacity } else { $null }
    speedMTs           = if ($m.Speed) { [int]$m.Speed } else { $null }
    configuredSpeedMTs = if ($m.ConfiguredClockSpeed) { [int]$m.ConfiguredClockSpeed } else { $null }
    manufacturer       = Clean $m.Manufacturer
    partNumber         = Clean $m.PartNumber
    formFactor         = $ff
    memoryType         = $mt
  }
}
$slots = $null
$arr = Get-Cim 'Win32_PhysicalMemoryArray'
if ($arr.Count -gt 0) { $slots = ($arr | Measure-Object -Property MemoryDevices -Sum).Sum }
$memOut = [ordered]@{
  totalBytes = if ($cs) { [double]$cs.TotalPhysicalMemory } else { 0 }
  modules    = $modules
  slotsTotal = $slots
}

# ---------------- Armazenamento ----------------
$disks = @()
$pd = Get-Cim 'MSFT_PhysicalDisk' 'root/Microsoft/Windows/Storage'
$mediaMap = @{ 3 = 'HDD'; 4 = 'SSD'; 5 = 'SCM' }
$busMap = @{ 1 = 'SCSI'; 2 = 'ATAPI'; 3 = 'ATA'; 6 = 'Fibre Channel'; 7 = 'USB'; 8 = 'RAID'; 9 = 'iSCSI'; 10 = 'SAS'; 11 = 'SATA'; 12 = 'SD'; 13 = 'MMC'; 15 = 'File Backed Virtual'; 16 = 'Storage Spaces'; 17 = 'NVMe' }
$healthMap = @{ 0 = 'Saudavel'; 1 = 'Alerta'; 2 = 'Nao saudavel'; 5 = 'Desconhecido' }
foreach ($d in $pd) {
  $media = 'Desconhecido'
  if ($null -ne $d.MediaType -and $mediaMap.ContainsKey([int]$d.MediaType)) { $media = $mediaMap[[int]$d.MediaType] }
  $bus = $null
  if ($null -ne $d.BusType -and $busMap.ContainsKey([int]$d.BusType)) { $bus = $busMap[[int]$d.BusType] }
  $health = $null
  if ($null -ne $d.HealthStatus -and $healthMap.ContainsKey([int]$d.HealthStatus)) { $health = $healthMap[[int]$d.HealthStatus] }
  $disks += [ordered]@{
    id           = [string]$d.DeviceId
    model        = Clean $d.FriendlyName
    mediaType    = $media
    busType      = $bus
    sizeBytes    = if ($d.Size) { [double]$d.Size } else { $null }
    healthStatus = $health
  }
}
if ($disks.Count -eq 0) {
  foreach ($d in (Get-Cim 'Win32_DiskDrive')) {
    $disks += [ordered]@{ id = [string]$d.Index; model = Clean $d.Model; mediaType = 'Desconhecido'; busType = Clean $d.InterfaceType; sizeBytes = if ($d.Size) { [double]$d.Size } else { $null }; healthStatus = Clean $d.Status }
  }
}
$volumes = @()
foreach ($v in (Get-Cim 'Win32_LogicalDisk' -Filter 'DriveType=3')) {
  $volumes += [ordered]@{
    letter     = [string]$v.DeviceID
    label      = Clean $v.VolumeName
    fileSystem = Clean $v.FileSystem
    sizeBytes  = if ($v.Size) { [double]$v.Size } else { $null }
    freeBytes  = if ($null -ne $v.FreeSpace) { [double]$v.FreeSpace } else { $null }
  }
}

# ---------------- Plano de energia ativo (Unicode via Win32_PowerPlan) ----------------
$powerPlanOut = [ordered]@{ guid = $null; name = $null }
try {
  $activePlan = @(Get-Cim 'Win32_PowerPlan' 'root/cimv2/power' 'IsActive=True') | Select-Object -First 1
  if ($activePlan) {
    $idStr = [string]$activePlan.InstanceID
    if ($idStr -match '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') {
      $powerPlanOut.guid = $Matches[1].ToLower()
    }
    $powerPlanOut.name = Clean $activePlan.ElementName
  }
} catch {}

$out = [ordered]@{
  os        = $osOut
  cpu       = $cpuOut
  gpus      = @($gpus)
  board     = $boardOut
  memory    = $memOut
  disks     = @($disks)
  volumes   = @($volumes)
  powerPlan = $powerPlanOut
  warnings  = @($warnings)
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 6 -Compress))
