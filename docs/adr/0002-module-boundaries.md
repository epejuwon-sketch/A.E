# ADR 0002 — Module boundaries and honest capability state

- **Status:** Accepted
- **Date:** 2026-12-08
- **Prompt:** 01

## Context

A E will eventually cover reasoning, planning, tools, memory, Drive, research, images, voice,
building, execution, previews, notifications, goals, SKILLFORGE, VIGIL, Waterflow and CARAVAN. If
those arrive as ad-hoc features, the codebase will become a tangle before the capabilities do.

## Decision

1. **Modules under `src/lib/modules/<capability>` own their contracts.** Platform concerns live in
   `src/lib/platform`; identity in `src/lib/identity`. The frontend imports only types and
   server-resolved status, never credentials.
2. **Status is a first-class type.** Providers, storage and links report
   `unconfigured | configured_unverified | connected | error`. `connected` requires a live proof.
3. **Placeholders are honest.** A store that is not connected returns empty data plus an explanatory
   status. The UI renders that explanation rather than sample data.
4. **No silent fallback.** One configured provider; failure is an error.
5. **External systems have one channel.** CARAVAN only through `CaravanApiClient`; an architecture
   test forbids database drivers in `src/`.
6. **Events, not imports, between modules.** Waterflow envelopes carry versioned typed payloads so
   modules can be extracted without rewriting call sites.

## Consequences

- Prompt 02 and later can implement a capability by filling a contract, not by redesigning the app.
- Some interfaces exist before implementations. This is deliberate and documented, not dead code:
  each has a status method and at least one test.
- Honest empty states mean the interface looks sparse in early prompts. That is preferable to
  fabricated content.
