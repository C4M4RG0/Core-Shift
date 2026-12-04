# Verificacao somente leitura de assinatura Authenticode de um executavel local.
param(
  [Parameter(Mandatory = $true)]
  [string]$FilePath
)

$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

if (-not (Test-Path -LiteralPath $FilePath -PathType Leaf)) {
  [PSCustomObject]@{
    status        = 'FileNotFound'
    signerSubject = $null
    thumbprint    = $null
  } | ConvertTo-Json -Compress
  exit 0
}

$sig = Get-AuthenticodeSignature -LiteralPath $FilePath -ErrorAction SilentlyContinue
$subject = if ($sig -and $sig.SignerCertificate) { [string]$sig.SignerCertificate.Subject } else { $null }
$thumb = if ($sig -and $sig.SignerCertificate) { [string]$sig.SignerCertificate.Thumbprint } else { $null }
$status = if ($sig) { [string]$sig.Status } else { 'UnknownError' }

[PSCustomObject]@{
  status        = $status
  signerSubject = $subject
  thumbprint    = $thumb
} | ConvertTo-Json -Compress
