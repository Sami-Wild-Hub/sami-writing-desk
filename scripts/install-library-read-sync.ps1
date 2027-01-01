# Registers the Windows scheduled task that runs sync-library-read.py from this checkout every 10 minutes, without a window.
#   powershell -ExecutionPolicy Bypass -File scripts/install-library-read-sync.ps1            # install / update
#   powershell -ExecutionPolicy Bypass -File scripts/install-library-read-sync.ps1 -Remove    # uninstall
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$name = 'LibraryReadSync'
if ($Remove) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    "removed $name"
    return
}

$pythonw = python -c "import sys, pathlib; print(pathlib.Path(sys.executable).with_name('pythonw.exe'))"
$action = New-ScheduledTaskAction -Execute $pythonw -Argument 'sync-library-read.py' -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 10)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
    -Description 'Sync library read records to story-brook and publish its book cards to the site, each only when changed; log in scripts/sync-library-read.log' -Force | Out-Null
Get-ScheduledTask -TaskName $name | Get-ScheduledTaskInfo | Select-Object TaskName, NextRunTime
