# Changelog

Todas as mudanças notáveis deste projeto serão documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/),
e este projeto adere a [Semantic Versioning](https://semver.org/lang/pt-BR/).

## [Unreleased]

## [0.0.9] - 2026-12-16

### Changed
- Mesa Vite movida de `apps/desk` para `apps/desktop/desk` (UI do Electron no mesmo package)
- `ask/page.tsx` dividido em componentes/hooks menores; composer e chat com menos re-renders

### Removed
- `apps/web` (landing Next.js) — LP de marketing passa a viver fora do monorepo

## [0.0.4] - 2026-12-15

### Fixed
- CI macOS: runners `macos-13`/`macos-14` → `macos-15` (arm64) + `macos-15-intel` (x64); `macos-13` aposentado deixava o job Intel na fila eterna

## [0.0.3] - 2026-12-15

### Added
- Pipeline de release macOS (DMG arm64 + x64) no CI em tag `v*` — sem notarização Apple neste beta

## [0.0.2] - 2026-12-14

### Fixed
- CI de release: inclui `apps/api/src/build` no git (estava ignorado por `build/` no `.gitignore`)

## [0.0.1] - 2026-12-14

Primeira release numerada deste repositório (versionamento reiniciado em `0.0.1`).

### Added
- Mesa Electron com API Nest e orquestrador Python
- Solicitação por texto, confirmação de alto impacto, inbox multi-projeto
- Painel de arquivos da solicitação + diff no centro
- Composer com `@`: anexar arquivo do projeto ou URL pública (com proteção SSRF)
- Pipeline Windows (NSIS) + CI de release em tag `v*`

### Fixed
- Painel Arquivos (Solicitação): lista só editados/adicionados/removidos
- Spawns de CLI sem flash de prompt; ajustes Cursor/Codex

[Unreleased]: https://github.com/Gaabrielbernardino/dev-assistent/compare/v0.0.4...HEAD
[0.0.4]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.0.4
[0.0.3]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.0.3
[0.0.2]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.0.2
[0.0.1]: https://github.com/Gaabrielbernardino/dev-assistent/releases/tag/v0.0.1
