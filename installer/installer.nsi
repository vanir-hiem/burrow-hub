Unicode true
!include "MUI2.nsh"
!define APPNAME "Burrow Hub"
!define VERSION "0.2.0"
!define EXE "Burrow Hub.exe"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\BurrowHub"
Name "${APPNAME}"
OutFile "dist\Burrow-Hub-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Burrow Hub"
InstallDirRegKey HKCU "Software\BurrowHub" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEPAGE_TITLE "Burrow Hub ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "A smart home screen for a TV or second monitor: lights, TVs, cameras, weather and calendars, with a permission for everyone who uses it.$\r$\n$\r$\nNo admin rights needed. Settings and keys live in %APPDATA%\burrow-hub."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Start Burrow Hub now"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Install"
  ; An update leaves the desktop alone: only a first install adds the icon, so one that was moved or deleted stays that way.
  StrCpy $R9 "first"
  IfFileExists "$INSTDIR\${EXE}" 0 +2
  StrCpy $R9 "update"
  ; close a running copy so files can be replaced
  nsExec::Exec 'taskkill /IM "${EXE}" /F'
  Sleep 800
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources\app"
  File /r "dist\win-unpacked\*.*"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall Burrow Hub.exe"
  CreateDirectory "$SMPROGRAMS\Burrow Hub"
  CreateShortcut "$SMPROGRAMS\Burrow Hub\Burrow Hub.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico"
  CreateShortcut "$SMPROGRAMS\Burrow Hub\Uninstall Burrow Hub.lnk" "$INSTDIR\Uninstall Burrow Hub.exe"
  StrCmp $R9 "update" +2
  CreateShortcut "$DESKTOP\Burrow Hub.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\BurrowHub" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "vanir-hiem"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Uninstall Burrow Hub.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
  ; Silent installs come from the app's own updater: start it again when done.
  IfSilent 0 +2
  Exec '"$INSTDIR\${EXE}"'
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM "${EXE}" /F'
  Sleep 800
  Delete "$DESKTOP\Burrow Hub.lnk"
  RMDir /r "$SMPROGRAMS\Burrow Hub"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\BurrowHub"
  ; settings in %APPDATA%\burrow-hub are kept on purpose
SectionEnd
