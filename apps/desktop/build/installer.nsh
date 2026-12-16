; Branding / UX do instalador NSIS (electron-builder include).
; Mantém o assistente guiado com textos em português.

!macro customHeader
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
