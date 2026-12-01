# Render Shiori's existing character mark into install icons. No external assets or packages.
Add-Type -AssemblyName System.Drawing
$iconRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../icons'))
[System.IO.Directory]::CreateDirectory($iconRoot) | Out-Null
foreach ($icon in @(@{ Name = 'shiori-192.png'; Size = 192; Scale = 0.65 }, @{ Name = 'shiori-512.png'; Size = 512; Scale = 0.65 }, @{ Name = 'shiori-maskable-512.png'; Size = 512; Scale = 0.50 }, @{ Name = 'apple-touch-icon.png'; Size = 180; Scale = 0.65 })) {
  $bitmap = [System.Drawing.Bitmap]::new($icon.Size, $icon.Size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $font = [System.Drawing.Font]::new('Yu Gothic', [single]($icon.Size * $icon.Scale), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $brush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#fcfbf8'))
  $format = [System.Drawing.StringFormat]::new()
  try {
    $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml('#7963a9'))
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $format.Alignment = [System.Drawing.StringAlignment]::Center
    $format.LineAlignment = [System.Drawing.StringAlignment]::Center
    $graphics.DrawString([string][char]0x681E, $font, $brush, [System.Drawing.RectangleF]::new(0, ($icon.Size * 0.12), $icon.Size, $icon.Size), $format)
    $bitmap.Save((Join-Path $iconRoot $icon.Name), [System.Drawing.Imaging.ImageFormat]::Png)
  } finally { $format.Dispose(); $brush.Dispose(); $font.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }
}
