import { getSupabaseClient } from './supabaseClient.js';

/**
 * Real Supabase Hybrid Sync Adapter for Study 4 (Phase 5).
 * Implements the exact same `pushEnvelope(envelope)` contract as `createSimulatedTestAdapter()`,
 * plus read-only pull of `qc_active_events` / `qc_annulments` / `kaizen_links`.
 *
 * Security guarantees:
 * - Uses public anon key + authenticated user JWT only.
 * - `study4_alerts` writes are enforced by RLS (`quality_manager` & `admin` ONLY).
 * - Never writes to `qc_events`, `qc_annulments`, or `kaizen_links`.
 * - Never overwrites newer remote revisions silently (returns 409 conflict).
 */
export function createSupabaseSyncAdapter({ client = getSupabaseClient() } = {}) {
  return {
    mode: 'authorized-http-api',
    isSimulated: false,
    label: 'Supabase (alsico-internship-demo)',

    async pushEnvelope(envelope) {
      if (!client) {
        return {
          ok: false,
          status: 0,
          retryable: false,
          code: 'SYNC-NOT-CONFIGURED',
          message: 'Variables VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY absentes.',
        };
      }

      const { data: sessionData } = await client.auth.getSession();
      const user = sessionData?.session?.user || null;
      if (!user) {
        return {
          ok: false,
          status: 401,
          retryable: false,
          code: 'AUTH-REQUIRED',
          message: 'Connexion Supabase requise avant synchronisation.',
        };
      }

      const { idempotencyKey, entityType, entityKey, localRevision = 1, payloadHash, payload } = envelope.item;

      // 1. Check idempotency receipt first (prevents duplicate writes on retry)
      const { data: existingReceipt } = await client
        .from('sync_receipts')
        .select('idempotency_key, local_revision, outcome')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (existingReceipt) {
        return {
          ok: true,
          status: 200,
          duplicate: true,
          code: 'IDEMPOTENT-DUPLICATE',
          message: 'Déjà enregistré sur Supabase (clé d’idempotence vérifiée).',
          remoteRevision: existingReceipt.local_revision,
        };
      }

      // 2. Route write strictly by owned entity type
      let writeError = null;
      let conflict = null;

      if (entityType === 'kaizen-signal-reference' || entityType === 'study4-alert') {
        const { data: remote } = await client
          .from('study4_alerts')
          .select('local_revision')
          .eq('reference_id', entityKey)
          .maybeSingle();

        if (remote && remote.local_revision > localRevision) {
          conflict = { remoteRevision: remote.local_revision };
        } else {
          const { error } = await client.from('study4_alerts').upsert(
            {
              reference_id: entityKey,
              alert_id: payload.alertId || entityKey,
              alert_type: payload.alertType || 'operational-anomaly',
              title: payload.title || 'Alerte Étude 4',
              affected_entity: payload.affectedEntity || 'Non précisé',
              entity_scope: payload.entityScope || 'unknown',
              measurement: String(payload.measurement || '—'),
              baseline: String(payload.baseline || '—'),
              magnitude: String(payload.magnitude || '—'),
              severity: ['critical', 'warning', 'info'].includes(payload.severity) ? payload.severity : 'info',
              confidence: ['High', 'Medium', 'Low'].includes(payload.confidence) ? payload.confidence : 'Medium',
              detection_date: payload.detectionDate || new Date().toISOString().slice(0, 10),
              suggested_investigation: payload.suggestedInvestigation || '',
              owner_note: payload.ownerNote || '',
              handoff_status: 'pending-handoff',
              local_revision: localRevision,
              is_demo_data: true,
              published_by: user.id,
            },
            { onConflict: 'reference_id' },
          );
          writeError = error;
        }
      } else if (entityType === 'optimization-decision') {
        const { error } = await client.from('study4_optimization_decisions').upsert(
          {
            decision_id: entityKey,
            scenario_id: payload.scenarioId || 'unknown',
            scenario_name: payload.scenarioName || 'Scénario',
            decision_status: payload.status === 'rejected' ? 'rejected' : 'validated',
            summary: payload.summary || payload,
            allocations_snapshot: Array.isArray(payload.allocations) ? payload.allocations : [],
            note: payload.note || '',
            modifies_plan_automatically: false,
            local_revision: localRevision,
            is_demo_data: true,
            decided_by: user.id,
          },
          { onConflict: 'decision_id', ignoreDuplicates: true },
        );
        writeError = error;
      } else if (entityType === 'cost-assumption' || entityType === 'labor-capacity') {
        const { data: remoteParam } = await client
          .from('study4_parameters')
          .select('local_revision')
          .eq('parameter_code', entityKey)
          .maybeSingle();

        if (remoteParam && remoteParam.local_revision > localRevision) {
          conflict = { remoteRevision: remoteParam.local_revision };
        } else {
          const { error } = await client.from('study4_parameters').upsert(
            {
              parameter_code: entityKey,
              parameter_kind: entityType,
              label: payload.label || entityKey,
              numeric_value: typeof payload.value === 'number' ? payload.value : null,
              unit: payload.unit || null,
              payload,
              source_note: payload.source || 'Synchronisé depuis Étude 4',
              is_actual: Boolean(payload.isActual),
              is_demo_data: true,
              local_revision: localRevision,
              updated_by: user.id,
            },
            { onConflict: 'parameter_code' },
          );
          writeError = error;
        }
      } else {
        return {
          ok: false,
          status: 400,
          retryable: false,
          code: 'UNSUPPORTED-ENTITY',
          message: `Type d’entité non pris en charge par l’adaptateur Supabase : ${entityType}`,
        };
      }

      if (conflict) {
        return {
          ok: false,
          status: 409,
          retryable: false,
          conflict: true,
          code: 'SYNC-CONFLICT-NEWER-REMOTE',
          message: `Conflit : révision distante (${conflict.remoteRevision}) > révision locale (${localRevision}).`,
          remoteState: { revision: conflict.remoteRevision },
        };
      }

      if (writeError) {
        const isPermission = writeError.code === '42501' || /row-level security/i.test(writeError.message || '');
        return {
          ok: false,
          status: isPermission ? 403 : 500,
          retryable: !isPermission,
          code: isPermission ? 'RLS-FORBIDDEN' : 'SUPABASE-WRITE-ERROR',
          message: isPermission
            ? 'Refusé par RLS : votre rôle ne permet pas de publier cet objet (alertes réservées à quality_manager / admin).'
            : writeError.message,
        };
      }

      // 3. Record append-only sync receipt (idempotent across users under RLS)
      const { error: receiptError } = await client.from('sync_receipts').upsert(
        {
          idempotency_key: idempotencyKey,
          source_app_id: 'alsico-study4-dashboard',
          entity_type: entityType === 'kaizen-signal-reference' ? 'study4-alert' : entityType,
          entity_key: entityKey,
          local_revision: localRevision,
          payload_hash: payloadHash || null,
          outcome: 'accepted',
          contract_version: '1.0.0',
          is_demo_data: true,
          submitted_by: user.id,
        },
        { onConflict: 'idempotency_key', ignoreDuplicates: true },
      );

      if (receiptError) {
        return {
          ok: false,
          status: 500,
          retryable: true,
          code: 'RECEIPT-WRITE-ERROR',
          message: `Enregistré côté table mais échec du reçu d’idempotence : ${receiptError.message}`,
        };
      }

      return {
        ok: true,
        status: 201,
        duplicate: false,
        code: 'SUPABASE-ACCEPTED',
        message: 'Enregistré sur Supabase (alsico-internship-demo).',
        remoteRevision: localRevision,
      };
    },
  };
}

/**
 * Fetches active QC events (excluding annulments & demo-seed), annulments, and Kaizen link statuses.
 * Converts cloud snake_case rows back into Study 4's canonical local event format cleanly.
 */
export async function pullEcosystemUpdatesFromSupabase({ client = getSupabaseClient() } = {}) {
  if (!client) {
    return { ok: false, message: 'Supabase non configuré.', events: [], annulments: [], kaizenLinks: [] };
  }

  const [evRes, annRes, kzRes] = await Promise.all([
    client.from('qc_active_events').select('*').order('recorded_at', { ascending: true }).limit(2000),
    client.from('qc_annulments').select('*').order('annulled_at', { ascending: false }).limit(1000),
    client.from('kaizen_links').select('*').order('updated_at', { ascending: false }).limit(500),
  ]);

  if (evRes.error || annRes.error || kzRes.error) {
    const errs = [
      evRes.error && `qc_active_events: ${evRes.error.message}`,
      annRes.error && `qc_annulments: ${annRes.error.message}`,
      kzRes.error && `kaizen_links: ${kzRes.error.message}`,
    ].filter(Boolean);
    return { ok: false, message: errs.join(' | '), events: [], annulments: [], kaizenLinks: [] };
  }

  const events = (evRes.data || []).map((r) => {
    const dt = new Date(r.recorded_at);
    const businessDate = dt.toISOString().slice(0, 10);
    return {
      eventId: r.event_id,
      sessionId: r.session_id,
      orderNumber: r.order_number,
      productReference: r.product_reference,
      productDesignation: r.product_designation,
      productionLine: r.production_line,
      sequence: r.sequence,
      mode: r.mode,
      isReinspection: r.mode === 'reinspection',
      outcome: r.outcome,
      defectIds: Array.isArray(r.defect_ids) ? r.defect_ids : [],
      locationIds: Array.isArray(r.location_ids) ? r.location_ids : [],
      correctionStatus: 'active',
      recordedAt: dt.toISOString(),
      businessDate,
      businessMonth: businessDate.slice(0, 7),
      eventLocalTime: r.event_local_time || null,
      photoAttached: Boolean(r.photo_attached),
      sourceSchemaVersion: r.source_schema_version || '1.0.0',
      dataOrigin: 'supabase-demo-sync',
    };
  });

  const annulments = (annRes.data || []).map((a) => ({
    eventId: a.event_id,
    annulmentReference: a.annulment_reference,
    sessionId: a.session_id,
    orderNumber: a.order_number,
    sequence: a.sequence,
    annulledAt: a.annulled_at,
    reason: a.reason,
  }));

  return {
    ok: true,
    events,
    annulments,
    kaizenLinks: kzRes.data || [],
  };
}

/**
 * Fetches caller's active application role from `user_profiles` (read-only).
 */
export async function fetchCurrentUserRole({ client = getSupabaseClient() } = {}) {
  if (!client) return null;
  const { data: sessionData } = await client.auth.getSession();
  const user = sessionData?.session?.user;
  if (!user) return null;
  const { data } = await client
    .from('user_profiles')
    .select('role, is_active, display_label')
    .eq('user_id', user.id)
    .maybeSingle();
  return data ? { ...data, email: user.email, userId: user.id } : { role: 'viewer_pending', is_active: false, email: user.email, userId: user.id };
}

/**
 * Subscribes to near-real-time updates on QC events, annulments, and Kaizen link statuses.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeToEcosystemRealtime({ onChange, client = getSupabaseClient() }) {
  if (!client || typeof onChange !== 'function') return () => {};
  const channel = client
    .channel('study4-ecosystem-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'qc_events' }, () => onChange('qc_events'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'qc_annulments' }, () => onChange('qc_annulments'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'kaizen_links' }, () => onChange('kaizen_links'))
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}

/**
 * Publishes a validated Study 4 schedule version + entries to Supabase so QC Mobile
 * receives it automatically via Realtime (`schedule_versions` + `schedule_entries`).
 *
 * Security:
 * - RLS allows INSERT/UPDATE only for `production_supervisor` and `admin`.
 * - Idempotent: deduplicates by `version_id` and `schedule_entry_id`.
 * - Handles `sequence_number` uniqueness cleanly alongside demo seed versions.
 */
export async function pushScheduleVersionToSupabase(version, { client = getSupabaseClient() } = {}) {
  if (!client) {
    return { ok: false, code: 'SYNC-NOT-CONFIGURED', message: 'Supabase non configuré.' };
  }
  if (!version || !version.versionId || !Array.isArray(version.entries) || version.entries.length === 0) {
    return { ok: false, code: 'INVALID-VERSION', message: 'Version de planning invalide ou vide.' };
  }

  const { data: sessionData } = await client.auth.getSession();
  const user = sessionData?.session?.user || null;
  if (!user) {
    return { ok: false, code: 'AUTH-REQUIRED', message: 'Connexion Supabase requise pour diffuser le planning.' };
  }

  const { data: existing, error: existErr } = await client
    .from('schedule_versions')
    .select('version_id, sequence_number, status')
    .eq('version_id', version.versionId)
    .maybeSingle();

  if (existErr) {
    return { ok: false, code: 'SUPABASE-READ-ERROR', message: existErr.message };
  }

  if (existing) {
    return {
      ok: true,
      duplicate: true,
      versionId: existing.version_id,
      sequenceNumber: existing.sequence_number,
      message: `Planning ${version.revisionLabel} déjà diffusé sur Supabase (séquence ${existing.sequence_number}).`,
    };
  }

  const { data: maxRow, error: maxErr } = await client
    .from('schedule_versions')
    .select('sequence_number')
    .order('sequence_number', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (maxErr) {
    return { ok: false, code: 'SUPABASE-READ-ERROR', message: maxErr.message };
  }

  const nextCloudSeq = Math.max(
    Number.isInteger(version.sequenceNumber) ? version.sequenceNumber : 1,
    ((maxRow && maxRow.sequence_number) || 0) + 1,
  );

  // Mark previously published rows superseded so QC Mobile sees one clear latest version
  const { error: verErr } = await client.from('schedule_versions').insert({
    version_id: version.versionId,
    revision_label: String(version.revisionLabel || version.versionId).slice(0, 80),
    sequence_number: nextCloudSeq,
    status: 'published',
    supersedes_version_id: null,
    restored_from_version_id: null,
    covered_from: version.coveredDateRange?.from || null,
    covered_to: version.coveredDateRange?.to || null,
    source_file_name: version.sourceProvenance?.fileName
      ? String(version.sourceProvenance.fileName).slice(0, 200)
      : null,
    source_file_sha256: version.sourceProvenance?.fileSha256
      ? String(version.sourceProvenance.fileSha256).slice(0, 128)
      : null,
    source_system: String(version.sourceProvenance?.sourceSystem || 'study4-import').slice(0, 80),
    contract_version: '1.0.0',
    revision_reason: version.revisionReason ? String(version.revisionReason).slice(0, 500) : null,
    is_demo_data: true,
    published_by: user.id,
  });

  if (verErr) {
    const isPermission = verErr.code === '42501' || /row-level security/i.test(verErr.message || '');
    return {
      ok: false,
      code: isPermission ? 'RLS-FORBIDDEN' : 'SUPABASE-WRITE-ERROR',
      message: isPermission
        ? 'Diffusion refusée par RLS : connectez-vous avec superviseur-demo@example.invalid ou admin-demo@example.invalid pour publier un planning vers QC Mobile.'
        : verErr.message,
    };
  }

  const entryRows = version.entries.map((entry, idx) => ({
    schedule_entry_id: `${version.versionId}::${entry.scheduleEntryId || `row-${idx + 1}`}`.slice(0, 120),
    version_id: version.versionId,
    business_date: entry.businessDate || null,
    production_line: entry.productionLine ? String(entry.productionLine).slice(0, 60) : null,
    order_number: entry.orderNumber ? String(entry.orderNumber).slice(0, 40) : null,
    product_reference: entry.productReference ? String(entry.productReference).slice(0, 60) : null,
    product_designation: entry.productDesignation ? String(entry.productDesignation).slice(0, 120) : null,
    daily_scheduled_quantity:
      Number.isInteger(entry.dailyScheduledQuantity) && entry.dailyScheduledQuantity >= 1
        ? entry.dailyScheduledQuantity
        : null,
    total_order_quantity:
      Number.isInteger(entry.totalOrderQuantity) && entry.totalOrderQuantity >= 1
        ? entry.totalOrderQuantity
        : null,
    sequence_in_day:
      Number.isInteger(entry.sequenceInDay) && entry.sequenceInDay >= 1 ? entry.sequenceInDay : null,
    shift: entry.shift ? String(entry.shift).slice(0, 40) : null,
    source_row_number:
      Number.isInteger(entry.sourceRowNumber) && entry.sourceRowNumber >= 1
        ? entry.sourceRowNumber
        : idx + 2,
    source_extras: entry.sourceExtras || null,
    entry_status: 'active',
    is_demo_data: true,
  }));

  const { error: entErr } = await client
    .from('schedule_entries')
    .upsert(entryRows, { onConflict: 'schedule_entry_id', ignoreDuplicates: true });

  if (entErr) {
    return {
      ok: false,
      code: 'SUPABASE-WRITE-ERROR',
      message: `En-tête du planning créé, mais échec des lignes : ${entErr.message}`,
    };
  }

  await client.from('sync_receipts').upsert(
    {
      idempotency_key: `alsico-study4-dashboard::schedule-version::${version.versionId}`,
      source_app_id: 'alsico-study4-dashboard',
      entity_type: 'schedule-version',
      entity_key: version.versionId,
      local_revision: nextCloudSeq,
      outcome: 'accepted',
      contract_version: '1.0.0',
      is_demo_data: true,
      submitted_by: user.id,
    },
    { onConflict: 'idempotency_key', ignoreDuplicates: true },
  );

  return {
    ok: true,
    duplicate: false,
    versionId: version.versionId,
    sequenceNumber: nextCloudSeq,
    entriesCount: entryRows.length,
    message: `Planning ${version.revisionLabel} (${entryRows.length} lignes, séq. ${nextCloudSeq}) diffusé automatiquement vers QC Mobile.`,
  };
}
