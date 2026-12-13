# Finishes the two setup steps that need a secret: the database login password and the Vercel variables.
# Secrets are generated on this computer and go only to the clipboard. Nothing secret is printed or saved.
$ErrorActionPreference = "Stop"
$ref = "xtjzxynspkdhaeljnimp"

function New-Secret { [guid]::NewGuid().ToString("N") }

$password = New-Secret
$staffCode = New-Secret
$cronSecret = New-Secret

Set-Clipboard "alter role parenting_app with password '$password';"
Start-Process "https://supabase.com/dashboard/project/$ref/sql/new"
Write-Host "`nSTEP 1 of 3: Supabase is opening. Click in the empty query, paste (Ctrl+V), press Run."
Read-Host "When it says Success, press Enter here" | Out-Null

Start-Process "https://supabase.com/dashboard/project/$ref"
Write-Host "`nSTEP 2 of 3: Click Connect at the top and copy the 'Transaction pooler' connection string."
do {
    $pooler = Read-Host "Paste it here and press Enter (leave [YOUR-PASSWORD] as it is)"
} until ($pooler -match "@([a-z0-9.-]+\.pooler\.supabase\.com)")
$databaseUrl = "postgresql://parenting_app.${ref}:$password@$($Matches[1]):6543/postgres"

$lines = "DATABASE_URL=$databaseUrl", "STAFF_CODE=$staffCode", "CRON_SECRET=$cronSecret"
Set-Clipboard ($lines -join "`r`n")
Start-Process "https://vercel.com/millenialslittledream-creators-projects/little-dream/settings/environment-variables"
Write-Host "`nSTEP 3 of 3: In Vercel, add an environment variable, click the Key box and paste (Ctrl+V)."
Write-Host "All three rows should fill in. Keep Production and Preview selected, then Save."
if ((Read-Host "Did all three rows fill in and save? (y/n)") -ne "y") {
    foreach ($line in $lines) {
        $name, $value = $line -split "=", 2
        Set-Clipboard $value
        Read-Host "Add a variable named $name, paste its value, Save, then press Enter" | Out-Null
    }
}

Set-Clipboard $staffCode
Write-Host "`nDone. Your staff code is now on the clipboard. Save it somewhere safe, then tell Claude: done"
