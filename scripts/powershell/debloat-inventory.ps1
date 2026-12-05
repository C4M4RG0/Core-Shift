# Coleta somente leitura de pacotes provisionados, Optional Features e Capabilities (Etapa 2A).
# Nunca executa alterações; quando sem privilégio de Administrador, reporta os escopos inacessíveis sem falhar.

$isAdmin = $false
try {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($id)
  $isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
} catch {
  $isAdmin = $false
}

$provisioned = [System.Collections.ArrayList]::new()
$provisionedAccessible = $false
$provisionedError = $null

$optionalFeatures = [System.Collections.ArrayList]::new()
$optionalFeaturesAccessible = $false
$optionalFeaturesError = $null

$capabilities = [System.Collections.ArrayList]::new()
$capabilitiesAccessible = $false
$capabilitiesError = $null

# 1. Pacotes Appx provisionados (para novos usuários) — exige elevação
if ($isAdmin) {
  try {
    $provList = Get-AppxProvisionedPackage -Online -ErrorAction Stop
    $provisionedAccessible = $true
    foreach ($p in $provList) {
      [void]$provisioned.Add([ordered]@{
        displayName = $p.DisplayName
        packageName = $p.PackageName
        version     = if ($p.Version) { [string]$p.Version } else { $null }
        architecture = if ($p.Architecture) { [string]$p.Architecture } else { $null }
      })
    }
  } catch {
    $provisionedError = $_.Exception.Message
  }
} else {
  $provisionedError = 'Requer execução como Administrador para consultar pacotes provisionados (Get-AppxProvisionedPackage).'
}

# 2. Recursos Opcionais do Windows (Optional Features) — exige elevação
$trackedFeatures = @(
  'WindowsMediaPlayer',
  'MediaPlayback',
  'Internet-Explorer-Optional-amd64',
  'MicrosoftWindowsPowerShellV2Root',
  'MicrosoftWindowsPowerShellV2',
  'Recall'
)

if ($isAdmin) {
  try {
    $featList = Get-WindowsOptionalFeature -Online -ErrorAction Stop
    $optionalFeaturesAccessible = $true
    foreach ($f in $featList) {
      if ($trackedFeatures -contains $f.FeatureName) {
        [void]$optionalFeatures.Add([ordered]@{
          featureName = $f.FeatureName
          state       = [string]$f.State
        })
      }
    }
  } catch {
    $optionalFeaturesError = $_.Exception.Message
  }
} else {
  $optionalFeaturesError = 'Requer execução como Administrador para consultar recursos opcionais (Get-WindowsOptionalFeature).'
}

# 3. Capabilities (Features on Demand) — exige elevação
$trackedCapPrefixes = @(
  'App.StepsRecorder',
  'App.Support.QuickAssist',
  'Microsoft.Windows.WordPad',
  'Microsoft.Windows.MSPaint',
  'Microsoft.Windows.Notepad',
  'Media.WindowsMediaPlayer',
  'Hello.Face',
  'Language.Handwriting',
  'MathRecognizer',
  'Language.Speech',
  'Language.TextToSpeech',
  'Browser.InternetExplorer',
  'OpenSSH.Client',
  'Microsoft.Windows.PowerShell.ISE'
)

if ($isAdmin) {
  try {
    $capList = Get-WindowsCapability -Online -ErrorAction Stop
    $capabilitiesAccessible = $true
    foreach ($c in $capList) {
      $matched = $false
      foreach ($pref in $trackedCapPrefixes) {
        if ($c.Name -like "$pref*") {
          $matched = $true
          break
        }
      }
      if ($matched) {
        [void]$capabilities.Add([ordered]@{
          name  = $c.Name
          state = [string]$c.State
        })
      }
    }
  } catch {
    $capabilitiesError = $_.Exception.Message
  }
} else {
  $capabilitiesError = 'Requer execução como Administrador para consultar capabilities do Windows (Get-WindowsCapability).'
}

@{
  isAdmin                    = $isAdmin
  provisionedAccessible      = $provisionedAccessible
  provisionedError           = $provisionedError
  provisioned                = $provisioned
  optionalFeaturesAccessible = $optionalFeaturesAccessible
  optionalFeaturesError      = $optionalFeaturesError
  optionalFeatures           = $optionalFeatures
  capabilitiesAccessible     = $capabilitiesAccessible
  capabilitiesError          = $capabilitiesError
  capabilities               = $capabilities
} | ConvertTo-Json -Depth 4 -Compress
