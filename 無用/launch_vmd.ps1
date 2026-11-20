$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = 'powershell.exe'
$psi.Arguments = '-ExecutionPolicy Bypass -NoProfile -File D:\chat-app\tiny11std.ps1 -ISO F -SCRATCH D'
$psi.Verb = 'runas'
$psi.WindowStyle = 'Hidden'
$p = [System.Diagnostics.Process]::Start($psi)
$p.Id | Out-File D:\vmd_pid.txt
Write-Output ("pid " + $p.Id)
Write-Output "done"