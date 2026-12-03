# REGLAS OBLIGATORIAS DE GOBERNANZA — GESTAI

Al iniciar CUALQUIER conversación o tarea en este repositorio:
1. Lee obligatoriamente `BRIEF.md` y `docs/PROGRESS.md` antes de responder o editar código.
2. Respeta estrictamente el Stack, las Reglas Técnicas No Negociables y la sección "Módulos que NO van en v1" de `BRIEF.md`.
3. NUNCA escribas código de una fase nueva sin presentar primero en 3 líneas qué vas a hacer, qué archivos vas a tocar y esperar aprobación explícita del Product Owner.
4. Base de datos EXCLUSIVAMENTE por Supabase CLI (`supabase/migrations/`). Prohibido indicar crear tablas a mano en el panel web de Supabase.
5. Auth únicamente dentro de `src/shared/auth/` y Storage únicamente dentro de `src/shared/storage/` guardando `storage_path` relativo.
6. Jamás expongas `SUPABASE_SERVICE_ROLE_KEY`, `ZERNIO_API_KEY` ni `LLM_API_KEY` en código cliente ni en Git.
7. Nombres de tablas/columnas en inglés `snake_case`; dinero siempre en `NUMERIC(14,2)` + `currency`; RLS activo en el 100% de las tablas.
8. Antes de dar cualquier tarea por terminada: ejecuta `npx tsc --noEmit` y `npm run build`, informa si algo quedó simulado y actualiza `docs/PROGRESS.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
