# Verify the final installer without importing certificates or modifying trust.
[CmdletBinding()]
param([string]$ExpectedThumbprint, [switch]$Preview)
$ErrorActionPreference = 'Stop'
$folder = Join-Path $PSScriptRoot '../preview'
$path = Join-Path $folder 'MelodyGongbang_Setup_x64.exe'
$hash = (Get-FileHash -Path $path -Algorithm SHA256).Hash.ToLowerInvariant()
if (-not (Get-Content -Raw (Join-Path $folder 'index.html')).Contains("SHA-256<br>$hash")) {
    throw 'Installer hash differs from published hash'
}
$signature = Get-AuthenticodeSignature -FilePath $path
if ($Preview -and $signature.Status -eq 'NotSigned') {
    Write-Warning 'Unsigned public preview. Commercial release blocked.'
    return
}
if ($signature.Status -ne 'Valid') { throw "Invalid installer signature ($($signature.Status))" }
if (-not $signature.TimeStamperCertificate) { throw 'Missing trusted timestamp' }
if ($ExpectedThumbprint -notmatch '^[A-Fa-f0-9]{40}$' -or $signature.SignerCertificate.Thumbprint -ne $ExpectedThumbprint) {
    throw 'Unrecognized publisher'
}
Write-Output "Verified signature and installer SHA256 $hash"
