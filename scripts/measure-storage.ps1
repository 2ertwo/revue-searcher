#requires -Version 7.0
<#
.SYNOPSIS
    Estimate static WebP storage for the 12 TV episodes and the 2021 film.
.EXAMPLE
    ./scripts/measure-storage.ps1 -SourceRoot 'D:\媒体\少女歌剧' -SaveCsv samples.csv
.EXAMPLE
    ./scripts/measure-storage.ps1 -SourceRoot 'D:\媒体\少女歌剧' -ReadCsv samples.csv
.NOTES
    Uses VCB-Studio ASS files, Windows Microsoft YaHei Bold and ffmpeg with
    drawtext and libwebp. No video or subtitle text is written to the CSV.
    Ep 0..11 means TV 01..12. Ep 12 means the 2021 movie. Sizes are bytes.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $SourceRoot,
    [string] $SaveCsv,
    [string] $ReadCsv,
    [ValidateRange(0,1000)] [double] $SiteMB = 5
)
$ErrorActionPreference = 'Stop'
if ($SaveCsv -and $ReadCsv) { throw 'Use either -ReadCsv or -SaveCsv.' }
if ($SaveCsv -and (Test-Path -LiteralPath $SaveCsv)) { throw 'Select a new output CSV path.' }
if (!$ReadCsv) {
    $null = Get-Command ffmpeg -CommandType Application
    if (!(Test-Path -LiteralPath 'C:\Windows\Fonts\msyhbd.ttc')) { throw 'Missing Microsoft YaHei Bold.' }
}
$invariant = [cultureinfo]::InvariantCulture
$vcb = Join-Path $SourceRoot '[VCB-Studio] Shoujo Kageki Revue Starlight'
$tv = Join-Path $vcb '[DMG&MH&VCB-Studio] Shoujo Kageki Revue Starlight [Ma10p_1080p]'
$mov = Join-Path $vcb '[VCB-Studio] Gekijouban Shoujo Kageki Revue Starlight [Ma10p_1080p]'
$ass = @(Get-ChildItem -LiteralPath $tv -File -Filter '*.sc.ass' |
    Where-Object Name -Match '\[(0[1-9]|1[0-2])\]' | Sort-Object Name)
$ass += @(Get-ChildItem -LiteralPath $mov -File -Filter '*.ass' |
    Where-Object Name -Match 'x265_flac\]\.ass$')
if ($ass.Count -ne 13) { throw "Expected 13 ASS files, found $($ass.Count)." }
$movies = foreach ($idx in 0..12) {
    $sub = $ass[$idx]
    if ($idx -lt 12 -and !$sub.Name.Contains(('[{0:00}]' -f ($idx + 1)))) {
        throw "Missing episode $($idx + 1)"
    }
    $path = $sub.FullName -replace '(\.sc)?\.ass$', '.mkv'
    if (!$ReadCsv -and !(Test-Path -LiteralPath $path)) { throw "Missing $path" }
    $path
}

# Ignore alternate languages, animated effects, and credits.
$rows = foreach ($idx in 0..12) {
    foreach ($e in [IO.File]::ReadAllLines($ass[$idx].FullName) -match '^Dialogue:') {
        $f = $e -split ',',10
        $kind = if ($f[3] -match '^(Default|默认底部)$') { 'dialog' }
            elseif ($f[3] -match '^(o-chs\d*|ED|OP-chs\d*|.*中文歌词.*)$') { 'music' }
            elseif ($f[3] -match '^(Default2|默认(顶部|左上|右上|右下|左下|中间))$') { 'extra' }
            else { continue }
        $begin = [timespan]::Parse($f[1], $invariant).TotalSeconds
        $end = [timespan]::Parse($f[2], $invariant).TotalSeconds
        [PSCustomObject]@{
            Ep = $idx
            Mid = [math]::Round(($begin + $end) / 2, 3)
            Kind = $kind
            Txt = ($f[9] -replace '\{[^}]*\}', '' -replace '\\[Nnh]', ' ').Trim()
        }
    }
}

function Measure-RevueFrame ($row) {
    $line = $row.Txt -replace '[^\p{L}\p{N} ，。！？…、·「」《》—～]', ''
    $mid = $row.Mid.ToString($invariant)
    $filter = "[0:v:0]format=yuv420p,drawtext=fontfile='C\:/Windows/Fonts/msyhbd.ttc':" +
        "text='$line':fontsize=58:fontcolor=white:borderw=3:bordercolor=black:" +
        "x=(w-text_w)/2:y=h-text_h-36,split=3[s][m][l];" +
        "[s]scale=480:-2:flags=lanczos[thumb];" +
        "[m]scale=1280:-2:flags=lanczos,split=2[normal][fine];[l]split=2[hd][hd2]"
    $options = @(
        '-hide_banner','-v','error','-nostdin','-threads','5','-ss',$mid,'-t','0.08',
        '-i',$movies[$row.Ep],'-filter_complex_threads','3','-filter_complex',$filter,
        '-map','[thumb]','-map','[normal]','-map','[fine]','-map','[hd]','-map','[hd2]',
        '-frames:v:0','1','-frames:v:1','1','-frames:v:2','1','-frames:v:3','1','-frames:v:4','1',
        '-c:v','libwebp','-compression_level','4','-quality:v:0','75','-quality:v:1','82',
        '-quality:v:2','90','-quality:v:3','82','-quality:v:4','90','-f','framecrc','-'
    )
    $result = ffmpeg @options
    if ($LASTEXITCODE) { throw "FFmpeg failed at $($row.Ep) / $mid" }
    $sizes = @($result -match '^\d+,' | Sort-Object | ForEach-Object { [int](($_ -split ',')[4]) })
    if ($sizes.Count -ne 5) { throw "Incomplete frame at $($row.Ep) / $mid" }
    [PSCustomObject]@{
        Ep=$row.Ep; Kind=$row.Kind; Time=$mid; Thumb=$sizes[0]; W1280Q82=$sizes[1]
        W1280Q90=$sizes[2]; W1920Q82=$sizes[3]; W1920Q90=$sizes[4]
    }
}

# Stratified sampling by time-ordered cue rank. Weight each title by its own cue count.
$rand = [Random]::new(104)
$counts = @{}
$plan = foreach ($i in 0..12) {
    $episode = @($rows | Where-Object Ep -EQ $i)
    $pick = foreach ($kind in 'dialog','music') {
        $src = @($episode | Where-Object Kind -EQ $kind | Sort-Object Mid)
        if ($kind -eq 'dialog') {
            $src = @($src | Group-Object Mid | ForEach-Object {
                $r = $_.Group[0]
                if ($_.Count -gt 1) { $r.Txt = $_.Group.Txt -join '  ' }
                $r
            })
            $n = if ($i -eq 12) { 64 } else { 13 }
        } else {
            $n = if ($i -eq 12) { 12 } else { 2 }
        }
        if ($src.Count -lt $n) { throw "Not enough $kind rows for $i" }
        $counts["$i/$kind"] = $src.Count
        for ($k=0; $k -lt $n; $k++) {
            $src[[int][math]::Floor(($k + $rand.NextDouble()) * $src.Count / $n)]
        }
    }
    $pick | Sort-Object Mid
}

$profiles = 'W1280Q82','W1280Q90','W1920Q82','W1920Q90'
if ($ReadCsv) {
    $samples = @(Import-Csv -LiteralPath $ReadCsv)
    if ($samples.Count -ne $plan.Count) { throw 'Unexpected sample count.' }
    for ($k=0; $k -lt $plan.Count; $k++) {
        $p = $plan[$k]
        $s = $samples[$k]
        if ($p.Ep -ne $s.Ep -or $p.Kind -ne $s.Kind -or $p.Mid.ToString($invariant) -ne $s.Time) {
            throw "CSV mismatch at index $k"
        }
        foreach ($field in @('Thumb') + $profiles) {
            if ([int]$s.$field -le 0) { throw "Invalid size in $field at index $k" }
        }
    }
} else {
    $samples = @(for ($k=0; $k -lt $plan.Count; $k++) {
        Write-Progress -Activity 'Sampling WebP sizes' -Status "$k / $($plan.Count)" -PercentComplete (100*$k/$plan.Count)
        Measure-RevueFrame $plan[$k]
    })
    Write-Progress -Activity 'Sampling WebP sizes' -Completed
    if ($SaveCsv) { $samples | Export-Csv -LiteralPath $SaveCsv -NoTypeInformation -NoClobber }
}

$groups = $samples | Group-Object { "$($_.Ep)/$($_.Kind)" }
foreach ($profile in $profiles) {
    $main = $thumb = $music = $frames = 0
    foreach ($group in $groups) {
        $n = $counts[$group.Name]
        $imageSize = ($group.Group | Measure-Object -Property $profile -Average).Average * $n
        $thumbSize = ($group.Group | Measure-Object -Property Thumb -Average).Average * $n
        if ($group.Group[0].Kind -eq 'dialog') {
            $main += $imageSize
            $thumb += $thumbSize
            $frames += $n
        } else { $music += $imageSize + $thumbSize }
    }
    [PSCustomObject]@{
        Profile = $profile
        Frames = $frames
        ImagesMB = [math]::Round($main / 1e6, 1)
        ThumbMB = [math]::Round($thumb / 1e6, 1)
        SiteTotalMB = [math]::Round(($main + $thumb) / 1e6 + $SiteMB, 1)
        OptionalMusicExtraMB = [math]::Round($music / 1e6, 1)
    }
}
