# Test przejścia Electron -> Rust na czystym Windowsie: prawdziwe wydanie Electron, potem nowy instalator
# uruchomiony tak samo, jak robi to electron-updater.
param([string]$Nowy, [string]$NowyInnaNazwa)
$ErrorActionPreference = 'Stop'
$guid = '3c72c27e-6ef0-59ea-be7e-a221a65e8d43'
$un = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
function Sprawdz($ok, $co) { if (-not $ok) { throw "NIE: $co" }; Write-Host "OK: $co" }
function Skroty { $w = New-Object -ComObject WScript.Shell
  @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) | ForEach-Object { Get-ChildItem $_ -Recurse -Filter *.lnk } | ForEach-Object { $w.CreateShortcut($_.FullName).TargetPath } }
function Zdjecie($plik) {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $i.Save((Join-Path (Get-Location) $plik))
  # mała kopia w logu – do podejrzenia bez pobierania plików z Actions
  $m = New-Object System.IO.MemoryStream
  (New-Object System.Drawing.Bitmap $i, 900, ([int](900 * $b.Height / $b.Width))).Save($m, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  Write-Host "ZDJECIE:$([Convert]::ToBase64String($m.ToArray()))" }

gh release download v0.12.3 --repo Glonft/launcher --pattern '*-Setup.exe' --output electron-setup.exe
Start-Process .\electron-setup.exe '/S' -Wait
$stary = (Get-ItemProperty "HKCU:\Software\$guid").InstallLocation
Sprawdz (Test-Path $stary) "wersja Electron zainstalowana w $stary"

# dane gracza
$dane = "$env:APPDATA\MelinaSMP Launcher"
New-Item -ItemType Directory -Force $dane, "$env:APPDATA\.melinasmp" | Out-Null
'{"active":"offline:tester","list":[{"id":"offline:tester","type":"offline","name":"Tester"}]}' | Set-Content "$dane\accounts.json" -Encoding ascii
'{"maxRamGB":4,"lang":"en","lastSeenVersion":"0.12.2"}' | Set-Content "$dane\settings.json" -Encoding ascii
'swiat' | Set-Content "$env:APPDATA\.melinasmp\swiat.txt"

$p = Start-Process $Nowy '--updated /S --force-run' -PassThru; $p.WaitForExit(180000) | Out-Null
Sprawdz ($p.ExitCode -eq 0) "nowy instalator, kod $($p.ExitCode)"
Start-Sleep 15
Sprawdz (-not (Test-Path "$stary\resources")) 'pliki wersji Electron usunięte'
Sprawdz (-not (Test-Path "$un\$guid")) 'wpis wersji Electron usunięty'
$dir = (Get-ItemProperty 'HKCU:\Software\pl.glonft.launcher').InstallDir
$exe = "$dir\melinasmp-launcher.exe"
Sprawdz (Test-Path $exe) "wersja Rust w $dir"
$proc = Get-Process melinasmp-launcher -ErrorAction SilentlyContinue
Sprawdz $proc 'launcher uruchomił się sam po aktualizacji'
$s = Skroty
Sprawdz (@($s | Where-Object { $_ -eq $exe }).Count -ge 2) 'skróty na pulpicie i w menu Start prowadzą do nowej wersji'
Sprawdz (-not ($s | Where-Object { $_ -like "$stary*" })) 'brak skrótów do starej wersji'
$u = Get-Content "$dane\settings.json" -Raw | ConvertFrom-Json
Sprawdz ($u.maxRamGB -eq 4 -and $u.lang -eq 'en') 'ustawienia gracza zostały'
Sprawdz ($u.lastSeenVersion -eq (Get-Content package.json -Raw | ConvertFrom-Json).version) 'okno wczytało się i rozmawia z Rustem'
Sprawdz ((Get-Content "$dane\accounts.json" -Raw) -match 'Tester') 'konta zostały'
Sprawdz (Test-Path "$env:APPDATA\.melinasmp\swiat.txt") 'pliki gry zostały'
Zdjecie 'windows.png'
Get-ChildItem $dir | ForEach-Object { "{0} {1:n1} MB" -f $_.Name, ($_.Length / 1MB) }
$proc | ForEach-Object { "pamiec MB (sam proces): {0:n0}" -f ($_.WorkingSet64 / 1MB) }

# zmiana nazwy w panelu: aktualizacja tak, jak robi ją launcher w Ruście (przy działającym oknie)
$p = Start-Process $NowyInnaNazwa '/P /R /UPDATE' -PassThru; $p.WaitForExit(180000) | Out-Null
Start-Sleep 8
$dir2 = (Get-ItemProperty 'HKCU:\Software\pl.glonft.launcher').InstallDir
Sprawdz ($dir2 -ne $dir -and (Test-Path "$dir2\melinasmp-launcher.exe")) "po zmianie nazwy: $dir2"
Sprawdz (-not (Test-Path $exe)) 'poprzednia nazwa odinstalowana'
Sprawdz (Get-Process melinasmp-launcher -ErrorAction SilentlyContinue) 'launcher znów działa'
Stop-Process -Name melinasmp-launcher -Force; Start-Sleep 2
Start-Process "$dir2\uninstall.exe" '/S' -Wait; Start-Sleep 5
Sprawdz (-not (Test-Path "$dir2\melinasmp-launcher.exe")) 'odinstalowanie'
Sprawdz (Test-Path "$dane\accounts.json") 'dane gracza zostają po odinstalowaniu'
