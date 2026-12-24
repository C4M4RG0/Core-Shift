# CoreShift - verificacao de protecoes do PC (SOMENTE LEITURA)
# Consulta estado de: Secure Boot, TPM, Criptografia de disco, Firewall e Protecao do Windows.
# NUNCA altera nenhuma protecao e NUNCA consulta chaves de recuperacao ou credenciais.

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

$items = New-Object System.Collections.Generic.List[object]

function Clean([object]$v) {
  if ($null -eq $v) { return $null }
  $s = ([string]$v).Trim()
  if ($s -eq '') { return $null }
  return $s
}

function Is-AccessDenied([string]$msg) {
  return ($msg -match 'Access is denied|Acesso negado|UnauthorizedAccess|privilege|privil|0x80041003|0x80070005')
}

# 1. Secure Boot
try {
  $fw = $null
  try { $fw = (Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control' -Name 'PEFirmwareType' -ErrorAction Stop).PEFirmwareType } catch {}
  $sbKey = 'HKLM:\SYSTEM\CurrentControlSet\Control\SecureBoot\State'
  if (Test-Path $sbKey) {
    $val = (Get-ItemProperty -Path $sbKey -Name 'UEFISecureBootEnabled' -ErrorAction Stop).UEFISecureBootEnabled
    $state = if ([int]$val -eq 1) { 'enabled' } else { 'disabled' }
    $items.Add([PSCustomObject]@{
      id                 = 'secure-boot'
      name               = 'Inicialização Segura (Secure Boot)'
      state              = $state
      summary            = if ($state -eq 'enabled') { 'Secure Boot habilitado no firmware UEFI.' } else { 'Secure Boot desabilitado no firmware UEFI.' }
      details            = @([PSCustomObject]@{ label = 'Firmware'; value = if ($fw -eq 2) { 'UEFI' } else { 'Indeterminado' } })
      source             = 'HKLM SecureBoot\State'
      windowsSettingsUri = 'ms-settings:windowsdefender'
    })
  } elseif ($fw -eq 1) {
    $items.Add([PSCustomObject]@{
      id                 = 'secure-boot'
      name               = 'Inicialização Segura (Secure Boot)'
      state              = 'absent'
      summary            = 'Firmware em modo BIOS legado (Secure Boot requer UEFI).'
      details            = @([PSCustomObject]@{ label = 'Firmware'; value = 'BIOS Legado' })
      source             = 'HKLM PEFirmwareType'
      windowsSettingsUri = 'ms-settings:windowsdefender'
    })
  } else {
    $items.Add([PSCustomObject]@{
      id                 = 'secure-boot'
      name               = 'Inicialização Segura (Secure Boot)'
      state              = 'unavailable'
      summary            = 'Chave de estado do Secure Boot não localizada.'
      details            = @()
      source             = 'HKLM SecureBoot\State'
      windowsSettingsUri = 'ms-settings:windowsdefender'
    })
  }
} catch {
  $msg = $_.Exception.Message
  $items.Add([PSCustomObject]@{
    id                 = 'secure-boot'
    name               = 'Inicialização Segura (Secure Boot)'
    state              = if (Is-AccessDenied $msg) { 'access-denied' } else { 'unavailable' }
    summary            = if (Is-AccessDenied $msg) { 'Permissão insuficiente para consultar o estado do Secure Boot.' } else { 'Consulta do Secure Boot indisponível.' }
    details            = @()
    source             = 'HKLM SecureBoot\State'
    windowsSettingsUri = 'ms-settings:windowsdefender'
  })
}

# 2. TPM
try {
  $tpm = Get-CimInstance -Namespace 'root\CIMV2\Security\MicrosoftTpm' -ClassName 'Win32_Tpm' -OperationTimeoutSec 8 -ErrorAction Stop | Select-Object -First 1
  if (-not $tpm) {
    $items.Add([PSCustomObject]@{
      id                 = 'tpm'
      name               = 'Módulo de Plataforma Confiável (TPM)'
      state              = 'absent'
      summary            = 'Nenhum dispositivo TPM detectado pelo Windows.'
      details            = @()
      source             = 'Win32_Tpm (CIM)'
      windowsSettingsUri = 'ms-settings:windowsdefender'
    })
  } else {
    $enabled = ($tpm.IsEnabled_InitialValue -eq $true) -and ($tpm.IsActivated_InitialValue -eq $true)
    $spec = Clean $tpm.SpecVersion
    $items.Add([PSCustomObject]@{
      id                 = 'tpm'
      name               = 'Módulo de Plataforma Confiável (TPM)'
      state              = if ($enabled) { 'enabled' } else { 'disabled' }
      summary            = if ($enabled) { 'TPM presente, habilitado e ativado.' } else { 'TPM presente, porém desabilitado ou inativo.' }
      details            = @(
        [PSCustomObject]@{ label = 'Especificação'; value = if ($spec) { $spec } else { 'Não disponível' } }
      )
      source             = 'Win32_Tpm (CIM)'
      windowsSettingsUri = 'ms-settings:windowsdefender'
    })
  }
} catch {
  $msg = $_.Exception.Message
  $items.Add([PSCustomObject]@{
    id                 = 'tpm'
    name               = 'Módulo de Plataforma Confiável (TPM)'
    state              = if (Is-AccessDenied $msg) { 'access-denied' } else { 'unavailable' }
    summary            = if (Is-AccessDenied $msg) { 'Permissão administrativa necessária para consultar Win32_Tpm (não indica TPM desabilitado).' } else { 'Consulta de TPM indisponível neste dispositivo.' }
    details            = @()
    source             = 'Win32_Tpm (CIM)'
    windowsSettingsUri = 'ms-settings:windowsdefender'
  })
}

# 3. Criptografia de disco (BitLocker / Device Encryption) — SOMENTE status, sem chaves de recuperacao
try {
  $vols = @(Get-CimInstance -Namespace 'root\CIMV2\Security\MicrosoftVolumeEncryption' -ClassName 'Win32_EncryptableVolume' -OperationTimeoutSec 8 -ErrorAction Stop)
  if ($vols.Count -eq 0) {
    $items.Add([PSCustomObject]@{
      id                 = 'disk-encryption'
      name               = 'Criptografia de disco (BitLocker)'
      state              = 'absent'
      summary            = 'Nenhum volume compatível com BitLocker reportado.'
      details            = @()
      source             = 'Win32_EncryptableVolume (CIM)'
      windowsSettingsUri = 'ms-settings:deviceencryption'
    })
  } else {
    $protected = 0
    $det = New-Object System.Collections.Generic.List[object]
    foreach ($v in $vols) {
      $letter = Clean $v.DriveLetter
      if (-not $letter) { continue }
      $ps = [int]$v.ProtectionStatus
      if ($ps -eq 1) { $protected += 1 }
      $label = switch ($ps) { 1 { 'Protegido' } 0 { 'Desativado' } default { 'Desconhecido' } }
      $det.Add([PSCustomObject]@{ label = "Unidade $letter"; value = $label })
    }
    $state = if ($protected -gt 0) { 'enabled' } else { 'disabled' }
    $items.Add([PSCustomObject]@{
      id                 = 'disk-encryption'
      name               = 'Criptografia de disco (BitLocker)'
      state              = $state
      summary            = if ($protected -gt 0) { "$protected unidade(s) com proteção de criptografia ativa." } else { 'Nenhuma unidade com proteção BitLocker ativa no momento.' }
      details            = @($det.ToArray())
      source             = 'Win32_EncryptableVolume (CIM)'
      windowsSettingsUri = 'ms-settings:deviceencryption'
    })
  }
} catch {
  $msg = $_.Exception.Message
  $items.Add([PSCustomObject]@{
    id                 = 'disk-encryption'
    name               = 'Criptografia de disco (BitLocker)'
    state              = if (Is-AccessDenied $msg) { 'access-denied' } else { 'unavailable' }
    summary            = if (Is-AccessDenied $msg) { 'Permissão administrativa necessária para consultar BitLocker (não indica criptografia desabilitada).' } else { 'Consulta de criptografia de disco indisponível.' }
    details            = @()
    source             = 'Win32_EncryptableVolume (CIM)'
    windowsSettingsUri = 'ms-settings:deviceencryption'
  })
}

# 4. Firewall do Windows (CIM direto sem carregar modulo pesado NetSecurity, com fallback via Registro)
try {
  $profiles = @()
  try {
    $cimProfiles = @(Get-CimInstance -Namespace 'root/StandardCimv2' -ClassName 'MSFT_NetFirewallProfile' -Property Name,Enabled -OperationTimeoutSec 5 -ErrorAction Stop)
    foreach ($p in $cimProfiles) {
      $profiles += [PSCustomObject]@{ Name = [string]$p.Name; Enabled = ([int]$p.Enabled -eq 1 -or $p.Enabled -eq $true) }
    }
  } catch {
    $regMap = @(
      @{ Name = 'Domain'; Path = 'HKLM:\SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\DomainProfile' },
      @{ Name = 'Private'; Path = 'HKLM:\SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\StandardProfile' },
      @{ Name = 'Public'; Path = 'HKLM:\SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\PublicProfile' }
    )
    foreach ($rm in $regMap) {
      if (Test-Path $rm.Path) {
        $ev = (Get-ItemProperty -Path $rm.Path -Name 'EnableFirewall' -ErrorAction SilentlyContinue).EnableFirewall
        if ($null -ne $ev) {
          $profiles += [PSCustomObject]@{ Name = $rm.Name; Enabled = ([int]$ev -eq 1) }
        }
      }
    }
  }
  if ($profiles.Count -eq 0) {
    $items.Add([PSCustomObject]@{
      id                 = 'firewall'
      name               = 'Firewall do Windows'
      state              = 'unavailable'
      summary            = 'Nenhum perfil de firewall retornado.'
      details            = @()
      source             = 'MSFT_NetFirewallProfile (CIM)'
      windowsSettingsUri = 'windowsdefender://network'
    })
  } else {
    $allOn = $true
    $det = New-Object System.Collections.Generic.List[object]
    foreach ($p in $profiles) {
      $isOn = [bool]$p.Enabled
      if (-not $isOn) { $allOn = $false }
      $det.Add([PSCustomObject]@{ label = "Perfil $($p.Name)"; value = if ($isOn) { 'Ativo' } else { 'Inativo' } })
    }
    $items.Add([PSCustomObject]@{
      id                 = 'firewall'
      name               = 'Firewall do Windows'
      state              = if ($allOn) { 'enabled' } else { 'disabled' }
      summary            = if ($allOn) { 'Todos os perfis do Firewall do Windows estão ativos.' } else { 'Um ou mais perfis do Firewall do Windows estão inativos.' }
      details            = @($det.ToArray())
      source             = 'MSFT_NetFirewallProfile (CIM)'
      windowsSettingsUri = 'windowsdefender://network'
    })
  }
} catch {
  $msg = $_.Exception.Message
  $items.Add([PSCustomObject]@{
    id                 = 'firewall'
    name               = 'Firewall do Windows'
    state              = if (Is-AccessDenied $msg) { 'access-denied' } else { 'unavailable' }
    summary            = if (Is-AccessDenied $msg) { 'Permissão insuficiente para consultar os perfis de firewall.' } else { 'Consulta do Firewall do Windows indisponível.' }
    details            = @()
    source             = 'Get-NetFirewallProfile'
    windowsSettingsUri = 'windowsdefender://network'
  })
}

# 5. Protecao do Windows (Microsoft Defender)
try {
  $mp = Get-CimInstance -Namespace 'root\Microsoft\Windows\Defender' -ClassName 'MSFT_MpComputerStatus' -OperationTimeoutSec 8 -ErrorAction Stop | Select-Object -First 1
  if (-not $mp) {
    $items.Add([PSCustomObject]@{
      id                 = 'windows-defender'
      name               = 'Proteção do Windows (Microsoft Defender)'
      state              = 'unavailable'
      summary            = 'Status do Microsoft Defender não retornado.'
      details            = @()
      source             = 'MSFT_MpComputerStatus (CIM)'
      windowsSettingsUri = 'windowsdefender://threat'
    })
  } else {
    $rt = ($mp.RealTimeProtectionEnabled -eq $true)
    $av = ($mp.AntivirusEnabled -eq $true)
    $sig = Clean $mp.AntivirusSignatureVersion
    $items.Add([PSCustomObject]@{
      id                 = 'windows-defender'
      name               = 'Proteção do Windows (Microsoft Defender)'
      state              = if ($rt -and $av) { 'enabled' } else { 'disabled' }
      summary            = if ($rt -and $av) { 'Proteção em tempo real e antivírus ativos.' } else { 'Proteção em tempo real do Defender inativa (pode haver outro antivírus ativo).' }
      details            = @(
        [PSCustomObject]@{ label = 'Proteção em tempo real'; value = if ($rt) { 'Ativa' } else { 'Inativa' } },
        [PSCustomObject]@{ label = 'Assinaturas'; value = if ($sig) { $sig } else { 'Não disponível' } }
      )
      source             = 'MSFT_MpComputerStatus (CIM)'
      windowsSettingsUri = 'windowsdefender://threat'
    })
  }
} catch {
  $msg = $_.Exception.Message
  $items.Add([PSCustomObject]@{
    id                 = 'windows-defender'
    name               = 'Proteção do Windows (Microsoft Defender)'
    state              = if (Is-AccessDenied $msg) { 'access-denied' } else { 'unavailable' }
    summary            = if (Is-AccessDenied $msg) { 'Permissão insuficiente para consultar o status do Microsoft Defender.' } else { 'Consulta do Microsoft Defender indisponível.' }
    details            = @()
    source             = 'MSFT_MpComputerStatus (CIM)'
    windowsSettingsUri = 'windowsdefender://threat'
  })
}

$out = [PSCustomObject]@{
  items = @($items.ToArray())
}
[Console]::Out.Write(($out | ConvertTo-Json -Depth 5 -Compress))
