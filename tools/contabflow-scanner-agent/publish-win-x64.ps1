$ErrorActionPreference = "Stop"

$projectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$outputDir = Join-Path $projectDir "dist\win-x64"

Set-Location $projectDir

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
