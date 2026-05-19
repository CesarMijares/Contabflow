param(
  [string]$AllowedOrigins = "http://localhost:3000,http://127.0.0.1:3000",
  [string]$ListenUrl = "http://127.0.0.1:4567"
)

$ErrorActionPreference = "Stop"

$taskName = "ContabFlow Scanner Agent"
$runKeyName = "ContabFlowScannerAgent"
$projectDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$publishDir = Join-Path $projectDir "dist\win-x64"
$installDir = Join-Path $env:LOCALAPPDATA "ContabFlow\ScannerAgent"
$exePath = Join-Path $installDir "ContabFlow.ScannerAgent.exe"

if (!(Test-Path -LiteralPath (Join-Path $publishDir "ContabFlow.ScannerAgent.exe"))) {
  & (Join-Path $projectDir "publish-win-x64.ps1")
}

New-Item -ItemType Directory -Path $installDir -Force | Out-Null
Get-ChildItem -LiteralPath $publishDir | Copy-Item -Destination $installDir -Recurse -Force

if (!(Test-Path -LiteralPath $exePath)) {
  throw "No se encontro el ejecutable publicado en $exePath"
}

$settings = [ordered]@{
  listenUrl = $ListenUrl
  allowedOrigins = $AllowedOrigins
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
  Write-Warning "No se pudo crear la tarea programada. Se registro inicio automatico en HKCU Run."
}

if (-not (Get-Process | Where-Object { $_.Path -eq $exePath } | Select-Object -First 1)) {
  Start-Process -FilePath $exePath -WorkingDirectory $installDir -WindowStyle Hidden
}

Write-Host "ContabFlow Scanner Agent instalado para el usuario actual."
Write-Host "Instalacion: $installDir"
Write-Host "Inicio automatico: $(if ($taskCreated) { 'Tarea programada' } else { 'Registro HKCU Run' })"
Write-Host "Health: $ListenUrl/health"
