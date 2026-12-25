Add-Type -AssemblyName System.Drawing
foreach ($s in 180, 192, 512) {
  $b = New-Object Drawing.Bitmap $s, $s
  $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'
  $g.Clear([Drawing.ColorTranslator]::FromHtml('#f5ecd9'))
  foreach ($c in @(0.39, '#12211d'), @(0.33, '#33493f'), @(0.32, '#12211d'), @(0.26, '#33493f'), @(0.25, '#12211d'), @(0.16, '#ff8a4c'), @(0.03, '#f5ecd9')) {
    $r = $s * $c[0]
    $br = New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml($c[1]))
    $g.FillEllipse($br, [single]($s/2 - $r), [single]($s/2 - $r), [single](2*$r), [single](2*$r))
  }
  $b.Save("$PSScriptRoot\..\icons\icon-$s.png"); $g.Dispose(); $b.Dispose()
}
