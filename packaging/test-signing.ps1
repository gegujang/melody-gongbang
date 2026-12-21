$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'sign-candidate.ps1'
$source = Join-Path $PSScriptRoot '../preview/MelodyGongbang_Setup_x64.exe'
$hash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
$stage = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
$opts = @{Source=$source;SourceSha256=('0'*64);Thumbprint=('0'*40);TimestampUrl='https://example.invalid';OutputDirectory=$stage}
function Assert-SigningBlocked([string]$Expected) {
    try { & $script @opts } catch {
        if ($_.Exception.Message -ne $Expected) { throw }
        return
    }
    throw 'Unexpected signing success'
}
Assert-SigningBlocked 'Source hash mismatch'
$opts.SourceSha256=$hash
$opts.TimestampUrl='http://example.invalid'
Assert-SigningBlocked 'Use the trusted timestamp provider HTTPS URL'
$opts.TimestampUrl='https://example.invalid'
Assert-SigningBlocked 'A current code signing certificate with a signing key is required'
if (Test-Path -LiteralPath $stage) { throw 'Unexpected output created' }
if ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $hash) { throw 'Original modified' }
$blocked=$false
try { & (Join-Path $PSScriptRoot 'check-signature.ps1') -ExpectedThumbprint $opts.Thumbprint }
catch { if ($_.Exception.Message -notlike 'Invalid installer signature (NotSigned)*') { throw }; $blocked=$true }
if (-not $blocked) { throw 'Unsigned release was accepted' }
Write-Output 'PASS: blocked wrong hash, insecure timestamp, missing certificate and unsigned release'
