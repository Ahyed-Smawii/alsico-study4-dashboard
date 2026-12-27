import React, { useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { ScheduleUploadWizard } from './ScheduleUploadWizard.jsx';
import { VersionHistoryPanel } from './VersionHistoryPanel.jsx';
import { VersionComparePanel } from './VersionComparePanel.jsx';
import { AuditLogPanel } from './AuditLogPanel.jsx';

export function ScheduleManagementScreen({
  initialTab = 'upload',
  fieldConfig,
  lineAliases,
  mappingProfiles,
  versions,
  auditLog,
  activeVersion,
  activeVersionId,
  supabaseUser = null,
  onSaveProfile,
  onPublishVersion,
  onPushActiveSchedule,
  onRevokeVersion,
  onRollbackVersion,
  onRecordExport,
  notify,
}) {
  const [tab, setTab] = useState(initialTab);

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Gestion du planning</h1>
          <p className="page-subtitle">
            Importez, associez les colonnes, validez, versionnez, comparez et exportez les plannings de production au format provisoire{' '}
            <code className="mono">alsico-study4-schedule-export v1.0.0</code>.
          </p>
        </div>
        {activeVersion && onPushActiveSchedule && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onPushActiveSchedule}
            title={
              supabaseUser
                ? 'Diffuser la version active vers QC Mobile via Supabase Realtime'
                : 'Connectez-vous à Supabase (superviseur / admin) pour diffuser'
            }
          >
            <Icons.Upload width={14} height={14} />
            Diffuser vers QC Mobile
          </button>
        )}
      </div>

      <div className="tab-bar" role="tablist">
        <button type="button" role="tab" className={`tab-btn ${tab === 'upload' ? 'active' : ''}`} onClick={() => setTab('upload')}>
          <Icons.Upload width={15} height={15} />
          Assistant d’import
        </button>
        <button type="button" role="tab" className={`tab-btn ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
          <Icons.History width={15} height={15} />
          Historique des versions ({versions.length})
        </button>
        <button type="button" role="tab" className={`tab-btn ${tab === 'compare' ? 'active' : ''}`} onClick={() => setTab('compare')}>
          <Icons.Compare width={15} height={15} />
          Comparer les versions
        </button>
        <button type="button" role="tab" className={`tab-btn ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>
          <Icons.ShieldCheck width={15} height={15} />
          Journal d’audit ({auditLog.length})
        </button>
      </div>

      {tab === 'upload' && (
        <ScheduleUploadWizard
          fieldConfig={fieldConfig}
          lineAliases={lineAliases}
          mappingProfiles={mappingProfiles}
          versions={versions}
          activeVersion={activeVersion}
          onSaveProfile={onSaveProfile}
          onPublishVersion={onPublishVersion}
          onRecordExport={onRecordExport}
          onOpenHistory={() => setTab('history')}
          notify={notify}
        />
      )}

      {tab === 'history' && (
        <VersionHistoryPanel
          versions={versions}
          activeVersionId={activeVersionId}
          onRevoke={onRevokeVersion}
          onRollback={onRollbackVersion}
          onRecordExport={onRecordExport}
          onStartUpload={() => setTab('upload')}
          notify={notify}
        />
      )}

      {tab === 'compare' && <VersionComparePanel versions={versions} />}

      {tab === 'audit' && <AuditLogPanel auditLog={auditLog} />}
    </div>
  );
}
