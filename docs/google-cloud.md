# Google Cloud and Firebase operations

Prompt 20 adds an owner-only Google Cloud boundary. It reads Cloud projects, enabled APIs,
resources, builds, logs, metrics, IAM and billing metadata with the existing Google OAuth
connection. Mutations use a separate server-only operations credential and require approval of the
exact payload.

The module is `src/lib/modules/google-cloud`. It is deliberately separate from `google-workspace`
and `google-personal`: Cloud changes infrastructure, so its risk boundary, credential strategy and
verification rules differ.

## Honest state

| State                     | Meaning                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `not_connected`           | No Google OAuth connection exists. Reads are blocked.                                  |
| `permission_insufficient` | The connection exists but the required Cloud read scope was not granted.               |
| `connected_unverified`    | The scope is present. No real Cloud provider call has yet confirmed access.            |
| `connected`               | A real provider call succeeded. `verified` is true only in this state.                 |
| `expired`                 | A stored service record reports an expired token. The account token may still refresh. |

A project listing is metadata, not proof that an application is healthy or deployable. A build is
not a deployment. A Cloud Run deployment is verified only when a read-back shows a ready revision.
Firebase project registration is not proof that Authentication, Firestore, Hosting or Storage works.
Missing monitoring or logging evidence is reported as unknown, never healthy.

## Credentials

Reads use the owner Google OAuth connection and these scopes:

- `cloud-platform.read-only`
- `run.readonly`
- `devstorage.read_only`
- `monitoring.read`
- `logging.read`
- `firebase.readonly`
- `cloud-billing.readonly`

The owner must enable the corresponding APIs in the Google Cloud project. A missing scope or API is
reported as blocked. OAuth consent alone never marks a Cloud service verified. Scope strings were
checked against the official Google OAuth 2.0 scope reference:
<https://developers.google.com/identity/protocols/oauth2/scopes>. Cloud Run uses the narrower
`run.readonly` scope rather than the broad Cloud Platform read scope.

Mutations use `GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON`, a server-only service-account key. It is never
returned to the browser or written to logs. A missing or invalid key blocks mutations while reads
remain available. Grant only the roles required for the operations the owner intends to use.

`GOOGLE_CLOUD_PROJECT_ALLOWLIST` optionally restricts project IDs. When set, every project-scoped
call checks the allowlist before any provider call, Firebase project listings are filtered to
allowed projects, and bucket operations resolve the bucket's `projectNumber` before reading,
uploading, creating a folder or deleting. Bucket checks use the active credential, so both the OAuth
read identity and the operations service account need `resourcemanager.projects.get` when the
allowlist is enabled. An invalid project ID in the
allowlist is a configuration error; the service refuses to start rather than silently running
unrestricted.

## Read capabilities

| Capability  | Provider APIs                                                  | Boundary                                                       |
| ----------- | -------------------------------------------------------------- | -------------------------------------------------------------- |
| Projects    | Resource Manager v1, Service Usage v1                          | List, inspect and enabled-API state only                       |
| Resources   | Cloud Run, Storage and Build adapters                          | Region is explicit; no default region is assumed               |
| Cloud Run   | Cloud Run Admin v1                                             | Services and revisions; no public-access changes               |
| Storage     | Cloud Storage JSON API                                         | Bucket/object metadata, 5 MB bounded download                  |
| Cloud Build | Cloud Build v1                                                 | Build history and build evidence                               |
| Monitoring  | Cloud Monitoring v3                                            | Time series, alert policies, uptime checks, metric descriptors |
| Logging     | Cloud Logging v2                                               | Bounded search, severity filter, secret and email redaction    |
| IAM         | Resource Manager IAM                                           | Read policy and findings; never changes IAM                    |
| Billing     | Cloud Billing v1                                               | Project billing association metadata; no prices or charges     |
| Firebase    | Firebase Management v1beta1, Hosting v1beta1                   | Projects, apps, sites and releases                             |
| Firestore   | Firestore Admin v1                                             | Database/index metadata and one exact document path            |
| Incidents   | Build, Run, Logging, Monitoring, Firebase and Hosting evidence | Facts, inferences, unknowns and recommendations are separated  |

## Mutations

Every mutation is a durable job with `approvalPolicy: required`:

- `google.cloud.run.deploy`
- `google.cloud.run.rollback`
- `google.cloud.storage.upload` (2 MB limit)
- `google.cloud.storage.folder.create`
- `google.cloud.storage.delete`
- `google.cloud.builds.create`

The job records the exact payload. Approval is bound to that payload hash. After the provider call,
the handler re-reads the affected resource where possible and records `verified`. A failed read-back
does not trigger a blind retry. Deletes require the object to be absent to be verified. Deployments
require a ready revision. A build has no automatic deployment.

No operation changes IAM, billing, public access, security rules or Firebase configuration. There is
no recursive bucket deletion, no collection scan and no whole-database export.

## API surface

Owner session plus `requireGoogleOwner` is required for every route. All responses are `no-store`.

- `GET /api/cloud/status`
- `POST /api/cloud/verify`
- `GET|POST /api/cloud/jobs`
- `GET /api/cloud/projects`
- `GET /api/cloud/projects/[projectId]`
- `GET /api/cloud/resources?projectId&region`
- `GET /api/cloud/run?projectId&region`
- `GET /api/cloud/storage?projectId`
- `GET /api/cloud/storage/download?bucket&objectName`
- `GET /api/cloud/builds?projectId`
- `GET /api/cloud/monitoring?projectId`
- `GET /api/cloud/logging?projectId&severity&filter`
- `GET /api/cloud/iam?projectId`
- `GET /api/cloud/billing?projectId`
- `GET /api/cloud/firebase?projectId`
- `GET /api/cloud/firestore?projectId&documentPath`
- `GET /api/cloud/hosting?projectId`
- `GET /api/cloud/incidents?kind=deployment|service|firebase&projectId`

`POST /api/cloud/jobs` accepts an operation plus input. The payload is validated by the job schema,
the project allowlist and the current readiness state. A read job requires the matching read service
to be usable. A mutation job requires the operations credential.

## Verification

`POST /api/cloud/verify` accepts an optional `serviceId` and `projectId`. With `operations: true` it
authenticates the service account and lists one project through Resource Manager, proving the
operations credential can reach the Cloud API. Otherwise it performs a real bounded provider call
and records the service as verified only on success. Cloud Run verification requires `region` and
`serviceName`.

## Known limitations

- OAuth Cloud reads depend on the owner's real Google permissions and enabled APIs.
- The operations service account is not provisioned by this prompt.
- IAM, billing and Firebase configuration writes are intentionally absent.
- Hosting reachability probes only Firebase `*.web.app` and `*.firebaseapp.com` URLs; custom domains
  are reported as not probed.
- Logging and monitoring searches are bounded to 24-hour windows and capped result sizes.
- Firestore document reads are one exact even-segment path at a time; no query or collection scan.
