# ALSICO Study 4 — Data Exploitation Dashboard & Schedule Platform

Standalone React + Vite application for **Study 4** (`C:\Users\Agust\Desktop\ALSICO\app\AlsicoStudy4Dashboard\`), completely independent from `AlsicoQCDesign` and the existing Digital Kaizen Board.

## Current Scope (`v0.1.0`)

- **Schedule Management (Active):**
  1. Upload approved `.csv`, `.xlsx`, or `.xls` planning files (processed locally, never uploaded to any server).
  2. Auto-detect sheets, header row, CSV encoding (UTF-8 / Windows-1252), delimiter, and SHA-256 fingerprint.
  3. Preview raw rows with original 1-indexed spreadsheet row numbers.
  4. Map source columns to configurable internal fields with provisional auto-suggestions and reusable **mapping profiles**.
  5. Validate dates (ISO, DMY/MDY ambiguity, Excel serials), lines, OF numbers, references, quantities, duplicates, and cross-row consistency.
  6. Generate detailed filterable validation reports (downloadable as CSV).
  7. Preview structural diffs against the active schedule version (Added / Modified / Unchanged / Removed).
  8. Publish immutable schedule versions into Study 4's isolated IndexedDB (`alsico-study4`).
  9. Maintain append-only audit events (`version-published`, `version-superseded`, `version-revoked`, `version-rolled-back`, `export-downloaded`).
  10. Export normalized JSON (`alsico-study4-schedule-export` `v1.0.0`).
- **Truthful Empty States (Future Modules):** Overview, QC Data Intake, Data Readiness, and Data Exploration are prepared without fake KPIs, fake schedules, or unvalidated AI predictions.

## Strict Boundaries

- Never accesses `AlsicoQCDesign` IndexedDB (`alsico-qc`).
- Does not connect to Divatex or any external API/server.
- Does not use the seven `EQ*.xlsx` line-balancing engineering files as planning imports.
- Synthetic fixtures live **only** under `tests/fixtures/` for automated testing.

## Commands

```bash
npm install
npm run fixtures   # generate synthetic CSV/XLSX test fixtures
npm test           # run automated unit & integration tests
npm run dev        # start local dev server (default port 5174)
npm run build      # production build to dist/
```

## Documentation

- [Architecture](docs/architecture.md)
- [Schedule Data Contract v1.0.0](docs/schedule-data-contract-v1.md)
- [QC Integration Contract (Updated)](docs/qc-integration-contract.md)
- [Unresolved ALSICO Requirements](docs/unresolved-requirements.md)
