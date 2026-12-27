# Study 4 Architecture

## 1. Repository Isolation

`AlsicoStudy4Dashboard` is a standalone React 18 + Vite application located in its own folder, completely decoupled from:

- `AlsicoQCDesign` (separate tablet inspection app, owns `alsico-qc` IndexedDB)
- Digital Kaizen Board (separate existing app)
- Company systems such as Divatex (not authorized, not connected)

Study 4 maintains its **own** browser database (`alsico-study4`, schema v1) with four object stores:

| Store | Purpose | Mutability |
| --- | --- | --- |
| `meta` | `activeVersionId`, `fieldConfig`, `lineAliases`, `schema` | Key-value config |
| `versions` | Schedule versions & normalized entries | Content immutable; only status transitions (`published` → `superseded` / `revoked`) |
| `auditLog` | Lifecycle trail (`publish`, `supersede`, `revoke`, `rollback`, `export`) | Append-only |
| `mappingProfiles` | Saved provisional column-mapping templates | User-managed |

## 2. Module Boundaries

```text
src/
├── config/                     # App metadata, provisional field catalog, truthful integration status
├── modules/
│   ├── schedule-import/        # SHA-256, CSV parser (BOM/encoding/delim), XLSX/XLS parser
│   ├── column-mapping/         # Header auto-matcher, saved profiles, row transformer + sourceExtras
│   ├── validation/             # Deterministic date parser, VAL-* rules, QC compatibility, CSV report
│   ├── schedule-versioning/    # Diff engine, immutable version builder, audit event builder
│   ├── schedule-export/        # alsico-study4-schedule-export v1.0.0 JSON builder & downloader
│   ├── qc-data-intake/         # Disabled read-only spec for alsico-qc-quality-export v1.0.0
│   └── analytics/              # Readiness register & unconfigured future analysis proposals
├── storage/                    # Study 4's isolated IndexedDB repository
├── components/                 # Shared industrial UI shell, badges, modals, toasts
└── screens/                    # Overview, Schedule Management wizard/panels, QC Intake, Readiness, Exploration, Settings
```

## 3. Security & Parsing Hardening Notes

- Uploads are parsed **strictly client-side**; no file bytes leave the workstation.
- Upload guardrails enforce approved extensions (`.csv`, `.xlsx`, `.xls`) and max size (`15 MB`).
- Spreadsheet parsing uses `xlsx` (`raw: true`, `cellDates: false`) to prevent timezone off-by-one shifts and formula execution. Future server-side deployment should evaluate keeping parser dependencies patched or moving parsing to an isolated backend worker.
- No secrets, API keys, endpoints, or external trackers exist in this codebase.

## 4. Schema v3 — Hybrid Sync, Optimization & Kaizen Bridge (`v0.2.0`)

Added in the next development milestone:
- `src/modules/sync/` — versioned contracts (`alsico-study4-sync-envelope v1.0.0`), simulated test adapter, fail-closed HTTP target stub, retry/idempotency/conflict engine.
- `src/modules/optimization/` — configurable retouching order prioritization and multi-scenario capacity allocation engine.
- `src/modules/kaizen-bridge/` — reference-based signal contract (`alsico-study4-kaizen-signal-export v1.0.0`).
- IndexedDB v3 stores: `syncQueue`, `syncRuns`, `optimizationDecisions`, `kaizenReferences`.
- See [hybrid-sync-and-optimization.md](hybrid-sync-and-optimization.md).
