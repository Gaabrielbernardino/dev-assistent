; Branding / UX do instalador NSIS (electron-builder include).
; Mantém o assistente guiado com textos em português.

; Versões do app até a 1.0.0 atualizam chamando o instalador com /S: o app some
; por minutos, sem aviso, e não reabre. Como esse código já está instalado nas
; máquinas, a correção é aqui: o instalador novo percebe o caso (silencioso e
; rodando da pasta de updates do app) e se reabre visível, em modo atualização.
; Fica no preInit para sair antes de criar o mutex de instância única.
!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${if} ${Silent}
    ${andIf} $EXEDIR == "$APPDATA\desktop\updates"
      Exec '"$EXEPATH" --updated'
      Quit
    ${endIf}
  !endif
!macroend

; Na atualização não para na tela "Concluir": reabre o app e fecha o instalador.
; Na instalação manual mantém a tela final com "Abrir o Dev Assistant agora".
!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endIf}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function finishPagePre
    ${if} ${isUpdated}
      Call StartApp
      Abort
    ${endIf}
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_PAGE_CUSTOMFUNCTION_PRE finishPagePre
  !insertmacro MUI_PAGE_FINISH
!macroend

; Na atualização (--updated) reaproveita o modo da instalação existente, sem
; perguntar "só para mim / todos os usuários".
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${if} ${isUpdated}
      ${if} $hasPerMachineInstallation == "1"
        StrCpy $isForceMachineInstall "1"
      ${else}
        StrCpy $isForceCurrentInstall "1"
      ${endIf}
    ${endIf}
  !endif
!macroend

; Na atualização a janela de progresso fecha sozinha ao terminar (sem clique),
; sem botão extra: o app reabre via finishPagePre.
!macro customInstall
  !ifndef BUILD_UNINSTALLER
    ${if} ${isUpdated}
      SetAutoClose true
    ${endIf}
  !endif
!macroend

!macro customHeader
  !define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "Atualização concluída"
  !define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "O Dev Assistant vai reabrir sozinho."
  !define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao Dev Assistant"
  !define MUI_WELCOMEPAGE_TEXT "Este assistente instala o Dev Assistant neste computador.$\r$\n$\r$\nA mesa fica pronta para dirigir agentes de código nos seus projetos.$\r$\n$\r$\nClique em Avançar para continuar."
  !define MUI_FINISHPAGE_TITLE "Instalação concluída"
  !define MUI_FINISHPAGE_TEXT "O Dev Assistant está instalado.$\r$\n$\r$\nVocê já pode abrir a mesa e cadastrar o primeiro projeto."
  !define MUI_FINISHPAGE_RUN_TEXT "Abrir o Dev Assistant agora"
  !define MUI_UNWELCOMEPAGE_TITLE "Remover o Dev Assistant"
  !define MUI_UNWELCOMEPAGE_TEXT "Este assistente remove o Dev Assistant deste computador.$\r$\n$\r$\nSeus dados locais de projetos podem permanecer na pasta de dados do usuário."
  !define MUI_UNFINISHPAGE_TITLE "Desinstalação concluída"
  !define MUI_UNFINISHPAGE_TEXT "O Dev Assistant foi removido."
!macroend
