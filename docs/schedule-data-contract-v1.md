# Schedule Data Contract — `alsico-study4-schedule-export` (v1.0.0 Provisional)

Status: **PROVISIONAL** — awaiting inspection of a real ALSICO production planning file and sign-off on mandatory fields and composite uniqueness.

## 1. Envelope

| Field | Value / Type | Description |
| --- | --- | --- |
| `format` | `"alsico-study4-schedule-export"` | Contract format identifier. |
| `schemaVersion` | `"1.0.0"` | SemVer schema version. |
| `contractVersion` | `"1.0.0"` | SemVer integration contract version. |
| `contractStatus` | `"provisional-pending-alsico-signoff"` | Explicit maturity marker. |
| `exportId` | string | Unique id for this export run (`schexp-…`). |
| `exportedAt` | ISO 8601 UTC string | Export generation timestamp. |
| `sourceApplication` | `{ id, name, version }` | `alsico-study4-dashboard`. |
| `dataOwnership` | object | Ownership, source-of-truth, no-write-back rule. |
| `exportPermissions` | object | Local export vs. external transfer policy note. |
| `scope` | `{ businessDate, productionLine, fullVersion }` | Optional slice metadata. |
| `scheduleVersion` | object | `versionId`, `revisionLabel`, `sequenceNumber`, `status`, `supersedesVersionId`, `restoredFromVersionId`, `coveredDateRange`. |
| `sourceProvenance` | object | `sourceSystem`, `fileName`, `fileType`, `sheetName`, `headerRow`, `fileSha256`, `mappingProfileId`, `importedAt`. |
| `idempotency` | object | Stable keys: `versionId`, `scheduleEntryId`, composite business key. |
| `validationSummary` | object | Row counts, errors, warnings, `qcCompatibilityCheck`. |
| `diffSummary` | object | Added / modified / unchanged / removed vs. previous active version. |
| `recordCounts` | object | `entries`, `distinctOrders`, `distinctLines`. |
| `entries` | array | Normalized `production-schedule-entry` objects. |

## 2. Entry Fields (`production-schedule-entry`)

| Field | Type | Provisional Status | Notes |
| --- | --- | --- | --- |
| `schemaVersion` | string | Always | `"1.0.0"` |
| `recordType` | string | Always | `"production-schedule-entry"` |
| `scheduleEntryId` | string | Always | Stable identifier generated at publication. |
| `businessDate` | `YYYY-MM-DD \| null` | Candidate Required (TBD) | Normalized ISO calendar date. |
| `productionLine` | `string \| null` | Candidate Required (TBD) | Canonical line label (max 60 chars for QC). |
| `productionLineRaw` | `string \| null` | Optional | Raw label before alias normalization. |
| `orderNumber` | `string \| null` | Candidate Required (TBD) | OF number (max 40 chars for QC). |
| `productReference` | `string \| null` | Candidate Required (TBD) | Article code (max 60 chars for QC; text-safe). |
| `productDesignation` | `string \| null` | Conditional | Garment label (max 120 chars for QC). |
| `dailyScheduledQuantity` | `integer \| null` | Candidate Required (TBD) | Kept strictly separate from `totalOrderQuantity`. |
| `totalOrderQuantity` | `integer \| null` | Optional | Kept strictly separate from `dailyScheduledQuantity`. |
| `sequenceInDay` | `integer \| null` | Optional | Planned sequence on that day/line. |
| `shift` | `string \| null` | Optional | Work shift if applicable. |
| `entryStatus` | `"active"` | Always | Record status inside the snapshot. |
| `sourceRowNumber` | `integer \| null` | Audit | 1-indexed source spreadsheet row. |
| `sourceExtras` | `object \| null` | Optional | User-selected preserved unmapped columns. |

## 3. Compatibility & Lifecycle

- **Minor versions (`1.x.0`):** Additive only (new optional fields). Consumers ignore unknown fields.
- **Major versions (`2.0.0`):** Required for breaking renames, deletions, or semantic changes.
- **Version status:** `published`, `superseded`, or `revoked`. Consumers must never overwrite a newer active version with a `superseded` or `revoked` export.
- **Rollback:** Implemented by creating a **new** `published` version referencing `restoredFromVersionId`.

See JSON Schema at [`contracts/schedule-export.v1.schema.json`](../contracts/schedule-export.v1.schema.json) and fictitious example at [`contracts/examples/schedule-export.example.json`](../contracts/examples/schedule-export.example.json).
