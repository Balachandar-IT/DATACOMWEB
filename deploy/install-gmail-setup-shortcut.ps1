$ErrorActionPreference = "Stop"

$desktopDirectory = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktopDirectory "Datacom Gmail SMTP Setup.lnk"
$powershell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$setupScript = Join-Path $PSScriptRoot "configure-gmail-smtp.ps1"

if (-not (Test-Path -LiteralPath $setupScript)) {
  throw "Missing Gmail setup script: $setupScript"
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $powershell
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$setupScript`""
$shortcut.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$shortcut.Description = "Configure Datacom website Gmail SMTP using a Google App Password"
$shortcut.Save()

Write-Host "Installed Gmail setup shortcut: $shortcutPath"
