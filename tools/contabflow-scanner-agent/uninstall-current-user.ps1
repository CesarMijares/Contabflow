param(
  [switch]$RemoveFiles
)

$ErrorActionPreference = "Stop"

$taskName = "ContabFlow Scanner Agent"
$runKeyName = "ContabFlowScannerAgent"
$installDir = Join-Path $env:LOCALAPPDATA "ContabFlow\ScannerAgent"
$exePath = Join-Path $installDir "ContabFlow.ScannerAgent.exe"

Get-Process | Where-Object { $_.Path -eq $exePath } | Stop-Process -Force -ErrorAction SilentlyContinue

if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Host "Tarea programada eliminada: $taskName"
}

$runKeyPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
if (Get-ItemProperty -Path $runKeyPath -Name $runKeyName -ErrorAction SilentlyContinue) {
  Remove-ItemProperty -Path $runKeyPath -Name $runKeyName -Force
  Write-Host "Inicio automatico eliminado del registro: $runKeyName"
}

if ($RemoveFiles -and (Test-Path $installDir)) {
  Remove-Item -LiteralPath $installDir -Recurse -Force
  Write-Host "Archivos eliminados: $installDir"
}

Write-Host "ContabFlow Scanner Agent desinstalado para el usuario actual."
