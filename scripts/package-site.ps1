#requires -Version 7.0
<#
.SYNOPSIS
    Create and verify a portable site ZIP from a completed production build.
#>
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    node scripts/check-pages.mjs
    if ($LASTEXITCODE) { throw 'Site validation failed. Run npm run check:pages first.' }
    $source = (Resolve-Path -LiteralPath 'dist').Path
    $target = New-Item -ItemType Directory -Path 'release' -Force
    $fileName = 'revue-searcher.zip'
    $archive = Join-Path $target.FullName $fileName
    $temp = Join-Path $target.FullName ('revue-searcher-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    # Recompressing WebP and WOFF2 makes some .NET ZIP files larger.
    $output = [IO.Compression.ZipFile]::Open($temp, [IO.Compression.ZipArchiveMode]::Create)
    $expected = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
    try {
        foreach ($path in [IO.Directory]::EnumerateFiles($source, '*', [IO.SearchOption]::AllDirectories)) {
            $name = [IO.Path]::GetRelativePath($source,$path).Replace('\','/')
            $null = $expected.Add($name)
            $level = if ($name -match '\.(webp|woff2)$') {
                [IO.Compression.CompressionLevel]::NoCompression
            } else {
                [IO.Compression.CompressionLevel]::Optimal
            }
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($output,$path,$name,$level)
        }
    } finally {
        $output.Dispose()
    }
    $zip = [System.IO.Compression.ZipFile]::OpenRead($temp)
    try {
        if (!$zip.GetEntry('index.html')) { throw 'Missing index.html in the archive root' }
        foreach ($entry in $zip.Entries) {
            if (!$expected.Remove($entry.FullName)) { throw "Unexpected ZIP entry $($entry.FullName)" }
            $actualFile = [System.IO.FileInfo]::new([IO.Path]::Combine($source, $entry.FullName))
            if ($entry.Length -ne $actualFile.Length) { throw "Truncated entry $($entry.FullName)" }
        }
        if ($expected.Count) { throw "Missing $($expected.Count) files" }
        Write-Output "Verified $($zip.Entries.Count) entries"
    } finally {
        $zip.Dispose()
    }
    [System.IO.File]::Move($temp,$archive,$true)
    $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant()
    "$digest  $fileName" | Set-Content -LiteralPath ($archive + '.sha256') -Encoding ascii
    Write-Output "$archive ($([Math]::Round((Get-Item -LiteralPath $archive).Length / 1MB,2)) MiB)"
} finally {
    Pop-Location
}
