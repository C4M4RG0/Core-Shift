# Consulta somente leitura de existencia no Registro via .NET (independe do idioma do Windows).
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
try {
  $root = if ($Hive -eq 'HKLM') { [Microsoft.Win32.Registry]::LocalMachine } else { [Microsoft.Win32.Registry]::CurrentUser }
  $k = $root.OpenSubKey($Key, $false)
  if ($null -eq $k) {
    $status = 'NOT_FOUND'
  } else {
    try {
      $found = $KeyOnly -or ($k.GetValueNames() -contains $Name)
      $status = if ($found) { 'EXISTS' } else { 'NOT_FOUND' }
    } finally { $k.Close() }
  }
} catch {
  $e = $_.Exception.GetBaseException()
  if ($e -is [System.Security.SecurityException] -or $e -is [System.UnauthorizedAccessException]) { $status = 'ACCESS_DENIED' }
}
[Console]::Out.Write(([PSCustomObject]@{ status = $status } | ConvertTo-Json -Compress))
