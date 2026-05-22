param(
  [string]$AllowedOrigins = "http://localhost:3000,http://127.0.0.1:3000",
  [string]$ListenUrl = "http://127.0.0.1:4567",
  [string]$OutputName = "ContabFlowScannerAgentSetup"
)

$ErrorActionPreference = "Stop"

$projectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$publishScript = Join-Path $projectDir "publish-win-x64.ps1"
$clientDistDir = Join-Path $projectDir "dist\client"
$packageStamp = Get-Date -Format "yyyyMMdd-HHmmss"
$publishDir = Join-Path $projectDir "dist\publish\win-x64-$packageStamp"
$stagingDir = Join-Path $clientDistDir "staging-$packageStamp"
$packageFileBase = "$OutputName-$packageStamp"
$installerPath = Join-Path $clientDistDir "$packageFileBase.exe"
$zipPath = Join-Path $clientDistDir "$packageFileBase.zip"
$sedPath = Join-Path $clientDistDir "$packageFileBase.sed"
$manifestPath = Join-Path $clientDistDir "$packageFileBase.manifest.json"
$iexpressPath = Join-Path $env:WINDIR "System32\iexpress.exe"

& $publishScript -OutputDir $publishDir

Get-ChildItem -LiteralPath $projectDir -Filter "CAB*.TMP" -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
Get-ChildItem -LiteralPath $clientDistDir -Filter "*.TMP" -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
Get-ChildItem -LiteralPath $clientDistDir -Filter "~$OutputName.*" -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue

New-Item -ItemType Directory -Path $stagingDir -Force | Out-Null
New-Item -ItemType Directory -Path $clientDistDir -Force | Out-Null

Get-ChildItem -LiteralPath $publishDir -File | Copy-Item -Destination $stagingDir -Force

$packageManifest = [ordered]@{
  packageName = $OutputName
  generatedAt = (Get-Date).ToUniversalTime().ToString("o")
  listenUrl = $ListenUrl
  allowedOrigins = $AllowedOrigins
  outputs = @(
    "$packageFileBase.exe",
    "$packageFileBase.zip"
  )
}
$packageManifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $manifestPath -Encoding UTF8

$installerScript = @'
$ErrorActionPreference = "Stop"

$allowedOrigins = "__ALLOWED_ORIGINS__"
$listenUrl = "__LISTEN_URL__"
$taskName = "ContabFlow Scanner Agent"
$runKeyName = "ContabFlowScannerAgent"
$sourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$installDir = Join-Path $env:LOCALAPPDATA "ContabFlow\ScannerAgent"
$exePath = Join-Path $installDir "ContabFlow.ScannerAgent.exe"

function Show-InstallerMessage([string]$message, [string]$title = "ContabFlow Scanner Agent") {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($message, $title, "OK", "Information") | Out-Null
  } catch {
    Write-Host $message
  }
}

try {
  Get-Process | Where-Object { $_.Path -eq $exePath } | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500

  New-Item -ItemType Directory -Path $installDir -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $sourceDir "ContabFlow.ScannerAgent.exe") -Destination $installDir -Force

  $settings = [ordered]@{
    listenUrl = $listenUrl
    allowedOrigins = $allowedOrigins
  }
  $settings | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $installDir "scanner-agent.settings.json") -Encoding UTF8

  $taskCreated = $false
  try {
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
      Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction Stop
    }

    $action = New-ScheduledTaskAction -Execute $exePath -WorkingDirectory $installDir
    $trigger = New-ScheduledTaskTrigger -AtLogOn
    $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
    $settingsSet = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries

    Register-ScheduledTask `
      -TaskName $taskName `
      -Action $action `
      -Trigger $trigger `
      -Principal $principal `
      -Settings $settingsSet `
      -Description "Agente local de scanner WIA para ContabFlow." `
      -ErrorAction Stop | Out-Null

    Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
    $taskCreated = $true
  } catch {
    $runKeyPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
    New-Item -Path $runKeyPath -Force | Out-Null
    New-ItemProperty -Path $runKeyPath -Name $runKeyName -Value "`"$exePath`"" -PropertyType String -Force | Out-Null
  }

  if (-not (Get-Process | Where-Object { $_.Path -eq $exePath } | Select-Object -First 1)) {
    Start-Process -FilePath $exePath -WorkingDirectory $installDir -WindowStyle Hidden
  }

  Show-InstallerMessage "Instalacion completada.`n`nAbre ContabFlow y entra en Configuracion > Scanner Local para validar el agente, scanner y CORS.`n`nHealth: $listenUrl/health"
} catch {
  Show-InstallerMessage "No se pudo instalar el agente local de scanner.`n`n$($_.Exception.Message)" "ContabFlow Scanner Agent - Error"
  throw
}
'@

$installerScript = $installerScript.
  Replace("__ALLOWED_ORIGINS__", $AllowedOrigins).
  Replace("__LISTEN_URL__", $ListenUrl)

Set-Content -LiteralPath (Join-Path $stagingDir "install-client.ps1") -Value $installerScript -Encoding UTF8

$readmeCliente = @"
ContabFlow Scanner Agent
========================

Este instalador configura el agente local de scanner para el usuario actual.

Despues de instalar:
1. Abre ContabFlow.
2. Entra en Configuracion > Scanner Local.
3. Presiona Probar conexion.

URL local de prueba:
$ListenUrl/health

Origenes permitidos:
$AllowedOrigins

Si el scanner no aparece, verifica que Windows lo tenga instalado y visible como dispositivo WIA.
"@

Set-Content -LiteralPath (Join-Path $stagingDir "README-CLIENTE.txt") -Value $readmeCliente -Encoding UTF8

if (Test-Path -LiteralPath $zipPath) {
  Remove-Item -LiteralPath $zipPath -Force
}
Compress-Archive -Path (Join-Path $stagingDir "*") -DestinationPath $zipPath -Force

if (!(Test-Path -LiteralPath $iexpressPath)) {
  Write-Warning "No se encontro IExpress. Se genero ZIP en: $zipPath"
  return
}

$sourceFiles = Get-ChildItem -LiteralPath $stagingDir -File | Sort-Object Name
$sourceFileLines = ($sourceFiles | ForEach-Object { "$($_.Name)=" }) -join "`r`n"
$stagingDirForSed = $stagingDir.TrimEnd('\') + "\"

$sed = @"
[Version]
Class=IEXPRESS
SEDVersion=3
[Options]
PackagePurpose=InstallApp
ShowInstallProgramWindow=1
HideExtractAnimation=0
UseLongFileName=1
InsideCompressed=1
CAB_FixedSize=0
CAB_ResvCodeSigning=0
RebootMode=N
InstallPrompt=%InstallPrompt%
DisplayLicense=%DisplayLicense%
FinishMessage=%FinishMessage%
TargetName=%TargetName%
FriendlyName=%FriendlyName%
AppLaunched=%AppLaunched%
PostInstallCmd=%PostInstallCmd%
AdminQuietInstCmd=%AdminQuietInstCmd%
UserQuietInstCmd=%UserQuietInstCmd%
SourceFiles=SourceFiles
[SourceFiles]
SourceFiles0=%SourceFiles0%
[SourceFiles0]
$sourceFileLines
[Strings]
InstallPrompt=
DisplayLicense=
FinishMessage=ContabFlow Scanner Agent instalado. Abre ContabFlow y valida Configuracion > Scanner Local.
TargetName=$installerPath
FriendlyName=ContabFlow Scanner Agent
AppLaunched=powershell.exe -NoProfile -ExecutionPolicy Bypass -File install-client.ps1
PostInstallCmd=<None>
AdminQuietInstCmd=powershell.exe -NoProfile -ExecutionPolicy Bypass -File install-client.ps1
UserQuietInstCmd=powershell.exe -NoProfile -ExecutionPolicy Bypass -File install-client.ps1
SourceFiles0=$stagingDirForSed
"@

Set-Content -LiteralPath $sedPath -Value $sed -Encoding ASCII

if (Test-Path -LiteralPath $installerPath) {
  Remove-Item -LiteralPath $installerPath -Force
}

$iexpressProcess = Start-Process -FilePath $iexpressPath -ArgumentList @("/N", "/Q", $sedPath) -PassThru -WindowStyle Hidden
$iexpressCompleted = $iexpressProcess.WaitForExit(120000)

if (-not $iexpressCompleted) {
  try {
    $iexpressProcess.Kill()
  } catch {
    Write-Warning "No se pudo detener IExpress despues del timeout: $($_.Exception.Message)"
  }
  throw "IExpress no termino en 120 segundos. Se genero ZIP de respaldo en: $zipPath"
}

if ($iexpressProcess.ExitCode -ne 0) {
  throw "IExpress fallo con codigo $($iexpressProcess.ExitCode)"
}

if (!(Test-Path -LiteralPath $installerPath)) {
  throw "IExpress termino sin generar el instalador esperado: $installerPath"
}

Write-Host "Instalador EXE: $installerPath"
Write-Host "Paquete ZIP: $zipPath"
Write-Host "Manifest: $manifestPath"
Write-Host "AllowedOrigins: $AllowedOrigins"
