$vols = Get-Volume
foreach ($v in $vols) {
    if ($v.FileSystemLabel -eq 'CPBA_X64FRE_ZH-TW_DV9') {
        Write-Output ("Mounted at: " + $v.DriveLetter)
    }
}
Write-Output "Done checking"