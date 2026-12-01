param([Parameter(Mandatory)][string]$SourceDirectory, [Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path -LiteralPath $SourceDirectory).Path
$project = Split-Path -Parent $PSScriptRoot
if ($source -eq $project -or $source -eq (Join-Path $project 'control-surface')) {
  node (Join-Path $PSScriptRoot 'package-skin.mjs') $Destination
  if ($LASTEXITCODE -ne 0) { throw 'Node skin packaging failed.' }
  return
}
$manifestPath = Join-Path $source 'manifest.json'
if (!(Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw 'Skin manifest.json is missing.' }
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$entry = [IO.Path]::GetFullPath((Join-Path $source $manifest.entry))
if (!$entry.StartsWith($source + [IO.Path]::DirectorySeparatorChar) -or !(Test-Path -LiteralPath $entry -PathType Leaf)) { throw 'Skin entry is missing or outside its source directory.' }
$target = [IO.Path]::GetFullPath($Destination)
if (!$target.EndsWith('.skin.audcore')) { throw 'Destination must end in .skin.audcore.' }
if ($target.StartsWith($source + [IO.Path]::DirectorySeparatorChar)) { throw 'Package destination must be outside the skin source.' }
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$temp = $target + '.tmp'
try {
  [IO.Compression.ZipFile]::CreateFromDirectory($source, $temp)
  Move-Item -LiteralPath $temp -Destination $target -Force
} finally { if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp } }
Write-Output $target
