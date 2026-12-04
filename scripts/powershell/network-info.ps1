# Coleta somente leitura de adaptadores de rede, IPs, gateways e DNS.
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

$adapters = New-Object 'System.Collections.Generic.List[object]'

try {
  $netAdapters = @(Get-NetAdapter -ErrorAction SilentlyContinue)
  foreach ($a in $netAdapters) {
    $ifIndex = $a.ifIndex
    $ipCfg = Get-NetIPConfiguration -InterfaceIndex $ifIndex -ErrorAction SilentlyContinue
    $ipv4 = @()
    $ipv6 = @()
    $gateways = @()
    $dns = @()
    $dhcp = $null

    if ($ipCfg) {
      if ($ipCfg.IPv4Address) {
        $ipv4 = @($ipCfg.IPv4Address | ForEach-Object { [string]$_.IPAddress } | Where-Object { $_ })
      }
      if ($ipCfg.IPv6Address) {
        $ipv6 = @($ipCfg.IPv6Address | ForEach-Object { [string]$_.IPAddress } | Where-Object { $_ })
      }
      if ($ipCfg.IPv4DefaultGateway) {
        $gateways = @($ipCfg.IPv4DefaultGateway | ForEach-Object { [string]$_.NextHop } | Where-Object { $_ })
      }
      if ($ipCfg.DNSServer) {
        $dns = @($ipCfg.DNSServer | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ } | Select-Object -Unique)
      }
    }

    try {
      $ipIf = Get-NetIPInterface -InterfaceIndex $ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($ipIf) {
        $dhcp = ($ipIf.Dhcp -eq 'Enabled')
      }
    } catch {}

    $adapters.Add([PSCustomObject]@{
      name        = [string]$a.Name
      description = [string]$a.InterfaceDescription
      status      = [string]$a.Status
      macAddress  = if ($a.MacAddress) { [string]$a.MacAddress } else { $null }
      linkSpeed   = if ($a.LinkSpeed) { [string]$a.LinkSpeed } else { $null }
      ipv4        = $ipv4
      ipv6        = $ipv6
      gateways    = $gateways
      dnsServers  = $dns
      dhcpEnabled = $dhcp
    })
  }
} catch {}

$result = [PSCustomObject]@{
  hostname = [string]$env:COMPUTERNAME
  adapters = @($adapters.ToArray())
}

$result | ConvertTo-Json -Depth 6 -Compress
