# Architecture Hybride, Optimisation & Passerelle Kaizen (`v0.2.0`)

## 1. Synchronisation hybride (Offline-First + File d’attente)

Study 4 fonctionne en local avec IndexedDB **`alsico-study4` (schéma v3)** :

| Object Store | Rôle |
| --- | --- |
| `syncQueue` | File hors-ligne persistante avec index unique sur `idempotencyKey`. |
| `syncRuns` | Journal des exécutions (`succeeded`, `partial`, `conflict`, `failed`) marqué `isSimulated`. |
| `optimizationDecisions` | Décisions humaines (`validated` / `rejected`) sans mutation automatique du planning. |
| `kaizenReferences` | Références de signaux préparées pour Digital Kaizen Board. |

- **Adaptateur simulé (`createSimulatedTestAdapter`)** : utilisé en prototype pour valider les relances bornées (`503`), la protection anti-doublons (`idempotencyKey`) et la détection de conflits (`409`). Toujours affiché comme **SIMULÉ — AUCUN SERVEUR RÉEL**.
- **Adaptateur HTTP cible (`createHttpSyncAdapter`)** : échoue de façon sûre (`SYNC-NOT-CONFIGURED`) tant qu’aucun endpoint ni jeton autorisé par ALSICO n’est fourni.

## 2. Recherche opérationnelle combinée

1. **Priorisation multicritère (`src/modules/optimization/retouchPrioritization.js`)**
   - 6 critères configurables : urgence livraison, charge retouche (h), sévérité défauts, risque retard, impact économique, quantité concernée (incluse uniquement si fiable).
   - Validation stricte : poids ≥ 0 et `Σ poids = 1,000`.
   - Aucun poids « officiel » inventé ; modèle neutre égalitaire clairement signalé.
   - Explication en français + re-normalisation transparente lorsque des critères manquent.
2. **Optimisation de capacité (`src/modules/optimization/capacityAllocation.js`)**
   - 3 scénarios comparables : référence chaîne d’origine, Scénario A (priorité stricte + débordement, cap 95%), Scénario B (équilibrage de charge, cap 90%).
   - Calcul de la capacité restante, des surcharges, de la charge non allouée et des OF à risque.
   - Validation / rejet explicite par l’utilisateur — aucune modification automatique du planning.

## 3. Passerelle de références vers Digital Kaizen Board

- Contrat : `alsico-study4-kaizen-signal-export v1.0.0`.
- Study 4 détecte, quantifie et référence ; Digital Kaizen Board conserve la propriété exclusive des 5 Pourquoi, Ishikawa, Kanban et PDCA.
