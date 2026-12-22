# Autonomer Lauf · 22.12.2026

## Phase 0 · Ausgangslage

- `master` bei `9316572`, lokaler Sicherungstag `pre-autonomous-run` auf diesem Stand neu gesetzt. Vor dem Lauf lagen 12 Projekt-Commits vor `origin/master`. Einzige unversionierte Datei war `task.md`, sie bleibt lokal.
- `npm run test:physics` bestanden (345 Node-Tests + 4 Vitest-Tests), `npx tsc --noEmit` und `npm run build` jeweils Exit 0. Der Build prüft zusätzlich die referenzierten TypeScript-Projekte mit `tsc -b`.
- Unter `src/core/physics/mc189/` liegen `simulation.ts` und `botAi.ts`. Im Unterordner `bedwars/` liegen `bedwarsMatch.ts`, `bedwarsMap.ts`, `bedwarsShop.ts`, `bedwarsBotAi.ts`, `bedwarsStrategy.ts`, `bedwarsNavigation.ts` und `bedwarsPath.ts`.
- Darstellung über `src/core/render/mc189Renderer.ts`, `src/ui/TrainingViewport.tsx`, `src/core/ui/GameStage.tsx` und `src/modules/bedwars/Hud.tsx`. Einstellungen in `src/core/storage/appStore.ts`. Kein Code geändert.
