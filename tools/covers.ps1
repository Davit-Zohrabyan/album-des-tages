# Looks up cover art (iTunes Search API) for list.txt and writes albums.json in chart order.
$ErrorActionPreference = 'Stop'
$enc = New-Object Text.UTF8Encoding($false)
function Get-Norm($s) { ($s.ToLower().Normalize('FormD') -replace '\p{M}','' -replace '\(.*?\)','' -replace '[^a-z0-9 ]','' -replace '^the ','').Trim() }
$out = foreach ($line in [IO.File]::ReadAllLines("$PSScriptRoot\list.txt", $enc)) {
  if (-not $line) { continue }
  $p = $line.Split('|')
  $rank = [int]$p[0]; $artist = $p[2]; $title = $p[3]
  $hit = $null
  $term = [Uri]::EscapeDataString(("$artist $title" -replace '[^\w\s''.&-]',' '))
  try {
    $wc = New-Object Net.WebClient; $wc.Encoding = [Text.Encoding]::UTF8
    $r = ($wc.DownloadString("https://itunes.apple.com/search?term=$term&entity=album&limit=15&country=US") | ConvertFrom-Json).results
    $a = Get-Norm $artist; $t = Get-Norm $title
    $c = @($r | Where-Object { $_.artworkUrl100 -and (Get-Norm $_.artistName).Contains($a.Split(' ')[0]) })
    $hit = $c | Where-Object { (Get-Norm $_.collectionName) -eq $t } | Select-Object -First 1
    if (-not $hit) { $hit = $c | Where-Object { (Get-Norm $_.collectionName).StartsWith($t) } | Select-Object -First 1 }
  } catch { Write-Host "#$rank lookup failed: $($_.Exception.Message)" }
  $cover = ''; if ($p.Count -gt 4) { $cover = $p[4]; $hit = $null }
  if ($hit) { $cover = $hit.artworkUrl100 -replace '100x100bb','600x600bb' }
  Write-Host ("{0,2} {1} -> {2}" -f $rank, $title, $(if ($hit) { "$($hit.artistName) / $($hit.collectionName)" } else { 'MISSING' }))
  [pscustomobject]@{ rank = $rank; year = [int]$p[1]; artist = $artist; title = $title; cover = $cover }
  Start-Sleep -Milliseconds 3200
}
[IO.File]::WriteAllText("$PSScriptRoot\albums.json", (ConvertTo-Json @($out)), $enc)
