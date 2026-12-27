import React, { useState } from 'react';
import { Icons } from '../components/Icons.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { QC_COMPATIBILITY_LIMITS } from '../config/appMetadata.js';
import { SCHEDULE_FIELDS } from '../config/scheduleFields.js';

export function SettingsScreen({
  fieldConfig,
  lineAliases,
  mappingProfiles,
  onSaveFieldConfig,
  onSaveLineAliases,
  onDeleteProfile,
  notify,
}) {
  const [draftConfig, setDraftConfig] = useState(fieldConfig);
  const [newAlias, setNewAlias] = useState('');
  const [newCanonical, setNewCanonical] = useState('');

  const handleToggleRequired = (key) => {
    setDraftConfig((prev) => ({
      ...prev,
      required: {
        ...prev.required,
        [key]: !prev.required[key],
      },
    }));
  };

  const handleSaveConfig = async () => {
    const saved = await onSaveFieldConfig(draftConfig);
    setDraftConfig(saved);
    notify?.('Paramètres de validation enregistrés.', 'ok');
  };

  const handleAddAlias = async () => {
    if (!newAlias.trim() || !newCanonical.trim()) {
      notify?.('Indiquez l’alias brut et le libellé de chaîne canonique.', 'warn');
      return;
    }
    const next = { ...lineAliases, [newAlias.trim()]: newCanonical.trim() };
    await onSaveLineAliases(next);
    setNewAlias('');
    setNewCanonical('');
    notify?.('Alias de chaîne ajouté.', 'ok');
  };

  const handleRemoveAlias = async (alias) => {
    const next = { ...lineAliases };
    delete next[alias];
    await onSaveLineAliases(next);
    notify?.(`Alias « ${alias} » supprimé.`, 'ok');
  };

  return (
    <div className="stack-20">
      <div className="page-header">
        <div>
          <h1 className="page-title">Paramètres &amp; configuration provisoire</h1>
          <p className="page-subtitle">
            Toutes les exigences de champs du planning restent configurables tant qu’un fichier réel ALSICO n’a pas été validé.
          </p>
        </div>
        <StatusBadge tone="warn">Configuration provisoire</StatusBadge>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Champs</span>
            <div>
              <div className="card-title">Champs requis du planning (configurables)</div>
              <div className="card-desc">Adaptez les règles de validation sans modifier le code.</div>
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveConfig}>
            Enregistrer la configuration
          </button>
        </div>

        <div className="table-wrap" style={{ marginBottom: 16 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Champ</th>
                <th>Type</th>
                <th>Statut provisoire</th>
                <th>Requis ?</th>
                <th>Limite QC</th>
              </tr>
            </thead>
            <tbody>
              {SCHEDULE_FIELDS.map((field) => (
                <tr key={field.key}>
                  <td>
                    <div style={{ fontWeight: 700, color: '#fff' }}>{field.label}</div>
                    <div className="mono text-subtle" style={{ fontSize: 11 }}>{field.key}</div>
                  </td>
                  <td className="mono">{field.type}</td>
                  <td><StatusBadge tone="neutral">{field.provisionalStatus}</StatusBadge></td>
                  <td>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={Boolean(draftConfig.required[field.key])}
                        onChange={() => handleToggleRequired(field.key)}
                      />
                      <span>{draftConfig.required[field.key] ? 'Requis' : 'Optionnel'}</span>
                    </label>
                  </td>
                  <td className="mono text-subtle" style={{ fontSize: 12 }}>
                    {field.maxLength ? `max ${field.maxLength} car.` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid-3">
          <div>
            <label className="field-label">Sévérité des doublons composites</label>
            <select
              className="select"
              value={draftConfig.duplicateSeverity}
              onChange={(e) => setDraftConfig((p) => ({ ...p, duplicateSeverity: e.target.value }))}
            >
              <option value="warning">Avertissement (confirmable)</option>
              <option value="error">Erreur (bloquante)</option>
            </select>
          </div>
          <div>
            <label className="field-label">Format de date par défaut</label>
            <select
              className="select"
              value={draftConfig.dateFormatHint}
              onChange={(e) => setDraftConfig((p) => ({ ...p, dateFormatHint: e.target.value }))}
            >
              <option value="auto">Détection auto (signale ambiguïtés)</option>
              <option value="DMY">JJ/MM/AAAA</option>
              <option value="YMD">AAAA-MM-JJ</option>
              <option value="MDY">MM/JJ/AAAA</option>
            </select>
          </div>
          <div>
            <label className="field-label">Contrôle des longueurs QC</label>
            <label className="checkbox-row" style={{ marginTop: 8 }}>
              <input
                type="checkbox"
                checked={draftConfig.enforceQcLengths}
                onChange={(e) => setDraftConfig((p) => ({ ...p, enforceQcLengths: e.target.checked }))}
              />
              <span>Appliquer les limites QC (OF ≤ {QC_COMPATIBILITY_LIMITS.orderNumberMaxLength}, Qté ≤ {QC_COMPATIBILITY_LIMITS.quantityMax})</span>
            </label>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Chaînes</span>
            <div>
              <div className="card-title">Dictionnaire d’alias des chaînes</div>
              <div className="card-desc">Table de normalisation optionnelle (libellé brut Excel → nom canonique).</div>
            </div>
          </div>
        </div>
        <div className="row-wrap" style={{ marginBottom: 14 }}>
          <input
            type="text"
            className="input"
            style={{ maxWidth: 240 }}
            placeholder="Libellé brut dans le fichier…"
            value={newAlias}
            onChange={(e) => setNewAlias(e.target.value)}
          />
          <span className="text-muted">→</span>
          <input
            type="text"
            className="input"
            style={{ maxWidth: 240 }}
            placeholder="Nom canonique de chaîne…"
            value={newCanonical}
            onChange={(e) => setNewCanonical(e.target.value)}
          />
          <button type="button" className="btn" onClick={handleAddAlias}>Ajouter l’alias</button>
        </div>

        {Object.keys(lineAliases).length === 0 ? (
          <div className="text-subtle" style={{ fontSize: 12.5 }}>
            Aucun alias configuré. Tant que la table est vide, tous les libellés non vides sont acceptés sans avertissement.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Alias brut</th>
                  <th>Chaîne canonique</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(lineAliases).map(([alias, canon]) => (
                  <tr key={alias}>
                    <td className="mono">{alias}</td>
                    <td>{canon}</td>
                    <td>
                      <button type="button" className="btn btn-sm btn-danger" onClick={() => handleRemoveAlias(alias)}>
                        <Icons.Trash width={13} height={13} />
                        Supprimer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title-group">
            <span className="section-chip">Profils</span>
            <div className="card-title">Profils de correspondance sauvegardés ({mappingProfiles.length})</div>
          </div>
        </div>
        {mappingProfiles.length === 0 ? (
          <div className="text-subtle" style={{ fontSize: 12.5 }}>
            Aucun profil enregistré. Créez-en un depuis l’étape 2 de l’assistant d’import du planning.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nom du profil</th>
                  <th>Source</th>
                  <th>Statut</th>
                  <th>Mis à jour</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {mappingProfiles.map((p) => (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 700, color: '#fff' }}>{p.name}</td>
                    <td className="mono">{p.sourceSystem}</td>
                    <td><StatusBadge tone={p.isProvisional ? 'warn' : 'ok'}>{p.isProvisional ? 'Provisoire' : 'Approuvé'}</StatusBadge></td>
                    <td className="mono text-secondary" style={{ fontSize: 11.5 }}>{new Date(p.updatedAt).toLocaleString('fr-FR')}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => onDeleteProfile(p.id).then(() => notify?.(`Profil « ${p.name} » supprimé.`, 'ok'))}
                      >
                        <Icons.Trash width={13} height={13} />
                        Supprimer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
