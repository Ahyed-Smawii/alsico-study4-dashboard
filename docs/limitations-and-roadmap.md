# Limitations & Future Integration Roadmap

## 1. Current Technical & Data Limitations

1. **No physical garment identity**: `alsico-qc-quality-export v1.0.0` identifies inspection events, not individual garments. Exact closed-loop piece disposition and verified pending WIP queues cannot be reconstructed solely from current QC exports.
2. **No authorized production output denominator**: Actual output (e.g. from DIVA) is not connected. Do not connect to Divatex without explicit management, security, and technical authorization.
3. **No unverified Excel engineering imports**: The seven `EQ*.xlsx` assembly/line-balancing files outside Study 4 are not treated as daily schedules or verified SMVs.
4. **No product profitability calculation**: Requires authorized revenue/transfer prices and full absorption cost records.
5. **No live network sync**: Study 4 is strictly local/offline (`alsico-study4` IndexedDB v2). All QC exports and schedules enter through explicit manual file uploads.
6. **Gated Machine Learning**: Decision Trees, Random Forest, and Gradient Boosting are intentionally deferred until Study 4 holds at least `500` validated first-pass events across `30` distinct production days. Current forecasting uses transparent statistical baselines with chronological holdout backtesting.
7. **Statistical anomalies are non-causal**: Anomaly alerts indicate deviations worth investigating; root-cause analysis (5 Whys, Ishikawa, PDCA, SPC) belongs in Digital Kaizen Board.

## 2. Recommended Next Steps (Once Authorized Real Data Arrives)

1. Validate one real anonymized ALSICO planning file (CSV/XLSX) and finalize `dailyScheduledQuantity` vs. `totalOrderQuantity` mapping + composite uniqueness rule.
2. Validate one real pilot `alsico-qc-quality-export` JSON file from a workshop tablet.
3. Populate Finance-approved hourly labor rate, average retouch duration by product/defect, and material scrap loss per piece in the Assumptions Register.
4. Collect monthly available direct labor hours per production chain.
5. Evaluate offline Python/scikit-learn ML benchmarking (Decision Tree, Random Forest, Gradient Boosting) once ≥500 validated first-pass events and ≥30 production days are reached.

## 3. Milestone Update (`v0.2.0` — Hybrid Sync & Optimization)

- Hybrid sync currently operates exclusively through `createSimulatedTestAdapter` (zero live server or Divatex endpoint configured).
- Default equal prioritization weights are an unapproved neutral template; ALSICO Management & Industrial Engineering must validate official weights before operational use.
- Capacity allocation heuristics are fast, transparent, and explainable for workshop supervision; future industrial deployment with >200 concurrent OFs and complex skill matrices can plug an MILP/CP-SAT solver behind the same `runCapacityAllocationScenario` contract.
- Kaizen integration exports JSON signal references; zero duplicated PDCA/5 Whys/Ishikawa logic exists in Study 4.
