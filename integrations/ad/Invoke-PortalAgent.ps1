#Requires -Version 5.1
#Requires -Modules ActiveDirectory
[CmdletBinding()]
param([Parameter(Mandatory = $true)][string]$ConfigPath, [switch]$Once)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
$portal = [Uri]$config.PortalUrl
if ($portal.Scheme -ne 'https' -and -not $portal.IsLoopback) { throw 'HTTPS is required.' }
if ([string]::IsNullOrWhiteSpace($config.Server) -or [string]::IsNullOrWhiteSpace($config.BaseOU)) { throw 'Server and BaseOU are required.' }
$token = [Environment]::GetEnvironmentVariable('PORTAL_AD_AGENT_TOKEN')
if ([string]::IsNullOrEmpty($token) -or $token.Length -lt 32) { throw 'Set PORTAL_AD_AGENT_TOKEN securely for this service account.' }
$headers = @{ Authorization = "Bearer $token" }
$base = $config.PortalUrl.TrimEnd('/')
$stateDirectory = $config.StateDirectory
if (-not (Test-Path -LiteralPath $stateDirectory)) { New-Item -ItemType Directory -Path $stateDirectory | Out-Null }
$acl = Get-Acl -LiteralPath $stateDirectory
$acl.SetAccessRuleProtection($true, $false)
foreach ($identity in @([Security.Principal.WindowsIdentity]::GetCurrent().Name, 'NT AUTHORITY\SYSTEM', 'BUILTIN\Administrators')) {
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
}
Set-Acl -LiteralPath $stateDirectory -AclObject $acl
function Invoke-Portal([string]$Path, $Body) {
  Invoke-RestMethod -Method Post -Uri "$base$Path" -Headers $headers -ContentType 'application/json' -Body ($Body | ConvertTo-Json -Depth 8) -TimeoutSec 45
}
function Escape-Ldap([string]$Value) {
  $Value.Replace('\', '\5c').Replace('*', '\2a').Replace('(', '\28').Replace(')', '\29').Replace([string][char]0, '\00')
}
function Send-Receipts {
  foreach ($file in Get-ChildItem -LiteralPath $stateDirectory -Filter '*.pending.json') {
    $id = $file.Name.Replace('.pending.json', '')
    if ($id -notmatch '^[0-9a-f-]{36}$') { continue }
    $receipt = Get-Content -LiteralPath $file.FullName -Raw | ConvertFrom-Json
    Invoke-Portal "/api/integrations/ad/jobs/$id/result" $receipt | Out-Null
    Move-Item -LiteralPath $file.FullName -Destination (Join-Path $stateDirectory "$id.sent.json")
  }
}
do {
  try {
    Send-Receipts
    $response = Invoke-Portal '/api/integrations/ad/claim' @{}
    if ($null -ne $response.job) {
      $job = $response.job
      if ($job.id -notmatch '^[0-9a-f-]{36}$') { throw 'Invalid job identifier.' }
      $receiptPath = Join-Path $stateDirectory "$($job.id).pending.json"
      if (Test-Path -LiteralPath $receiptPath) {
        $result = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json
      } else {
        $result = @{ claimToken = $job.claimToken; success = $false; changed = $false; summary = ''; reference = "AD-job:$($job.id)" }
        try {
          $email = [string]$job.email
          if ($email -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { throw 'Invalid user principal name.' }
          $filter = '(userPrincipalName=' + (Escape-Ldap $email) + ')'
          $users = @(Get-ADUser -LDAPFilter $filter -Server $config.Server -SearchBase $config.BaseOU -Properties UserPrincipalName)
          if ($job.operation -eq 'create') {
            if ($users.Count -ne 0) { throw 'Account already exists in managed OU; reconcile it before retrying.' }
            $sam = ($email.Split('@')[0] -replace '[^a-zA-Z0-9._-]', '')
            if ($sam.Length -gt 20) { $sam = $sam.Substring(0, 20) }
            if ($sam.Length -eq 0) { throw 'Cannot derive a valid sAMAccountName.' }
            $parameters = @{ Name = [string]$job.displayName; DisplayName = [string]$job.displayName; SamAccountName = $sam; UserPrincipalName = $email; EmailAddress = $email; Path = $config.BaseOU; Server = $config.Server; Enabled = $false; PassThru = $true }
            $created = New-ADUser @parameters
            $verified = Get-ADUser -Identity $created.ObjectGUID -Server $config.Server
            $result.summary = "Created disabled AD account; GUID=$($verified.ObjectGUID). Password activation and group membership require a separate approved operation."
            $result.reference = "AD:$($verified.ObjectGUID)"
            $result.changed = $true
          } elseif ($job.operation -eq 'delete') {
            if ($config.AllowDelete -ne $true) { throw 'Deletion is disabled in agent configuration.' }
            if ($users.Count -gt 1) { throw 'Ambiguous account match.' }
            if ($users.Count -eq 1) {
              $guid = $users[0].ObjectGUID
              Remove-ADUser -Identity $guid -Server $config.Server -Confirm:$false
              $remaining = @(Get-ADUser -LDAPFilter $filter -Server $config.Server -SearchBase $config.BaseOU)
              if ($remaining.Count -ne 0) { throw 'Account still exists after deletion.' }
              $result.summary = "Deleted AD account from configured managed OU; GUID=$guid; absence verified."
              $result.reference = "AD:$guid"
              $result.changed = $true
            } else {
              $result.summary = 'AD account is already absent from configured managed OU; no deletion performed.'
            }
          } else { throw 'Unsupported operation.' }
          $result.success = $true
        } catch {
          $result.summary = "AD operation failed: $($_.Exception.Message)"
        }
        $result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $receiptPath -Encoding UTF8
      }
      Send-Receipts
    }
  } catch {
    # Receipts are retained so a network failure does not repeat an AD mutation.
    Write-Warning 'Agent cycle failed. Inspect the protected receipt and portal audit; no automatic job replay.'
  }
  if (-not $Once) { Start-Sleep -Seconds ([Math]::Max(5, [int]$config.PollSeconds)) }
} while (-not $Once)
