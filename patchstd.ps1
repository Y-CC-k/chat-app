$p = 'D:\chat-app\tiny11std.ps1'
$lines = Get-Content $p
$out = @()
foreach ($line in $lines) {
    if ($line -match '^\s*\$response = Read-Host\s*$') { $out += "    `$response = 'y'"; continue }
    if ($line -match '^\s*\$index = Read-Host "Please enter the image index"\s*$') { $out += "    `$index = '1'"; continue }
    if ($line -match '^Read-Host "Press Enter to continue"\s*$') { $out += "# Read-Host skipped"; continue }
    $out += $line
}
$out | Set-Content $p
Write-Output "patched"