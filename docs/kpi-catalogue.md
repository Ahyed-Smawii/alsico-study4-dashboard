# Study 4 KPI Calculation Catalogue

Every KPI in Study 4 is documented with its exact formula, unit, grain, source fields, and limitations. No fabricated default financial assumptions are ever applied silently.

| KPI | Formula | Unit | Source | Limitations / Notes |
| --- | --- | --- | --- | --- |
| **First-Pass Yield (FPY)** | `firstPass.conforme ÷ firstPass.inspected` | `%` | `qcEvents` (`mode='firstPass'`) | Event-level. Excludes reinspections to avoid double-counting. |
| **First-Pass Rework Rate** | `firstPass.retouche ÷ firstPass.inspected` | `%` | `qcEvents` (`mode='firstPass'`) | Event-level proxy for garments sent to retouch. |
| **Rejection Rate (Event Proxy)** | `(firstPass.rejete + reinspection.rejete) ÷ firstPass.inspected` | `%` | `qcEvents` | Proxy only until unique garment serial IDs prevent cross-mode ambiguity. |
| **Rework Labor Hours** | `Σ (reworkEvents × avgReworkMinutes ÷ 60)` | `h` | `qcEvents` (`outcome='retouche'`) + `costAssumptions` / `productMetadata` | Priority: defect override → product metadata → product assumption → global fallback. Returns `—` if unconfigured. |
| **Rework Labor Cost** | `Rework hours × loadedLaborRatePerHour` | `TND` (cfg) | `Rework Hours` + `costAssumptions` | Marked `ESTIMATION` unless all input parameters are flagged `isActual`. |
| **Scrap / Material Loss Cost** | `Σ (rejectEvents × scrapMaterialLossPerPiece)` | `TND` (cfg) | `qcEvents` (`outcome='rejete'`) + `costAssumptions` / `productMetadata` | Returns `—` if no material loss parameter is configured. |
| **Extra Inspection Cost** | `reinspectionEvents × extraInspectionCostPerEvent` | `TND` (cfg) | `qcEvents` (`mode='reinspection'`) + `costAssumptions` | Optional internal failure component. |
| **Internal Handling Cost** | `reworkEvents × internalHandlingCostPerRetouch` | `TND` (cfg) | `qcEvents` (`outcome='retouche'`) + `costAssumptions` | Optional internal failure component. |
| **Estimated COPQ** | `Internal Failure Costs + External Failure Costs` | `TND` (cfg) | `qcEvents` + `costAssumptions` + `externalCosts` (`returns`/`claims`/`warranty`) | **Excludes** `prevention` and `appraisal` costs, which are displayed separately. |
| **COPQ / First-Pass Event** | `COPQ ÷ firstPass.inspected` | `TND/event` | `COPQ` + `qcEvents` | Denominator is inspected first-pass events (not confirmed total output). |
| **COPQ / 1,000 Events** | `(COPQ ÷ firstPass.inspected) × 1000` | `TND/1k` | `COPQ` + `qcEvents` | Normalized intensity indicator for cross-period comparison. |
| **Rework Capacity %** | `Rework Hours ÷ Available Direct Labor Hours × 100` | `%` | `Rework Hours` + `laborCapacity` | Capacity consumed ≠ lost finished production unless displacement is proven. |
| **Equivalent Standard Minutes** | `Rework Hours × 60` | `min` | `Rework Hours` | Optional garment equivalent uses configured `standardMinuteValue` (not unverified `EQ*.xlsx`). |
| **Upcoming Rework Forecast** | `plannedQty × shrunkRate` (± `1.645 × √(p(1-p)n)`) | `pcs` | Active schedule + `qcEvents` | Empirical Bayes shrinkage (`k=20`). Labelled `SIMULATION`. |
| **Backtest MAE / RMSE** | Chronological 70/30 split error metrics | `pcs` | `qcEvents` (`firstPass`) | Zero future data leakage. Evaluates global baseline vs. product/chain shrunk rate. |
