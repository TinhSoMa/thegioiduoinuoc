[CmdletBinding()]
param(
    [string]$BaseApk = 'apk/TheGioiNuocSinhTon_1.2.4_QOL_universal_longterm.apk',
    [string]$OutputApk,
    [string]$ToolsDir = 'apk/.local-build-tools/android-37.0',
    [Parameter(Mandatory = $true)]
    [string]$KeyStorePath,
    [string]$KeyAlias = 'qol',
    [string]$PasswordFile,
    [string]$KeyPasswordFile
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path

function Resolve-RepoPath([string]$Path) {
    if ([IO.Path]::IsPathRooted($Path)) { return $Path }
    return Join-Path $repoRoot $Path
}

function Get-Sha256FromStream([IO.Stream]$Stream) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [Convert]::ToHexString($sha.ComputeHash($Stream)) }
    finally { $sha.Dispose() }
}

function Convert-SecureStringToPlainText([Security.SecureString]$Value) {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

function Read-ProtectedPassword([string]$Path) {
    $ciphertext = Get-Content -LiteralPath $Path -Raw
    return ConvertTo-SecureString -String $ciphertext
}

$basePath = (Resolve-Path -LiteralPath (Resolve-RepoPath $BaseApk)).Path
$keyPath = (Resolve-Path -LiteralPath $KeyStorePath).Path
$toolsPath = (Resolve-Path -LiteralPath (Resolve-RepoPath $ToolsDir)).Path
$zipalign = Join-Path $toolsPath 'zipalign.exe'
$apksigner = Join-Path $toolsPath 'apksigner.bat'
$stockIndexPath = Join-Path $repoRoot 'reverse/1.2.4/extracted/assets/assets/main/index.js'
$qolRoot = Join-Path $repoRoot 'reverse/1.2.4/qol'

foreach ($required in @($zipalign, $apksigner, $stockIndexPath)) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) {
        throw "Required file not found: $required"
    }
}

if (-not $OutputApk) {
    $OutputApk = 'apk/TheGioiNuocSinhTon_1.2.4_QOL_universal_{0}.apk' -f (Get-Date -Format 'yyyyMMdd_HHmmss')
}
$outputPath = Resolve-RepoPath $OutputApk
$outputDirectory = Split-Path -Parent $outputPath
if (-not (Test-Path -LiteralPath $outputDirectory -PathType Container)) {
    throw "Output directory not found: $outputDirectory"
}
if (Test-Path -LiteralPath $outputPath) {
    throw "Output already exists; choose a new -OutputApk path: $outputPath"
}

$sourceEntries = @(
    [pscustomobject]@{ Entry = 'assets/application.js'; Source = (Join-Path $qolRoot 'qol_application.js') },
    [pscustomobject]@{ Entry = 'assets/qol_production.js'; Source = (Join-Path $qolRoot 'qol_production.js') },
    [pscustomobject]@{ Entry = 'assets/qol_dualcombine.js'; Source = (Join-Path $qolRoot 'qol_dualcombine.js') },
    [pscustomobject]@{ Entry = 'assets/qol_citywar.js'; Source = (Join-Path $qolRoot 'qol_citywar.js') },
    [pscustomobject]@{ Entry = 'assets/qol_pirate.js'; Source = (Join-Path $qolRoot 'qol_pirate.js') },
    [pscustomobject]@{ Entry = 'assets/qol_radar.js'; Source = (Join-Path $qolRoot 'qol_radar.js') }
)
foreach ($item in $sourceEntries) {
    if (-not (Test-Path -LiteralPath $item.Source -PathType Leaf)) {
        throw "QoL source not found: $($item.Source)"
    }
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$expectedIndexHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $stockIndexPath).Hash
$baseZip = [IO.Compression.ZipFile]::OpenRead($basePath)
try {
    $indexEntries = @($baseZip.Entries | Where-Object FullName -CEQ 'assets/assets/main/index.js')
    if ($indexEntries.Count -ne 1) { throw 'Base APK must contain exactly one assets/assets/main/index.js.' }
    $indexStream = $indexEntries[0].Open()
    try { $baseIndexHash = Get-Sha256FromStream $indexStream }
    finally { $indexStream.Dispose() }
    if ($baseIndexHash -ne $expectedIndexHash) {
        throw 'Base APK main/index.js differs from the verified stock file in reverse/1.2.4/extracted.'
    }
    foreach ($manifestName in @('assets/project.manifest', 'assets/version.manifest')) {
        $manifestEntry = $baseZip.GetEntry($manifestName)
        if (-not $manifestEntry) { throw "Base APK is missing $manifestName." }
        $manifestStream = $manifestEntry.Open()
        $reader = [IO.StreamReader]::new($manifestStream)
        try { $manifest = $reader.ReadToEnd() | ConvertFrom-Json }
        finally { $reader.Dispose() }
        if ($manifest.assets -and ($manifest.assets.PSObject.Properties.Name -contains 'application.js')) {
            throw "$manifestName manages application.js; this packaging method would be overwritten by hot-update."
        }
    }
}
finally { $baseZip.Dispose() }

if ($PasswordFile) {
    $storePasswordSecure = Read-ProtectedPassword (Resolve-Path -LiteralPath $PasswordFile).Path
}
else {
    $storePasswordSecure = Read-Host 'Keystore password' -AsSecureString
}
if ($KeyPasswordFile) {
    $keyPasswordSecure = Read-ProtectedPassword (Resolve-Path -LiteralPath $KeyPasswordFile).Path
}
elseif ($PasswordFile) {
    $keyPasswordSecure = $storePasswordSecure
}
else {
    $keyPasswordSecure = Read-Host 'Private key password' -AsSecureString
}

$storePassword = Convert-SecureStringToPlainText $storePasswordSecure
$keyPassword = Convert-SecureStringToPlainText $keyPasswordSecure
[Environment]::SetEnvironmentVariable('QOL_APK_STOREPASS', $storePassword, 'Process')
[Environment]::SetEnvironmentVariable('QOL_APK_KEYPASS', $keyPassword, 'Process')

$tempDirectory = Join-Path $outputDirectory ('.qol-build-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempDirectory | Out-Null
$unsignedPath = Join-Path $tempDirectory 'unsigned.apk'
$alignedPath = Join-Path $tempDirectory 'aligned.apk'
$signedPath = Join-Path $tempDirectory 'signed.apk'
$published = $false

try {
    Copy-Item -LiteralPath $basePath -Destination $unsignedPath
    $archive = [IO.Compression.ZipFile]::Open($unsignedPath, [IO.Compression.ZipArchiveMode]::Update)
    try {
        foreach ($item in $sourceEntries) {
            $oldEntries = @($archive.Entries | Where-Object FullName -CEQ $item.Entry)
            foreach ($oldEntry in $oldEntries) { $oldEntry.Delete() }
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive,
                $item.Source,
                $item.Entry,
                [IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    }
    finally { $archive.Dispose() }

    & $zipalign -p -f 4 $unsignedPath $alignedPath
    if ($LASTEXITCODE -ne 0) { throw 'zipalign failed.' }

    & $apksigner sign `
        --ks $keyPath `
        --ks-key-alias $KeyAlias `
        --ks-pass env:QOL_APK_STOREPASS `
        --key-pass env:QOL_APK_KEYPASS `
        --out $signedPath `
        $alignedPath
    if ($LASTEXITCODE -ne 0) { throw 'apksigner sign failed.' }

    & $apksigner verify --verbose --print-certs $signedPath
    if ($LASTEXITCODE -ne 0) { throw 'apksigner verification failed.' }
    & $zipalign -c -p 4 $signedPath
    if ($LASTEXITCODE -ne 0) { throw 'Final APK zipalign verification failed.' }

    $signedZip = [IO.Compression.ZipFile]::OpenRead($signedPath)
    try {
        foreach ($item in $sourceEntries) {
            $entry = $signedZip.GetEntry($item.Entry)
            if (-not $entry) { throw "Signed APK is missing $($item.Entry)." }
            $entryStream = $entry.Open()
            try { $actualHash = Get-Sha256FromStream $entryStream }
            finally { $entryStream.Dispose() }
            $expectedHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $item.Source).Hash
            if ($actualHash -ne $expectedHash) { throw "Signed APK entry differs from source: $($item.Entry)" }
        }
    }
    finally { $signedZip.Dispose() }

    Move-Item -LiteralPath $signedPath -Destination $outputPath
    $published = $true
    Get-FileHash -Algorithm SHA256 -LiteralPath $outputPath
    Get-Item -LiteralPath $outputPath | Select-Object FullName, Length
}
finally {
    [Environment]::SetEnvironmentVariable('QOL_APK_STOREPASS', $null, 'Process')
    [Environment]::SetEnvironmentVariable('QOL_APK_KEYPASS', $null, 'Process')
    if (Test-Path -LiteralPath $tempDirectory) {
        if ((Resolve-Path -LiteralPath $tempDirectory).Path.StartsWith($outputDirectory, [StringComparison]::OrdinalIgnoreCase)) {
            Remove-Item -LiteralPath $tempDirectory -Recurse -Force
        }
    }
    if (-not $published -and (Test-Path -LiteralPath $outputPath)) {
        throw "Build did not publish a verified APK; inspect output path: $outputPath"
    }
}
