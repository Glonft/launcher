; Przejście ze starszych instalacji na tę.
;
; 1. Wersja Electron (do 0.13): stary launcher sam pobiera ten instalator i uruchamia go z „--updated /S --force-run”.
;    Odinstalowujemy tamtą wersję (pliki programu i skróty), a dane gracza w %APPDATA% zostają nietknięte.
; 2. Zmiana nazwy launchera w panelu: instalator Tauri rozpoznaje programy po nazwie, więc poprzednią
;    instalację pod inną nazwą usuwamy sami – inaczej gracz miałby dwa launchery.
;    Foldery gracza przenosi sam launcher przy pierwszym starcie (src-tauri/src/folders.rs).

!define MELINA_ELECTRON_GUID "3c72c27e-6ef0-59ea-be7e-a221a65e8d43" ; UUID v5 z appId pl.glonft.launcher (electron-builder)
!define MELINA_KEY "Software\pl.glonft.launcher"

Var MelinaOldDir
Var MelinaOldUninst
Var MelinaResult

!macro NSIS_HOOK_PREINSTALL
  InitPluginsDir

  ReadRegStr $MelinaOldDir HKCU "Software\${MELINA_ELECTRON_GUID}" "InstallLocation"
  ReadRegStr $MelinaOldUninst HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${MELINA_ELECTRON_GUID}" "UninstallString"
  ${If} $MelinaOldDir != ""
  ${AndIf} $MelinaOldUninst != ""
    ; UninstallString: "C:\...\Uninstall X.exe" /currentuser
    StrCpy $MelinaOldUninst $MelinaOldUninst "" 1
    ${StrLoc} $MelinaResult $MelinaOldUninst '"' ">"
    StrCpy $MelinaOldUninst $MelinaOldUninst $MelinaResult
    ${If} ${FileExists} "$MelinaOldUninst"
      DetailPrint "Usuwanie poprzedniej wersji launchera..."
      CopyFiles /SILENT "$MelinaOldUninst" "$PLUGINSDIR\old-electron.exe"
      ExecWait '"$PLUGINSDIR\old-electron.exe" /S /KEEP_APP_DATA /currentuser _?=$MelinaOldDir' $MelinaResult
      DetailPrint "Poprzednia wersja: kod $MelinaResult"
      StrCpy $UpdateMode 0 ; nowe skróty zamiast usuniętych
    ${EndIf}
  ${EndIf}

  ReadRegStr $MelinaOldDir HKCU "${MELINA_KEY}" "InstallDir"
  ${If} $MelinaOldDir != ""
  ${AndIf} $MelinaOldDir != $INSTDIR
  ${AndIf} ${FileExists} "$MelinaOldDir\uninstall.exe"
    CopyFiles /SILENT "$MelinaOldDir\uninstall.exe" "$PLUGINSDIR\old-tauri.exe"
    ExecWait '"$PLUGINSDIR\old-tauri.exe" /S _?=$MelinaOldDir' $MelinaResult
    RMDir "$MelinaOldDir"
    StrCpy $UpdateMode 0
  ${EndIf}
  SetOutPath $INSTDIR
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "${MELINA_KEY}" "InstallDir" "$INSTDIR"
  ; electron-updater prosi o ponowne uruchomienie flagą --force-run (instalator Tauri zna tylko /R)
  ${GetParameters} $MelinaResult
  ClearErrors
  ${GetOptions} $MelinaResult "--force-run" $MelinaOldDir
  ${IfNot} ${Errors}
    nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ReadRegStr $MelinaOldDir HKCU "${MELINA_KEY}" "InstallDir"
  ${If} $MelinaOldDir == $INSTDIR
    DeleteRegKey HKCU "${MELINA_KEY}"
  ${EndIf}
!macroend
