# Google Workspace operations

A E treats Google Workspace as a set of owner-authorised operational services, not as
a list of OAuth buttons. The connection and account identity come from the unified
Google integration built in Prompt 16. Drive, Docs, Sheets, Slides and Forms now have
real API adapters, bounded reads, approval-gated external changes and provider
verification.

## Supported operations

| Service | Reads                                                                                                          | Approved external changes                                                                                    |
| ------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Drive   | Search by name, MIME type, folder, full text or supported Drive query; metadata; bounded text/CSV/plain export | Upload, create folder, rename, move, share with a user/group/domain, trash, restore                          |
| Docs    | Read title, text and revision                                                                                  | Create, append a section, insert/replace text, format, create lists, insert tables, rename, move             |
| Sheets  | Metadata, values, formulas, calculated values and bounded deterministic analysis                               | Create, write, append, add/rename worksheet, number format, sort                                             |
| Slides  | Read title, layout and text through the presentation record                                                    | Create an outline, add slides, update placeholder text, insert text boxes/images, reorder slides             |
| Forms   | Read form structure; retrieve/summarise responses without respondent email                                     | Create with short-answer, paragraph, multiple-choice, checkbox and dropdown questions; update info/questions |

Unsupported question types, public Drive links, binary indexing and permanent deletion
are rejected rather than silently approximated. A E uses Drive trash/restore instead
of permanent deletion.

## Scopes and Google Cloud setup

The owner configures one OAuth application in **Integrations → Google Integrations**.
Enable these APIs in the same Google Cloud project:

- Google Drive API
- Google Docs API
- Google Sheets API
- Google Slides API
- Google Forms API

The scopes are declared in `src/lib/modules/google-workspace/catalog.ts`:

- `drive` for owner-wide search and organisation.
- `documents` + `drive.file` for Docs.
- `spreadsheets` + `drive.file` for Sheets.
- `presentations` + `drive.file` for Slides.
- `forms.body`, `forms.body.readonly`, `forms.responses.readonly` + `drive.file` for Forms.

`drive.file` limits the Workspace-created file operations to files A E creates or the
owner explicitly opens through A E. A document created by A E stays private unless the
owner later shares it. The broad `drive` scope is restricted by Google and may require
OAuth app verification for non-test users.

Credentials are stored through the existing encrypted Google OAuth configuration.
Client secrets and tokens are never returned to the browser, written to logs, committed
or included in errors.

## Access flow

1. The unified Google integration supplies the account and access token.
2. The Workspace service checks every required scope before making a request.
3. Missing scopes produce `403 permission_insufficient`; no provider call is attempted.
4. A successful real provider call records `last_verified_at` on the service connection.
5. OAuth consent alone never marks a service verified.

The Workspace panel on `/integrations#workspace` shows `Ready, unverified` until a real
read/write operation succeeds. `Verify APIs` performs bounded real calls and records the
result. A service with no accessible file yet can remain unverified rather than inventing
evidence.

## Durable jobs and approvals

All external changes are durable jobs. Read operations are available synchronously to
the owner API but are also registered as job contracts where useful. Every mutating job
type has `approvalPolicy: required`.

| Job type                  | Approval | Retries |
| ------------------------- | -------- | ------- |
| `google.drive.search`     | none     | 1       |
| `google.drive.upload`     | required | 1       |
| `google.drive.organise`   | required | 0       |
| `google.docs.create`      | required | 1       |
| `google.docs.update`      | required | 0       |
| `google.sheets.read`      | none     | 1       |
| `google.sheets.update`    | required | 0       |
| `google.slides.create`    | required | 1       |
| `google.slides.update`    | required | 0       |
| `google.forms.create`     | required | 1       |
| `google.forms.update`     | required | 0       |
| `google.forms.responses`  | none     | 1       |
| `google.workspace.verify` | none     | 1       |

The hash of the exact owner-approved payload is checked by the existing Prompt 17 job
approval gateway. Mutating jobs ask for approval before the worker can run them. The
Workspace panel exposes approve/reject actions; the Job Centre exposes the same controls.

Creation jobs use a stable `appProperties.aeOperationKey` marker. A retry searches for
that marker before creating another document, spreadsheet, presentation, form, folder
or uploaded file. Update jobs deliberately have zero automatic retries because a
duplicate append or cell write cannot be proven safe after an uncertain response.

## Provider verification

A create/update is not reported as complete just because Google returned `200`. The
adapters read the resource back and check returned identifiers, content or count:

- Docs: read the document and its text.
- Sheets: read the written range back; formulas are returned separately from calculated
  values. A E never recalculates formulas locally and never claims a formula result it
  did not receive from Google.
- Slides: re-read the presentation and count slides; outline text is inserted into
  provider placeholders.
- Forms: re-read the form and item count; responses are counted from Google responses.
- Drive: return provider file metadata and permission IDs.

If a create succeeds but a requested folder move fails, the job reports the resource as
created with an explicit warning; it does not retry and create a duplicate.

## Drive indexing and memory

The owner can index a selected Drive/Docs/Sheets/Slides text export from the Workspace
panel. Indexing:

- uses the existing document store with `sourceType: drive`;
- records the Drive file id, Google MIME type and owner-selected provenance;
- bounds downloads to 2 MB and skips binary/unsupported exports;
- reuses content hashes so an unchanged source is a duplicate, not a new copy;
- removes chunks when the owner trashes a file through A E;
- offers `reconcileDriveIndex` to remove trashed or inaccessible indexed sources.

Disconnecting Google removes the relevant Drive index through the existing Google
disconnect flow. A E never mirrors Drive wholesale.

## Legacy Drive reconciliation

The earlier Drive connection (`drive_connections`) is retained. The unified Workspace
path does not silently reuse a `drive.file` token for owner-wide Drive search, because
that would return a misleading subset. It reports the legacy connection state and
requires a Google reconnect with the broad Drive scope. Existing encrypted credentials
and indexed documents are not overwritten or discarded. Legacy Drive status and
indexing controls remain readable in Settings and on the Integrations page.

## Owner API

All endpoints require the A E owner session and Google owner authorisation:

- `GET /api/workspace/status`
- `GET /api/workspace/drive/files`
- `GET /api/workspace/drive/files/:id`
- `GET /api/workspace/drive/files/:id/content`
- `GET /api/workspace/docs/:id`
- `GET /api/workspace/sheets/:id?range=...&analyze=true`
- `GET /api/workspace/presentations/:id`
- `GET /api/workspace/forms/:id`
- `GET /api/workspace/forms/:id/responses?summarize=true`
- `GET /api/workspace/jobs`
- `POST /api/workspace/jobs`
- `POST /api/workspace/verify`
- `POST /api/workspace/index`
- `POST /api/workspace/index/reconcile`

Writes use `POST /api/workspace/jobs` and the approval gateway. There is no unapproved
mutation endpoint. Every read is owner-scoped and has bounded query/range/output sizes.

## Conversation and planning

Workspace capabilities are registered in the planning catalogue. A verified Gemini
conversation can plan `google.drive.search`, `google.docs.create`, `google.sheets.read`
and the other implemented capabilities. The planning service forces task approval when
a capability has `approvalPolicy: task`; it does not rely only on the model remembering
to set `approvalRequired`. Execution adapters call the same Workspace service, so plans
and direct UI operations share one security boundary.

The chat header includes a Workspace shortcut for the operational panel. Natural
language planning still requires a usable Gemini provider; the panel is the deterministic
owner path when the model is unconfigured.

## Honest limitations

- No live Google credentials are committed or exercised by unit tests. Live status is
  verified only when the owner connects and a provider call succeeds.
- Slides uses supported predefined layouts and explicit elements; it is not a design
  engine and does not claim pixel-perfect output.
- Forms does not distribute, publish or email a form.
- Drive sharing rejects public `anyone` links and validates user/group/domain targets.
- Uploads from the UI are not implemented as a drag-and-drop surface yet; the upload job
  contract accepts bounded base64 content and the adapter supports multipart/resumable
  uploads.
- The direct owner API uses the unified Google connection. It does not fall back to a
  legacy `drive.file` token for broad Drive search.

## Tests

```bash
npx vitest run tests/unit/google-workspace-adapters.test.ts \
  tests/unit/google-workspace-service.test.ts \
  tests/unit/google-workspace-capabilities.test.ts
npm run typecheck
npm run lint
```
