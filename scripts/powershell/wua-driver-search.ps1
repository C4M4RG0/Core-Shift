# CoreShift - Consulta sob demanda de ofertas de drivers no Windows Update Agent (SOMENTE LEITURA)
# Usa a interface COM documentada Microsoft.Update.Session respeitando politicas do Windows.
# Nunca baixa nem instala atualizacoes.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Clean([object]$v) {
  if ($null -eq $v) { return $null }
  $s = ([string]$v).Trim()
  if ($s -eq '') { return $null }
  return $s
}

$offersOut = New-Object System.Collections.Generic.List[object]
$status = 'ok'
$detail = 'Consulta ao Windows Update Agent concluida com sucesso.'

try {
  $session = New-Object -ComObject Microsoft.Update.Session
  $searcher = $session.CreateUpdateSearcher()
  $searcher.Online = $true
  $res = $searcher.Search("IsInstalled=0 and Type='Driver' and IsHidden=0")

  foreach ($u in $res.Updates) {
    $verDate = $null
    if ($u.DriverVerDate) {
      try { $verDate = ([datetime]$u.DriverVerDate).ToUniversalTime().ToString('o') } catch {}
    }

    $offersOut.Add([PSCustomObject]@{
      updateId           = if ($u.Identity) { Clean $u.Identity.UpdateID } else { $null }
      title              = Clean $u.Title
      driverHardwareId   = Clean $u.DriverHardwareID
      driverModel        = Clean $u.DriverModel
      driverManufacturer = Clean $u.DriverManufacturer
      driverClass        = Clean $u.DriverClass
      driverVerDate      = $verDate
      rebootRequired     = [bool]($u.InstallationBehavior -and $u.InstallationBehavior.RebootBehavior -gt 0)
    })
  }

  if ($offersOut.Count -eq 0) {
    $status = 'no-results'
    $detail = 'Windows Update Agent consultado com sucesso: nenhuma oferta de driver pendente encontrada.'
  }
} catch {
  $msg = Clean $_.Exception.Message
  $hresult = if ($_.Exception.HResult) { ('0x{0:X8}' -f $_.Exception.HResult) } else { '' }
  if ($msg -match '0x8024002E|WU_E_WU_DISABLED|disabled|policy|pol[ií]tica|acesso negado|access is denied' -or $hresult -eq '0x8024002E') {
    $status = 'policy-blocked'
    $detail = "Consulta ao Windows Update bloqueada por política do sistema ou serviço desabilitado ($hresult): $msg"
  } else {
    $status = 'unavailable'
    $detail = "Windows Update Agent indisponível no momento ($hresult): $msg"
  }
}

$result = [PSCustomObject]@{
  status = $status
  detail = $detail
  offers = $offersOut
}

$result | ConvertTo-Json -Depth 5 -Compress
