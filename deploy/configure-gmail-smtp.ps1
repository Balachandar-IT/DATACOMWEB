$ErrorActionPreference = "Stop"

function Wait-BeforeClose {
  [void](Read-Host "Press Enter to close")
}

function Set-EnvValue {
  param(
    [Parameter(Mandatory = $true)][string]$Content,
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Value
  )

  $pattern = "(?m)^$([regex]::Escape($Name))=.*$"
  $line = "$Name=$Value"
  if ([regex]::IsMatch($Content, $pattern)) {
    return [regex]::Replace($Content, $pattern, [System.Text.RegularExpressions.MatchEvaluator]{ param($match) $line }, 1)
  }

  return $Content.TrimEnd() + "`r`n" + $line + "`r`n"
}

try {
  $projectRoot = Split-Path -Parent $PSScriptRoot
  $envPath = Join-Path $projectRoot ".env"
  $nodePath = "C:\Users\user\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
  $pm2Path = "C:\Users\user\AppData\Roaming\npm\pm2.cmd"

  Write-Host "Datacom Gmail SMTP setup" -ForegroundColor Cyan
  Write-Host "Use the Gmail/Google Workspace sender address and its 16-character App Password."
  Write-Host "Do not use the normal Google account password." -ForegroundColor Yellow
  Write-Host ""

  $senderEmail = (Read-Host "Sender Gmail/Google Workspace email").Trim()
  if ($senderEmail -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') {
    throw "Enter a valid sender email address."
  }

  $secureAppPassword = Read-Host "Google App Password (input is hidden)" -AsSecureString
  $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureAppPassword)
  try {
    $appPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer) -replace '\s', ''
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
  }

  if ($appPassword.Length -ne 16) {
    throw "Google App Password must contain 16 characters (spaces are ignored)."
  }

  if (-not (Test-Path -LiteralPath $nodePath)) {
    throw "Node runtime was not found at $nodePath"
  }

  $env:SMTP_HOST = "smtp.gmail.com"
  $env:SMTP_PORT = "465"
  $env:SMTP_USER = $senderEmail
  $env:SMTP_PASS = $appPassword
  & $nodePath (Join-Path $projectRoot "scripts\verify-smtp.mjs")
  if ($LASTEXITCODE -ne 0) {
    throw "Google rejected the SMTP login. Confirm the sender email belongs to the same Google account that created the App Password, then create a new App Password and try again."
  }

  # Store credentials only after Google accepts them.
  $content = Get-Content -Raw -LiteralPath $envPath
  $content = Set-EnvValue -Content $content -Name "SMTP_HOST" -Value "smtp.gmail.com"
  $content = Set-EnvValue -Content $content -Name "SMTP_PORT" -Value "465"
  $content = Set-EnvValue -Content $content -Name "SMTP_USER" -Value $senderEmail
  $content = Set-EnvValue -Content $content -Name "SMTP_PASS" -Value $appPassword
  $content = Set-EnvValue -Content $content -Name "EMAIL_FROM" -Value $senderEmail
  [IO.File]::WriteAllText($envPath, $content, [Text.UTF8Encoding]::new($false))

  if (Test-Path -LiteralPath $pm2Path) {
    Push-Location $projectRoot
    try {
      & $pm2Path reload ecosystem.config.cjs --only datacom-web,datacom-api --update-env
      & $pm2Path save
    } finally {
      Pop-Location
    }
  }

  $appPassword = $null
  Write-Host ""
  Write-Host "Gmail SMTP configured and verified successfully." -ForegroundColor Green
  Write-Host "Open the Datacom dashboard, add recipient emails, then click Send test email."
  Wait-BeforeClose
} catch {
  Write-Host ""
  Write-Host "Setup failed: $($_.Exception.Message)" -ForegroundColor Red
  Wait-BeforeClose
  exit 1
}
