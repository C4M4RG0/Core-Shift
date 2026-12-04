; Script NSIS adicional — CoreShift
; A instalação e a desinstalação NÃO aplicam otimizações no Windows
; e preservam as configurações do usuário em %APPDATA%\CoreShift.

!macro customInit
  ; Proteção anti-conflitos: exige a desinstalação da versão anterior antes de instalar a nova.
  ClearErrors
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "UninstallString"
  ReadRegStr $R1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayVersion"
  ReadRegStr $R2 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "InstallLocation"

  ${If} $R0 == ""
    ReadRegStr $R0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "UninstallString"
    ReadRegStr $R1 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayVersion"
    ReadRegStr $R2 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "InstallLocation"
  ${EndIf}

  ${If} $R0 != ""
    ${If} $R1 == ""
      StrCpy $R1 "anterior"
    ${EndIf}

    MessageBox MB_YESNO|MB_ICONEXCLAMATION \
      "Foi detectada uma instalação existente do CoreShift ($R1).$\r$\n$\r$\nPara evitar conflitos entre versões, é obrigatório desinstalar a versão antiga antes de instalar a nova.$\r$\n(Suas configurações, backups e histórico em %APPDATA%\CoreShift serão preservados.)$\r$\n$\r$\nDeseja executar o desinstalador da versão antiga agora?" \
      IDYES run_old_uninstaller IDNO cancel_conflict

    run_old_uninstaller:
      ${If} $R2 != ""
        ExecWait '$R0 _?=$R2'
      ${Else}
        ExecWait '$R0'
      ${EndIf}

      ; Reconfirma se a versão anterior realmente foi removida antes de liberar a instalação
      ReadRegStr $R3 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "UninstallString"
      ${If} $R3 == ""
        ReadRegStr $R3 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "UninstallString"
      ${EndIf}

      ${If} $R3 != ""
        MessageBox MB_OK|MB_ICONSTOP \
          "A versão anterior do CoreShift ainda está instalada.$\r$\nA nova instalação foi interrompida para evitar conflitos."
        Abort
      ${EndIf}
      Goto done_conflict_check

    cancel_conflict:
      MessageBox MB_OK|MB_ICONINFORMATION \
        "Instalação cancelada. Desinstale a versão anterior do CoreShift antes de instalar a nova versão."
      Abort

    done_conflict_check:
  ${EndIf}
!macroend

!macro customInstall
  ; Nenhuma alteração silenciosa no Windows é executada aqui.
!macroend

!macro customUnInstall
  ; Configurações e histórico em %APPDATA%\CoreShift são preservados.
!macroend
