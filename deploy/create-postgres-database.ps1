$ErrorActionPreference = "Stop"
$host.UI.RawUI.WindowTitle = "Datacom PostgreSQL Setup - Enter postgres password"

$projectRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $projectRoot ".env"
$psql = "C:\Program Files\PostgreSQL\18\bin\psql.exe"

if (-not (Test-Path -LiteralPath $envFile)) {
  throw "Missing $envFile"
}
if (-not (Test-Path -LiteralPath $psql)) {
  throw "PostgreSQL psql.exe was not found at $psql"
}

$config = @{}
Get-Content -LiteralPath $envFile | ForEach-Object {
  if ($_ -match '^([A-Z][A-Z0-9_]*)=(.*)$') {
    $config[$matches[1]] = $matches[2].Trim().Trim('"').Trim("'")
  }
}

$database = $config.POSTGRES_DATABASE
$appUser = $config.POSTGRES_USER
$appPassword = $config.POSTGRES_PASSWORD
$hostName = $config.POSTGRES_HOST
$port = $config.POSTGRES_PORT

if ($database -notmatch '^[a-z_][a-z0-9_]*$' -or $appUser -notmatch '^[a-z_][a-z0-9_]*$') {
  throw "POSTGRES_DATABASE and POSTGRES_USER must be safe PostgreSQL identifiers."
}
if ($appPassword -notmatch '^[A-Za-z0-9_-]{24,}$') {
  throw "POSTGRES_PASSWORD must be the generated base64url value from .env."
}

$securePassword = Read-Host "Enter the local PostgreSQL 'postgres' administrator password" -AsSecureString
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
$adminPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
$env:PGPASSWORD = $adminPassword

try {
  & $psql -w -h $hostName -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 -Atc "SELECT 1" | Out-Null

  $roleExists = & $psql -w -h $hostName -p $port -U postgres -d postgres -Atc "SELECT 1 FROM pg_roles WHERE rolname = '$appUser'"
  $escapedPassword = $appPassword.Replace("'", "''")
  if ($roleExists -eq "1") {
    & $psql -w -h $hostName -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 -c "ALTER ROLE `"$appUser`" WITH LOGIN PASSWORD '$escapedPassword';"
  } else {
    & $psql -w -h $hostName -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE ROLE `"$appUser`" WITH LOGIN PASSWORD '$escapedPassword';"
  }

  $databaseExists = & $psql -w -h $hostName -p $port -U postgres -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = '$database'"
  if ($databaseExists -ne "1") {
    & $psql -w -h $hostName -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE `"$database`" OWNER `"$appUser`";"
  } else {
    & $psql -w -h $hostName -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 -c "ALTER DATABASE `"$database`" OWNER TO `"$appUser`";"
  }

  Write-Host ""
  Write-Host "PostgreSQL role and database are ready." -ForegroundColor Green
} catch {
  Write-Host ""
  Write-Host $_.Exception.Message -ForegroundColor Red
  Write-Host "Database setup did not complete. Check the administrator password and try again." -ForegroundColor Yellow
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  if ($passwordPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
  }
  $adminPassword = $null
  $securePassword = $null
}

Read-Host "Press Enter to close this window"
