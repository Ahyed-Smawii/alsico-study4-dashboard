# Study 4 Canonical Data Model

Study 4 (`alsico-study4-dashboard` v0.2.0) operates an isolated browser database (`alsico-study4`, IndexedDB schema **v2**). It never accesses `alsico-qc` directly and never writes back to ALSICO QC or Digital Kaizen Board.

## 1. Record Grains (Strict Separation)

| Concept | Study 4 Entity / Store | Primary Key | Grain | Notes |
| --- | --- | --- | --- | --- |
| Inspection Event | `qcEvents` | `eventId` | **One inspection action** | NOT a unique physical garment serial ID. A garment reworked and reinspected generates ≥2 events. |
| Annulled Event | `qcAnnulments` | `eventId` | One undone event | Authoritative exclusion list; prevents reactivation on re-import. |
| QC Import Batch | `qcImports` | `importId` | One imported JSON file | Records SHA-256 checksum, schema version, privacy audit, reconciliation counts. |
| Inspection Session | *(Ignored for counting)* | `sessionId` | Derived summary | Read-only in QC export; never summed alongside `qcEvents` to avoid double-counting. |
| Defect Occurrence | `event.defectIds[]` | `(eventId, defectId)` | One defect tag on an event | A single non-conforming event can carry multiple defect occurrences. |
| Schedule Entry | `versions[].entries[]` | `scheduleEntryId` | One planned line/OF/date row | Immutable inside a published schedule version. |
| Production Order | Derived view | `orderNumber` | One manufacturing order (OF) | Links schedule entries and QC events when identifiers match. |
| Product Metadata | `productMetadata` | `productReference` | One garment article | Stores family classification and optional rework min / scrap loss overrides. |
| Cost Assumption | `costAssumptions` | `id` | One dated parameter | Records `value`, `unit`, `effectiveDate`, `source`, `responsible`, `isActual`, optional `scopeValue`. |
| Labor Capacity | `laborCapacity` | `id` | One period (+ optional line) | Available direct labor hours denominator for rework capacity %. |
| External / Non-COPQ Cost | `externalCosts` | `id` | One dated financial line | `returns`/`claims`/`warranty` → COPQ; `prevention`/`appraisal` → reported separately. |
| Schedule Mapping Profile | `mappingProfiles` | `id` | One column template | Reusable CSV/XLSX import mapping. |
| Audit Trail | `auditLog` | `id` | One lifecycle event | Append-only (`publish`, `supersede`, `revoke`, `rollback`, `export`, `qc-export-imported`, `cost-assumption-saved`). |

## 2. Why Physical Garments Are Distinct From `eventId`

In `alsico-qc-quality-export v1.0.0`, `eventId` uniquely identifies **an inspection event**, not a tagged physical piece. Therefore:

- Study 4 **never** adds `firstPass` + `reinspection` events together as unique garments.
- `firstPass` events provide the cleanest denominator for first-pass yield (FPY), rework rate, and baseline forecasting.
- `reinspection` events are tracked separately for rework completion proxies and extra inspection costs.
- Defect occurrences are always counted separately from event counts.
