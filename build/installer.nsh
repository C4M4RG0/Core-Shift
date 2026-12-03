; Script NSIS adicional — CoreShift
; A instalação e a desinstalação NÃO aplicam otimizações no Windows
; e preservam as configurações do usuário em %APPDATA%\CoreShift.

!macro customInstall
  ; Nenhuma alteração silenciosa no Windows é executada aqui.
!macroend

!macro customUnInstall
  ; Configurações e histórico em %APPDATA%\CoreShift são preservados.
!macroend
