# Shuffles albums.json once and writes one encrypted entry per day to data.js.
# Never prints the order. Refuses to overwrite an existing data.js.
param([string]$Out = "$PSScriptRoot\..\data.js")
$ErrorActionPreference = 'Stop'
$Out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out)
if (Test-Path $Out) { throw "$Out already exists. A new shuffle would change the order for everybody. Aborted." }

$enc = New-Object Text.UTF8Encoding($false)
$start = [datetime]'2027-01-01'
$salt = 'album-des-tages-2027'
$iterations = 20000
$size = 511   # payloads are padded to this, so length reveals nothing

$albums = @([IO.File]::ReadAllText("$PSScriptRoot\albums.json", $enc) | ConvertFrom-Json | ForEach-Object { $_ })
if ($albums.Count -ne 50) { throw "Expected 50 albums, got $($albums.Count)" }

$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
function Get-RandomBelow([int]$n) {
  $b = New-Object byte[] 4
  $limit = [uint32]::MaxValue - ([uint32]::MaxValue % $n)
  do { $rng.GetBytes($b); $v = [BitConverter]::ToUInt32($b, 0) } while ($v -ge $limit)
  [int]($v % $n)
}
function Get-DayKey([int]$i) {
  $date = $start.AddDays($i).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
  $kdf = New-Object Security.Cryptography.Rfc2898DeriveBytes($date, $enc.GetBytes($salt), $iterations, [Security.Cryptography.HashAlgorithmName]::SHA256)
  ,$kdf.GetBytes(32)
}

$order = @(0..49)
for ($i = 49; $i -gt 0; $i--) { $j = Get-RandomBelow ($i + 1); $t = $order[$i]; $order[$i] = $order[$j]; $order[$j] = $t }

$aes = [Security.Cryptography.Aes]::Create()   # CBC, PKCS7
$days = for ($i = 0; $i -lt 50; $i++) {
  $plain = $enc.GetBytes((ConvertTo-Json -Compress $albums[$order[$i]]))
  if ($plain.Length -gt $size) { throw 'Payload too long' }
  $buf = New-Object byte[] $size
  for ($k = 0; $k -lt $size; $k++) { $buf[$k] = 32 }
  [Array]::Copy($plain, $buf, $plain.Length)
  $aes.Key = Get-DayKey $i; $aes.GenerateIV()
  $c = $aes.CreateEncryptor().TransformFinalBlock($buf, 0, $size)
  [Convert]::ToBase64String([byte[]]($aes.IV + $c))
}

# Verify by decrypting everything again; report only totals.
$known = @{}; foreach ($a in $albums) { $known["$($a.rank)|$($a.artist)|$($a.title)"] = 1 }
$seen = @{}; $missing = 0
for ($i = 0; $i -lt 50; $i++) {
  $raw = [Convert]::FromBase64String($days[$i])
  $aes.Key = Get-DayKey $i; $aes.IV = [byte[]]$raw[0..15]
  $x = $enc.GetString($aes.CreateDecryptor().TransformFinalBlock($raw, 16, $raw.Length - 16)) | ConvertFrom-Json
  $id = "$($x.rank)|$($x.artist)|$($x.title)"
  if (-not $known[$id]) { throw 'Verification failed: unknown album' }
  $seen[$id] = 1; if (-not $x.cover) { $missing++ }
}
if ($seen.Count -ne 50) { throw 'Verification failed: duplicates' }

$js = "// Generated once by tools/build.ps1. Do not regenerate.`nconst DATA = {`n  salt: '$salt',`n  iterations: $iterations,`n  days: [`n" + (($days | ForEach-Object { "    '$_'" }) -join ",`n") + "`n  ]`n};`n"
[IO.File]::WriteAllText($Out, $js, $enc)
Write-Host "OK: 50 different albums, all match the list, covers missing: $missing"
