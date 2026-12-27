/**
 * Synchronization Adapters for Study 4 Hybrid Architecture.
 *
 * CRITICAL HONESTY RULE:
 * - No live server URL, API key, or Divatex endpoint is invented.
 * - `createSimulatedTestAdapter()` runs strictly in memory and MUST be labeled:
 *   "SIMULATION — NO LIVE SERVER"
 * - `createHttpSyncAdapter()` is the industrial target interface that fails closed
 *   until an authorized endpoint and authentication token are explicitly supplied.
 */

export function createSimulatedTestAdapter({
  initialRemoteRevisions = {},
  initialProcessedKeys = [],
  failNextAttemptsByKey = {},
} = {}) {
  const processedKeys = new Set(initialProcessedKeys);
  const remoteRevisions = new Map(Object.entries(initialRemoteRevisions));
  const failureBudget = new Map(Object.entries(failNextAttemptsByKey));

  return {
    mode: 'simulated-test-adapter',
    isSimulated: true,
    label: 'Adaptateur de test simulé (aucun serveur réel)',

    async pushEnvelope(envelope) {
      const { idempotencyKey, entityKey, localRevision, payloadHash } = envelope.item;

      // 1. Simulated transient failure injection (for retry testing)
      const remainingFails = failureBudget.get(idempotencyKey) || 0;
      if (remainingFails > 0) {
        failureBudget.set(idempotencyKey, remainingFails - 1);
        return {
          ok: false,
          status: 503,
          retryable: true,
          code: 'SIM-TRANSIENT-503',
          message: 'Erreur transitoire simulée (service temporairement indisponible).',
        };
      }

      // 2. Duplicate / idempotency protection
      if (processedKeys.has(idempotencyKey)) {
        return {
          ok: true,
          status: 200,
          duplicate: true,
          code: 'IDEMPOTENT-DUPLICATE',
          message: 'Clé d’idempotence déjà traitée — doublon ignoré sans réécriture.',
          remoteRevision: remoteRevisions.get(entityKey)?.revision ?? localRevision,
        };
      }

      // 3. Conflict detection (remote holds a strictly newer revision OR same revision with different hash)
      const existing = remoteRevisions.get(entityKey);
      if (existing) {
        const remoteNewer = existing.revision > localRevision;
        const hashMismatchSameRev =
          existing.revision === localRevision &&
          existing.payloadHash &&
          payloadHash &&
          existing.payloadHash !== payloadHash;

        if (remoteNewer || hashMismatchSameRev) {
          return {
            ok: false,
            status: 409,
            retryable: false,
            conflict: true,
            code: remoteNewer ? 'SYNC-CONFLICT-NEWER-REMOTE' : 'SYNC-CONFLICT-HASH-MISMATCH',
            message: remoteNewer
              ? `Conflit détecté : le serveur simulé détient la révision ${existing.revision} > révision locale ${localRevision}.`
              : `Conflit détecté : empreinte différente sur la même révision ${localRevision}.`,
            remoteState: { ...existing },
          };
        }
      }

      // 4. Accept & record
      processedKeys.add(idempotencyKey);
      remoteRevisions.set(entityKey, {
        revision: localRevision,
        payloadHash: payloadHash || null,
        updatedAt: new Date().toISOString(),
        idempotencyKey,
      });

      return {
        ok: true,
        status: 201,
        duplicate: false,
        code: 'SIM-ACCEPTED',
        message: 'Enveloppe acceptée par l’adaptateur simulé (aucune transmission réseau).',
        remoteRevision: localRevision,
      };
    },

    getSnapshot() {
      return {
        processedKeys: [...processedKeys],
        remoteRevisions: Object.fromEntries(remoteRevisions.entries()),
      };
    },
  };
}

export function createHttpSyncAdapter({ baseUrl = null, authToken = null } = {}) {
  return {
    mode: 'authorized-http-api',
    isSimulated: false,
    label: 'API HTTP autorisée (non configurée)',

    async pushEnvelope() {
      if (!baseUrl || !authToken) {
        return {
          ok: false,
          status: 0,
          retryable: false,
          code: 'SYNC-NOT-CONFIGURED',
          message:
            'Aucun endpoint serveur ni jeton autorisé n’est configuré. La synchronisation temps réel reste désactivée.',
        };
      }
      throw new Error(
        'Live HTTP transport requires explicit ALSICO deployment approval before activation.',
      );
    },
  };
}
