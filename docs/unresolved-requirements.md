# Unresolved ALSICO Requirements Register

These decisions remain open and must **not** be invented or assumed inside Study 4.

## A. Real Planning Document & Field Rules
1. Provide a real (or anonymized) production schedule CSV/Excel sample file.
2. Confirm whether multiple planning file templates exist (daily vs. weekly, per workshop/client).
3. Finalize which fields are strictly mandatory vs. optional.
4. Confirm whether `dailyScheduledQuantity` or `totalOrderQuantity` maps to QC `orders.quantitePlanifiee`.
5. Confirm whether `productDesignation` comes from the planning file or a separate master table.
6. Confirm whether `shift` applies to Sahline production lines.
7. Confirm official formats/patterns for `orderNumber` (`OF`), `productReference`, and `productionLine`.

## B. Schedule Versioning & Operational Behavior
8. Can the same `orderNumber` run on multiple lines on the same day or appear multiple times per line (e.g., size splits)? Defines the exact composite uniqueness key and duplicate severity (`warning` vs. `error`).
9. When uploading a revised file, should it replace **only covered dates** or the **full active schedule**?
10. What happens in QC when a scheduled OF is removed or rescheduled mid-day?
11. Which roles may upload, validate, publish, revoke, or roll back schedule versions?

## C. Ecosystem & Data Sources
12. Preferred delivery method to QC tablets (manual approved JSON import vs. future centralized deposit point).
13. Confirm whether Study 4 should ingest outputs from the already-developed **Digital Kaizen Board**.
14. Confirm whether any of the 7 `EQ*.xlsx` engineering/balancing files should ever be used as SMV reference inputs (and which version is authoritative).
15. Confirm whether an approved export of actual production output (DIVA) is available. No direct Divatex connection is permitted without explicit authorization.

## D. Governance, Privacy & Analytics
16. Data-sharing policy for QC `operatorReference`, `inspectorReference`, and `comment` fields (default: excluded).
17. Retention period for archived schedule versions and imported QC exports.
18. Target hosting environment and approved authentication method.
19. Approved Study 4 KPI definitions and reporting priorities.
20. Minimum inspection sample size (`n`) required before displaying quality/defect rates.
