# Reads what is written in pictures, with the reader that comes with Windows. In: a list as JSON, each with a path and the
# widths to read it at (0 is its own). Out: for each, its size and the lines at every width, a word as text, x, y, width, height.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$orders = (New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), ([System.Text.Encoding]::UTF8)).ReadToEnd() | ConvertFrom-Json
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-For($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  $null = $task.Wait(-1)
  $task.Result
}
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$reader = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $reader) {
  $language = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Select-Object -First 1
  if ($language) { $reader = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language) }
}
if (-not $reader) { Write-Output 'null'; exit 0 }
$most = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension

$out = New-Object System.Collections.ArrayList
foreach ($order in $orders) {
  try {
    $file = Wait-For ([Windows.Storage.StorageFile]::GetFileFromPathAsync("$($order.path)")) ([Windows.Storage.StorageFile])
    $stream = Wait-For ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Wait-For ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $size = @([int]$decoder.PixelWidth, [int]$decoder.PixelHeight)
    $pages = New-Object System.Collections.ArrayList
    foreach ($wide in $order.wide) {
      $wanted = if ($wide -gt 0) { $wide / $size[0] } else { 1 }
      $scale = [Math]::Min($wanted, $most / [Math]::Max($size[0], $size[1]))
      $shape = New-Object Windows.Graphics.Imaging.BitmapTransform
      $shape.ScaledWidth = [uint32][Math]::Max(1, [Math]::Round($size[0] * $scale))
      $shape.ScaledHeight = [uint32][Math]::Max(1, [Math]::Round($size[1] * $scale))
      $shape.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
      $bitmap = Wait-For ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $shape, [Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
      $read = Wait-For ($reader.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
      $lines = New-Object System.Collections.ArrayList
      foreach ($line in $read.Lines) {
        $words = New-Object System.Collections.ArrayList
        foreach ($word in $line.Words) {
          $box = $word.BoundingRect
          $null = $words.Add(@("$($word.Text)", [Math]::Round($box.X / $scale, 1), [Math]::Round($box.Y / $scale, 1), [Math]::Round($box.Width / $scale, 1), [Math]::Round($box.Height / $scale, 1)))
        }
        $null = $lines.Add($words)
      }
      $null = $pages.Add($lines)
      $bitmap.Dispose()
    }
    $stream.Dispose()
    $null = $out.Add(@{ width = $size[0]; height = $size[1]; pages = $pages })
  } catch {
    $null = $out.Add($null)
  }
}
ConvertTo-Json -InputObject $out -Depth 8 -Compress
