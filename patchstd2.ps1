$p = 'D:\chat-app\tiny11std.ps1'
$lines = Get-Content $p
$out = @()
$skip = $false
foreach ($line in $lines) {
    if ($line -match 'Copy-Item -Path "\$PSScriptRoot\\autounattend\.xml"') { continue }
    if ($line -match 'Dism\.exe /Export-Image /SourceImageFile') { $skip = $true; continue }
    if ($skip -and $line -match 'Rename-Item -Path "\$ScratchDisk\\tiny11\\sources\\install2\.wim"') { $skip = $false; continue }
    if ($skip) { continue }
    $out += $line
}
$out | Set-Content $p
Write-Output "patched2"