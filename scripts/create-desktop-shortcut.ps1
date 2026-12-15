param([switch]$Install)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$projectPath = Split-Path -Parent $PSScriptRoot
$assetPath = Join-Path $projectPath 'desktop-assets'
$null = New-Item -ItemType Directory -Path $assetPath -Force
$iconPath = Join-Path $assetPath 'yomi-reader.ico'
$previewPath = Join-Path $assetPath 'yomi-reader.png'
$appPath = Join-Path $projectPath 'Yomi Reader.html'

if (!(Test-Path -LiteralPath $appPath)) { throw 'Yomi Reader.html is missing.' }

$frames = @()
foreach ($size in @(256, 128, 64, 48, 32, 16)) {
    $bitmap = New-Object System.Drawing.Bitmap($size, $size)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = 'AntiAlias'
    $graphics.TextRenderingHint = 'AntiAliasGridFit'
    $graphics.Clear([System.Drawing.Color]::Transparent)
    $inset = [single]($size * 0.035)
    $edge = [single]($size - 2 * $inset)
    $diameter = [single]($size * 0.33)
    $shape = New-Object System.Drawing.Drawing2D.GraphicsPath
    $shape.AddArc($inset, $inset, $diameter, $diameter, 180, 90)
    $shape.AddArc(($inset + $edge - $diameter), $inset, $diameter, $diameter, 270, 90)
    $shape.AddArc(($inset + $edge - $diameter), ($inset + $edge - $diameter), $diameter, $diameter, 0, 90)
    $shape.AddArc($inset, ($inset + $edge - $diameter), $diameter, $diameter, 90, 90)
    $shape.CloseFigure()
    $brush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml('#31594C'))
    $graphics.FillPath($brush, $shape)
    $family = New-Object System.Drawing.FontFamily('Yu Gothic')
    $glyph = New-Object System.Drawing.Drawing2D.GraphicsPath
    $glyph.AddString(([char]0x8AAD).ToString(), $family, [int][System.Drawing.FontStyle]::Bold, ([single]($size * 0.60)), [System.Drawing.PointF]::Empty, [System.Drawing.StringFormat]::GenericTypographic)
    # Center the visible strokes, excluding the font's asymmetric side bearings.
    $glyphBounds = $glyph.GetBounds()
    $transform = New-Object System.Drawing.Drawing2D.Matrix
    $transform.Translate(([single](($size - $glyphBounds.Width) / 2 - $glyphBounds.X)), ([single](($size - $glyphBounds.Height) / 2 - $glyphBounds.Y)))
    $glyph.Transform($transform)
    $graphics.FillPath([System.Drawing.Brushes]::White, $glyph)
    if ($size -eq 256) { $bitmap.Save($previewPath, [System.Drawing.Imaging.ImageFormat]::Png) }
    $stream = New-Object System.IO.MemoryStream
    $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    $frames += ,@{ Size = $size; Bytes = $stream.ToArray() }
    $stream.Dispose()
    $transform.Dispose()
    $glyph.Dispose()
    $family.Dispose()
    $brush.Dispose()
    $shape.Dispose()
    $graphics.Dispose()
    $bitmap.Dispose()
}

$file = [System.IO.File]::Create($iconPath)
$writer = New-Object System.IO.BinaryWriter($file)
try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$frames.Count)
    $offset = 6 + 16 * $frames.Count
    foreach ($frame in $frames) {
        $dimension = if ($frame.Size -eq 256) { 0 } else { $frame.Size }
        $writer.Write([byte]$dimension)
        $writer.Write([byte]$dimension)
        $writer.Write([byte]0)
        $writer.Write([byte]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$frame.Bytes.Length)
        $writer.Write([uint32]$offset)
        $offset += $frame.Bytes.Length
    }
    foreach ($frame in $frames) { $writer.Write([byte[]]$frame.Bytes) }
} finally {
    $writer.Dispose()
    $file.Dispose()
}

Write-Output "Icon: $iconPath"
$launcherPath = Join-Path $assetPath 'Jiyomi.exe'
$compilerPath = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $compilerPath /nologo /target:winexe "/win32icon:$iconPath" "/out:$launcherPath" /reference:System.Windows.Forms.dll (Join-Path $PSScriptRoot 'YomiReaderLauncher.cs')
if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed.' }
$check = Start-Process -FilePath $launcherPath -ArgumentList '--check' -WindowStyle Hidden -Wait -PassThru
if ($check.ExitCode -ne 0) { throw 'Launcher target verification failed.' }
Write-Output "Launcher: $launcherPath"
if ($Install) {
    $desktopPath = [Environment]::GetFolderPath('Desktop')
    $shortcutPath = Join-Path $desktopPath 'Jiyomi.lnk'
    $desktopLauncherPath = Join-Path $desktopPath 'Jiyomi.exe'
    Copy-Item -LiteralPath $launcherPath -Destination $desktopLauncherPath -Force
    if ((Get-FileHash -LiteralPath $launcherPath).Hash -ne (Get-FileHash -LiteralPath $desktopLauncherPath).Hash) { throw 'Desktop launcher verification failed.' }
    if (Test-Path -LiteralPath $shortcutPath) {
        $shell = New-Object -ComObject WScript.Shell
        $oldShortcut = $shell.CreateShortcut($shortcutPath)
        if ($oldShortcut.TargetPath -eq $appPath) { Remove-Item -LiteralPath $shortcutPath }
    }
    Write-Output "Desktop launcher: $desktopLauncherPath"
}
