# Coleta somente leitura rapida de adaptadores de rede, IPs, gateways e DNS via .NET.
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

$adapters = New-Object 'System.Collections.Generic.List[object]'

try {
  $nics = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
  foreach ($nic in $nics) {
    if ($nic.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Loopback) { continue }
    $props = $nic.GetIPProperties()
    $ipv4 = @()
    $ipv6 = @()
    $gateways = @()
    $dns = @()
    $dhcp = $null

    if ($props) {
      $ipv4 = @($props.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork } | ForEach-Object { $_.Address.IPAddressToString })
      $ipv6 = @($props.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetworkV6 } | ForEach-Object { $_.Address.IPAddressToString })
      $gateways = @($props.GatewayAddresses | Where-Object { $_.Address } | ForEach-Object { $_.Address.IPAddressToString } | Select-Object -Unique)
      $dns = @($props.DnsAddresses | ForEach-Object { $_.IPAddressToString } | Select-Object -Unique)
      try {
        $v4Props = $props.GetIPv4Properties()
        if ($v4Props) { $dhcp = [bool]$v4Props.IsDhcpEnabled }
      } catch {}
    }

    $macBytes = $nic.GetPhysicalAddress().GetAddressBytes()
    $mac = if ($macBytes -and $macBytes.Length -gt 0) { ($macBytes | ForEach-Object { $_.ToString('X2') }) -join '-' } else { $null }
    $speedMbps = if ($nic.Speed -gt 0) { "$([math]::Round($nic.Speed / 1000000)) Mbps" } else { $null }

    $adapters.Add([PSCustomObject]@{
      name        = [string]$nic.Name
      description = [string]$nic.Description
      status      = [string]$nic.OperationalStatus
      macAddress  = $mac
      linkSpeed   = $speedMbps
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
