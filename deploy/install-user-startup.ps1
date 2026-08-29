$ErrorActionPreference = "Stop"

$startupDirectory = [Environment]::GetFolderPath("Startup")
$shortcutPath = Join-Path $startupDirectory "Datacom Website.lnk"
$wscript = Join-Path $env:SystemRoot "System32\wscript.exe"
$launcher = Join-Path $PSScriptRoot "start-datacom-hidden.vbs"

if (-not (Test-Path -LiteralPath $launcher)) {
  throw "Missing launcher: $launcher"
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $wscript
$shortcut.Arguments = "`"$launcher`""
$shortcut.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$shortcut.Description = "Start the Datacom website frontend and PostgreSQL API"
$shortcut.Save()

Write-Host "Installed startup shortcut: $shortcutPath"
