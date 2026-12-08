# A E — repository guide for agents

## What this is

A E is a personal AI assistant built over 30 prompts. This repository is at **Prompt 01
(foundation)**. Do not restart the project or replace completed work; build on it.

## Commands

```bash
npm install
npm run dev          # http://localhost:3000
npm run build
npm run lint         # ESLint flat config, type-aware
npm run typecheck
npm run test         # Vitest (unit + component)
npm run build && npm run test:e2e   # Playwright: iPhone XR, Android, iPad, desktop
npm run check:env
```

## Conventions

- TypeScript strict with `noUncheckedIndexedAccess`; no `any`, no non-null assertions outside tests.
- Every module exports contracts first; implementations report honest state (`unconfigured`,
  `configured_unverified`, `connected`) and never claim a connection that was not verified.
- No silent provider fallback. Gemini is the only configured provider.
- Server-only code imports `server-only` (cookies) or lives under `src/lib/platform` and modules.
- Secrets only in the server environment. Never `NEXT_PUBLIC_*` for anything sensitive.
- CARAVAN is a separate system. Only `src/lib/modules/caravan` may talk to it, and only over HTTP.
  Never add a database driver to this repository.
- UI: use design tokens in `src/design/tokens.css`. Do not hard-code colours, spacing or motion.
- New UI must work at 414 × 896 first, then tablet (768) and desktop (1024+).
- Any control that is not functional must be disabled with a visible, honest explanation.

## Layout

- `src/app/(app)/*` — five destinations: chat, integrations, history, settings, caravan.
- `src/app/api/*` — health, session, caravan status.
- `src/lib/modules/*` — intelligence, conversation, memory, tools, integrations, caravan, waterflow.
- `src/lib/identity/*` — HMAC sessions, roles, authz.
- `src/lib/platform/*` — env validation, structured logger, errors, HTTP guards, rate limiter.
- `src/design/*` — tokens and component CSS.

## Known state (Prompt 01)

- Gemini generation is intentionally unavailable; verification is Prompt 03.
- Conversation and memory stores are unconfigured placeholders with real contracts.
- No authentication provider yet: dev-only sessions exist behind `A_E_ALLOW_DEV_SESSION` and are
  structurally impossible in production. CARAVAN requires the `admin` role.
- Waterflow bus is in-process only.

## Testing expectations

- Unit tests for every platform/module contract (`tests/unit`).
- Component tests for interactive surfaces (`tests/component`).
- Playwright covers routes, horizontal overflow, safe areas, tap targets and security headers
  (`tests/e2e`). Keep all four viewport projects green.
