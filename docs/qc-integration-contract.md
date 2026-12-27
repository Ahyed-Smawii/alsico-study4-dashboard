# QC Integration Contract (Study 4 Perspective — Updated)

Status: **Not connected.** Neither direction performs network calls, and Study 4 **never** opens ALSICO QC's IndexedDB (`alsico-qc`).

## 1. Outbound (Future): Study 4 → ALSICO QC

- **Contract:** `alsico-study4-schedule-export` `v1.0.0` (provisional)
- **QC Field-Length Alignment** (verified read-only against `AlsicoQCDesign/src/qc/storage/orderRepository.js` v1.6.0):
  - `orderNumber` → `numeroOF` (max **40** chars)
  - `productReference` → `referenceProduit` (max **60** chars)
  - `productDesignation` → `designation` (max **120** chars)
  - `productionLine` → `ligne` (max **60** chars)
  - `dailyScheduledQuantity` vs. `totalOrderQuantity` → `quantitePlanifiee` (integer `1..100000`) — **MAPPING UNRESOLVED**; both remain separate in Study 4 exports until ALSICO confirms the operational rule.
  - `businessDate` (`YYYY-MM-DD`) → `dateInspection` (display formatting handled by QC).
- **Safety Rule for Future QC Consumer:** Incoming schedules must never delete or mutate existing QC inspection sessions or recorded events.

## 2. Inbound (Future): ALSICO QC → Study 4

- **Contract:** `alsico-qc-quality-export` `v1.0.0` (already defined in `AlsicoQCDesign/src/qc/integrations/`)
- **Required consumer rules when Phase 3 is enabled:**
  - Verify `schemaVersion` major version (`1.x.x`).
  - Deduplicate idempotently on `eventId`.
  - Treat `annulledEvents` as authoritative (never count or reactivate annulled events as defects).
  - Verify `demo-seed` records remain excluded.
  - Use `recordedAt` (ISO UTC) for period aggregation; note `eventLocalTime` reflects tablet display clock.
  - Respect privacy policy defaults (`comment`, `operatorReference`, `inspectorReference`, and photos excluded unless approved).

## 3. Prerequisites Before Any Live Connection

1. ALSICO-approved data-sharing policy and identifier handling.
2. Approved authentication and authorization mechanism.
3. Approved transport or shared deposit mechanism (no endpoint or URL is defined here).
4. Written resolution of `dailyScheduledQuantity` vs. `totalOrderQuantity` and revision replacement scope.
