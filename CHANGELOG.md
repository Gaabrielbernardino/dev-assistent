# Changelog

Todas as mudanças notáveis deste projeto serão documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/),
e este projeto adere a [Semantic Versioning](https://semver.org/lang/pt-BR/).

## [Unreleased]

## [0.1.8] - 2026-12-14

### Added
- Composer com `@`: anexar arquivo do projeto ou baixar URL pública (API `POST /orders/attachments/from-url` com proteção SSRF)

### Fixed
- Painel Arquivos (Solicitação): lista só editados/adicionados/removidos — leituras do agente e heartbeats deixam de aparecer como árvore falsa
- CLI Cursor: ajustes de spawn/sessão

## [0.1.7] - 2026-12-09

### Fixed
- Prompt ao selecionar Codex: não spawna mais `codex models` (usa catálogo local); JS CLIs preferem `node.exe` do sistema em vez do Electron

## [0.1.6] - 2026-12-09

### Fixed
- Flash de prompts ao usar a mesa: spawn silencioso (`windowsHide`) para CLIs; resolve PATH sem `where.exe`; cache 5 min do probe de auth; PowerShell DPAPI hidden via env

## [0.1.5] - 2026-12-09

### Fixed
- Flash de CMD ao trocar modelo/agente: shims `%AppData%\npm\*.cmd` resolvem para `.exe`/`.js` sem `cmd.exe`; PowerShell DPAPI hidden; GIT_EDITOR sem cmd

## [0.1.4] - 2026-12-09

### Fixed
- Ícone da taskbar/atalho muito pequeno (padding excessivo); ICO multi-size preenchendo ~80% do canvas

## [0.1.3] - 2026-12-09

### Fixed
- Flash de prompt CMD: orquestrador PyInstaller agora é windowed (`console=False`)

## [0.1.2] - 2026-12-08

### Fixed
- Instalador não abria: `extraResources` da API omitia `node_modules` (express e deps Nest)

## [0.1.1] - 2026-12-08

### Fixed
- Logo do header no Electron (`file://`) via asset empacotado pelo Vite
- Boot packaged: single-instance lock + log em `%APPDATA%/desktop/desktop.log`

### Changed
- Instalador Windows regenerado com mesa + API + orquestrador atualizados

## [0.1.0] - 2026-12-08

### Added
- Mesa Electron com API Nest e orquestrador Python
- Pedidos por voz/texto, confirmação de alto impacto, inbox multi-projeto
- Ciclos Orca/T3 1–4 (governança, resiliência, privacidade, métricas)
- Painel de arquivos do pedido + diff no centro
- Bootstrap de projetos (abrir pasta, clonar, em branco)
- Pipeline de produção Windows (NSIS): mesa + API + orquestrador PyInstaller embutidos
- Versionamento SemVer unificado (`version:sync` / tag `vX.Y.Z`) + CI release em tag
- Versão do app em Configurações → Geral (`app.getVersion()`)

[Unreleased]: https://github.com/Gaabrielbernardino/dev-assistent/compare/v0.1.8...HEAD
[0.1.8]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.1.8
[0.1.7]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.1.7
[0.1.6]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.1.6
[0.1.5]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.1.5
[0.1.4]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.1.4
[0.1.3]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.1.3
[0.1.2]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.1.2
[0.1.1]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.1.1
[0.1.0]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.1.0
