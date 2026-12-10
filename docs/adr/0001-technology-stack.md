# ADR 0001 — Technology stack

- **Status:** Accepted
- **Date:** 2026-12-08
- **Prompt:** 01

## Context

A E needs one responsive interface, server-side secrets, an API surface, provider abstraction,
background work later, and low operating cost. It must be maintainable across 30 prompts and must
not inherit the previous E.V. stack by default.

## Decision

- **Next.js 15 (App Router) + React 19 + TypeScript (strict).** One deployable serves the interface
  and the API, so there is no duplicated infrastructure between frontend and backend. Server
  components keep provider status and secrets on the server. Route handlers provide a real backend
  boundary without a second service.
- **Tailwind CSS v4 with CSS custom-property tokens.** Utilities for layout, a token layer for
  identity. No component kit, because the visual direction is specific and a kit would fight it.
- **Zod** for environment and request validation. One schema style across boundaries.
- **Vitest + Testing Library** for unit and component tests; **Playwright** for viewport, overflow
  and security-header tests across four device profiles.
- **ESLint 9 flat config with type-aware rules + Prettier.** Strictness is enforced in CI.
- **No database driver.** Persistence arrives with its own prompt; CARAVAN is HTTP-only.
- **Three.js + `isolated-vm` for 3D Studio (Prompt 28).** Three.js is the smallest mature browser
  WebGL stack with GLTF/OBJ exporters and no framework lock-in. `isolated-vm` provides a real V8
  isolate for owner/Gemini-authored procedural scripts; `node:vm` was rejected because it is not a
  security boundary. `isolated-vm` 7 requires Node 24, so the runtime floor moved from 22.5 to 24.

## Consequences

- A single process is cheap to run and simple to reason about. Extraction to a worker or service is
  possible later because modules already have contracts.
- Next.js majors move quickly; upgrades are planned work, covered by the test suite and Dependabot.
- Tailwind v4 is newer than v3; the project uses it only through tokens and a small utility surface,
  so the blast radius of a future change is small.

## Alternatives considered

- **Vite SPA + separate Fastify API.** Two deployables, duplicated auth and configuration, and no
  server-rendered provider state. Rejected as premature.
- **Remix / SvelteKit.** Viable, but less familiar tooling for the maintainer and no advantage for
  this interface.
- **A component kit (MUI, shadcn).** Faster to start, harder to make feel bespoke; adds dependencies
  the design does not need.
- **Reusing the old E.V. stack.** Explicitly rejected: A E is a new application.
