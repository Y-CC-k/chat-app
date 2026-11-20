if (Test-Path 'D:\tiny11') { Remove-Item 'D:\tiny11' -Recurse -Force -ErrorAction SilentlyContinue }
if (Test-Path 'D:\scratchdir') { Remove-Item 'D:\scratchdir' -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "cleaned"