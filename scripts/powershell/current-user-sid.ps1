# Consulta somente leitura do SID do usuario que executa o CoreShift (independe do nome e do idioma).
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
[Console]::Out.Write(([PSCustomObject]@{ sid = $sid } | ConvertTo-Json -Compress))
