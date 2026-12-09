# Controlled development environment

The development module gives A E a real, bounded place to create project files, run approved
commands, inspect failures, execute tests and verify artifacts. It is not a general shell. Every
operation is owner-scoped, recorded and executed through a documented contract.

## Boundaries

| Concern               | Implementation                                                         |
| --------------------- | ---------------------------------------------------------------------- |
| Workspace storage     | `src/lib/modules/development/workspace/service.ts` + SQLite repository |
| Path policy           | `policies/paths.ts`, `policies/files.ts`                               |
| Command policy        | `policies/commands.ts`, `commands/runner.ts`                           |
| Dependency inspection | `policies/dependencies.ts`                                             |
| Execution adapters    | `adapters/index.ts`, called by the planning execution gateway          |
| Environment status    | `environment/status.ts`                                                |
| Preview contract      | `environment/preview.ts`                                               |
| API                   | `src/app/api/development/**`                                           |
| UI                    | Settings → Development workspaces; Chat plan task "Run task"           |

Workspace files never live inside `src/`. The default root is `.data/workspaces`; production should
point `A_E_WORKSPACES_ROOT` at a dedicated writable volume outside the application tree.

## File policy

- Paths are relative, forward-slash separated and canonicalised. `..`, absolute paths, NUL bytes,
  control characters and overlong paths are rejected.
- Protected names (`.env`, `.env.*` except `.env.example`, `.git`, private keys, credentials, the
  application database, dependency directories) are rejected.
- Only UTF-8 text files are supported. NUL-containing and known binary extensions are rejected.
- Symlinks are rejected on create, replace, read, rename and copy. Canonical paths must remain under
  the workspace root.
- Each workspace has a storage cap, a file/directory cap and a per-file cap. An owner can hold at
  most 20 workspaces, bounding total disk use.
- Writes are serialised per workspace. Replace and edit accept `expectedHash`; a mismatch returns a
  conflict instead of overwriting a concurrent change.
- Every successful write creates a content-addressed revision. Restore creates a new revision; it
  does not rewrite history.

## Command policy

Commands are fixed definitions, not arbitrary strings:

| Id                     | Executable | Purpose                                                  |
| ---------------------- | ---------- | -------------------------------------------------------- |
| `node.version`         | `node`     | Check the Node.js runtime version.                       |
| `npm.version`          | `npm`      | Check the npm version.                                   |
| `project.lint`         | `npm`      | Run the workspace `lint` script without lifecycle hooks. |
| `project.typecheck`    | `npm`      | Run the workspace `typecheck` script.                    |
| `project.test`         | `npm`      | Run the workspace `test` script.                         |
| `project.build`        | `npm`      | Run the workspace `build` script.                        |
| `project.format-check` | `npm`      | Run the workspace `format:check` script.                 |

The runner checks the command id, executable, arguments, workspace state and project manifest before
starting anything. Unknown ids are recorded as `blocked` with `command_rejected`. Commands requiring
a `package.json` script are blocked when the script is absent.

## Docker isolation

The `DockerCommandRunner` starts a one-shot container with:

- `--network none`
- a read-only container root
- a non-root user
- memory, CPU and PID limits
- a wall-clock timeout with forced removal
- only the workspace mounted at `/workspace`
- a sanitised environment (`NODE_ENV`, `PATH`, `HOME`, optional `DOCKER_HOST`)

If the daemon, image or socket is unavailable, the process is recorded as `blocked` with
`sandbox_unavailable` and nothing is executed on the host. There is no host fallback.

For local verification in an environment where Docker requires an explicit socket:

```bash
sudo -n dockerd --iptables=false --bridge=none \
  --data-root /tmp/ae-docker-data --exec-root /tmp/ae-docker-exec \
  --host unix:///tmp/ae-docker.sock
sudo chmod 666 /tmp/ae-docker.sock
docker --host unix:///tmp/ae-docker.sock pull node:24-alpine

A_E_DEVELOPMENT_DOCKER_HOST=unix:///tmp/ae-docker.sock \
A_E_DEVELOPMENT_IMAGE=node:24-alpine \
npx vitest run tests/unit/development-docker.integration.test.ts
```

The integration test is skipped unless `A_E_DEVELOPMENT_DOCKER_HOST` is set.

## Isolated previews

`development.preview.*` builds a private, tokenized preview from a workspace. The Docker
provider serves static output from a read-only bind mount with no network, a non-root user,
memory/CPU/PID limits and a TTL. The app proxies preview requests through
`/api/preview/[token]/...`; preview documents run in a sandboxed opaque origin with a strict
CSP. Access tokens are capability URLs with an expiry, and verification grants are separate.

Browser verification runs Playwright against five viewports (iPhone XR, Android phone, iPad,
desktop and landscape), records screenshots, and reports page errors, console errors and
failed local assets. It is evidence of a rendered page at that moment, not feature or
accessibility certification.

```bash
A_E_DEVELOPMENT_DOCKER_HOST=unix:///tmp/ae-docker.sock A_E_PREVIEW_PROVIDER=docker npx vitest run tests/unit/preview-docker.integration.test.ts
```

The preview E2E suite is opt-in because it needs Docker:

```bash
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 \
A_E_PREVIEW_E2E=1 \
npx playwright test tests/e2e/preview.spec.ts
```

## Execution adapters

Installed capability adapters:

- `development.workspace.create`
- `development.workspace.inspect`
- `development.workspace.close`
- `development.file.create`
- `development.file.read`
- `development.file.edit`
- `development.file.list`
- `development.file.revisions`
- `development.command.run`
- `development.process.inspect`
- `development.process.cancel`
- `development.artifact.inspect`

The capability catalogue also exposes `development.preview` and
`development.dependency.install`; they remain non-runnable until their contracts are implemented.
`development.dependency.install` is deliberately blocked in this prompt.

They are invoked only by `createExecutionGateway()`. The gateway enforces plan status, task status,
capability availability and fresh task approval before calling an adapter. A task approval is
consumed before execution to prevent replay. If the adapter cannot verify its result, the gateway
records failure rather than success.

Commands cannot be started from the Settings panel or a direct command endpoint. Use a plan task
with the `development.command.run` capability and an approved task. This preserves the approval and
idempotency boundary.

## API

All routes require an authenticated session, return `cache-control: no-store`, and validate input.

| Method | Route                                                           | Purpose                             |
| ------ | --------------------------------------------------------------- | ----------------------------------- |
| GET    | `/api/development/status`                                       | Honest environment status           |
| GET    | `/api/development/commands`                                     | Allowlisted command catalogue       |
| GET    | `/api/development/workspaces`                                   | List owner workspaces               |
| POST   | `/api/development/workspaces`                                   | Create a workspace                  |
| GET    | `/api/development/workspaces/:id`                               | Workspace detail and files          |
| PATCH  | `/api/development/workspaces/:id`                               | Close a workspace (retains files)   |
| GET    | `/api/development/workspaces/:id/files`                         | List files                          |
| POST   | `/api/development/workspaces/:id/files`                         | Create a file or directory          |
| GET    | `/api/development/workspaces/:id/file?path=`                    | Read a file and hash consistency    |
| PUT    | `/api/development/workspaces/:id/file`                          | Replace a file                      |
| PATCH  | `/api/development/workspaces/:id/file`                          | Edit by exact text replacement      |
| POST   | `/api/development/workspaces/:id/file`                          | Rename or copy a file               |
| GET    | `/api/development/workspaces/:id/manifest`                      | Deterministic file manifest         |
| GET    | `/api/development/workspaces/:id/revisions?path=`               | File revisions                      |
| POST   | `/api/development/workspaces/:id/revisions/:revisionId/restore` | Restore a revision                  |
| GET    | `/api/development/workspaces/:id/artifacts`                     | List artifacts                      |
| POST   | `/api/development/workspaces/:id/artifacts`                     | Register an artifact                |
| GET    | `/api/development/artifacts/:id`                                | Inspect integrity; `?content=true`  |
| GET    | `/api/development/workspaces/:id/processes`                     | List command processes              |
| GET    | `/api/development/processes/:id`                                | Inspect a process and output        |
| POST   | `/api/development/processes/:id/cancel`                         | Cancel a running process            |
| GET    | `/api/development/workspaces/:id/dependencies`                  | Inspect declared dependencies       |
| GET    | `/api/development/workspaces/:id/audit`                         | Recent workspace audit events       |
| POST   | `/api/plans/:id/tasks/:taskId/execute`                          | Approved task execution entry point |

## Dependencies

`inspectDependencies()` reads `package.json`, `requirements.txt`, `pyproject.toml` and common lock
files. It reports declared packages, scripts and risky lifecycle hooks. It never installs packages.
`npm.install` requires an `npm.install` task approval and uses `--ignore-scripts`; arbitrary package
names cannot be supplied through the command API.

## Honest limitations

- Preview is a contract only. No preview server or public URL is started.
- No browser automation, screenshot capture or visual regression is implemented yet.
- The command catalogue is intentionally small. Extending it requires a policy change and tests.
- Docker availability is environment-dependent. A blocked runner is reported as blocked.
- The workspace root is not encrypted at rest; host and volume access controls apply.
