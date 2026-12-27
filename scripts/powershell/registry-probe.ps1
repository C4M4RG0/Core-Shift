# Consulta somente leitura de existencia, tipo e dados no Registro via .NET (independe do idioma do Windows).
# KeyOnly verifica apenas a chave; caso contrario, verifica o valor Name dentro dela.
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('HKLM', 'HKCU')]
  [string]$Hive,
  [Parameter(Mandatory = $true)]
  [string]$Key,
  [string]$Name = '',
  [bool]$KeyOnly = $false
)

$status = 'UNKNOWN'
$type = $null
$value = $null
try {
  $root = if ($Hive -eq 'HKLM') { [Microsoft.Win32.Registry]::LocalMachine } else { [Microsoft.Win32.Registry]::CurrentUser }
  $k = $root.OpenSubKey($Key, $false)
  if ($null -eq $k) {
    $status = 'NOT_FOUND'
  } else {
    try {
      $found = $KeyOnly -or ($k.GetValueNames() -contains $Name)
      $status = if ($found) { 'EXISTS' } else { 'NOT_FOUND' }
      if ($found -and -not $KeyOnly) {
        # Outros tipos (binario, lista) ficam sem dados: quem chama trata como leitura nao segura
        $raw = $k.GetValue($Name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        switch ([string]$k.GetValueKind($Name)) {
          'String' { $type = 'REG_SZ'; $value = [string]$raw }
          'ExpandString' { $type = 'REG_EXPAND_SZ'; $value = [string]$raw }
          'DWord' { $type = 'REG_DWORD'; $value = [BitConverter]::ToUInt32([BitConverter]::GetBytes([int]$raw), 0) }
          'QWord' { $type = 'REG_QWORD'; $value = [BitConverter]::ToUInt64([BitConverter]::GetBytes([long]$raw), 0) }
        }
      }
    } finally { $k.Close() }
  }
} catch {
  $e = $_.Exception.GetBaseException()
  if ($e -is [System.Security.SecurityException] -or $e -is [System.UnauthorizedAccessException]) { $status = 'ACCESS_DENIED' }
}
[Console]::Out.Write(([PSCustomObject]@{ status = $status; type = $type; value = $value } | ConvertTo-Json -Compress))
