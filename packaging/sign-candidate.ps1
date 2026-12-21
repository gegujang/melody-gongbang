# Sign a reviewed copy only. No key import, password handling or upload.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Source,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$SourceSha256,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{40}$')][string]$Thumbprint,
    [Parameter(Mandatory)][uri]$TimestampUrl,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [string]$SignToolPath
)
$ErrorActionPreference = 'Stop'
if (-not $TimestampUrl.IsAbsoluteUri -or $TimestampUrl.Scheme -ne 'https' -or $TimestampUrl.UserInfo) {
    throw 'Use the trusted timestamp provider HTTPS URL'
}
$inputFile = Get-Item -LiteralPath $Source
if ($inputFile.Name -notin @('MelodyGongbang_Setup_x64.exe','start.exe')) { throw 'Unexpected executable' }
if ((Get-FileHash -LiteralPath $inputFile.FullName -Algorithm SHA256).Hash -ne $SourceSha256) { throw 'Source hash mismatch' }
if ((Get-AuthenticodeSignature -LiteralPath $inputFile.FullName).Status -ne 'NotSigned') { throw 'Expected unsigned input' }
$cert = Get-ChildItem -Path Cert:\CurrentUser\My -CodeSigningCert |
    Where-Object { $_.Thumbprint -eq $Thumbprint -and $_.HasPrivateKey }
if (-not $cert -or $cert.NotBefore -gt (Get-Date) -or $cert.NotAfter -le (Get-Date)) {
    throw 'A current code signing certificate with a signing key is required'
}
if (-not $SignToolPath) { $SignToolPath = (Get-Command signtool.exe -CommandType Application).Source }
$tool = Get-AuthenticodeSignature -LiteralPath $SignToolPath
if ($tool.Status -ne 'Valid' -or $tool.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation(,|$)') {
    throw 'Use Microsoft Windows SDK SignTool'
}
if (Test-Path -LiteralPath $OutputDirectory) { throw 'Choose a new output directory' }
$stage = New-Item -ItemType Directory -Path $OutputDirectory
$copy = Join-Path $stage.FullName $inputFile.Name
[IO.File]::Copy($inputFile.FullName, $copy, $false)
if ((Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash -ne $SourceSha256) { throw 'Staging hash mismatch' }
& $SignToolPath sign /s My /sha1 $Thumbprint /fd SHA256 /tr $TimestampUrl.AbsoluteUri /td SHA256 $copy
if ($LASTEXITCODE -ne 0) { throw 'Signing failed. Discard staged copy.' }
& $SignToolPath verify /pa /all /v /tw $copy
if ($LASTEXITCODE -ne 0) { throw 'Signature verification failed' }
$sig = Get-AuthenticodeSignature -LiteralPath $copy
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Thumbprint -ne $Thumbprint -or -not $sig.TimeStamperCertificate) {
    throw 'Invalid publisher or timestamp'
}
[ordered]@{file=$inputFile.Name; unsignedSha256=$SourceSha256; signedSha256=(Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash;
    publisher=$sig.SignerCertificate.Subject; thumbprint=$Thumbprint; timestampSigner=$sig.TimeStamperCertificate.Subject} |
    ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stage.FullName 'verified.json') -Encoding UTF8
