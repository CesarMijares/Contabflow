param(
  [string]$OutputDir
)

$ErrorActionPreference = "Stop"

$projectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$outputDir = if ($OutputDir) { $OutputDir } else { Join-Path $projectDir "dist\publish\win-x64" }

Set-Location $projectDir

if (Test-Path -LiteralPath $outputDir) {
  Get-ChildItem -LiteralPath $outputDir -Recurse -Force -ErrorAction SilentlyContinue |
    ForEach-Object {
      try {
        $_.Attributes = [System.IO.FileAttributes]::Normal
      } catch {
        Write-Warning "No se pudo limpiar atributos en $($_.FullName): $($_.Exception.Message)"
      }
    }
  try {
    (Get-Item -LiteralPath $outputDir -Force).Attributes = [System.IO.FileAttributes]::Normal
  } catch {
    Write-Warning "No se pudo limpiar atributos en ${outputDir}: $($_.Exception.Message)"
  }
  Remove-Item -LiteralPath $outputDir -Recurse -Force
}
New-Item -ItemType Directory -Path $outputDir -Force | Out-Null

dotnet publish ".\ContabFlow.ScannerAgent.csproj" `
  --configuration Release `
  --runtime win-x64 `
  --self-contained true `
  -p:PublishSingleFile=true `
  -p:IncludeNativeLibrariesForSelfExtract=true `
  -p:EnableCompressionInSingleFile=true `
  --output $outputDir

if ($LASTEXITCODE -ne 0) {
  throw "dotnet publish fallo con codigo $LASTEXITCODE"
}

Copy-Item -LiteralPath (Join-Path $projectDir "scanner-agent.settings.example.json") `
  -Destination (Join-Path $outputDir "scanner-agent.settings.example.json") `
  -Force

Write-Host "ContabFlow Scanner Agent publicado en: $outputDir"
