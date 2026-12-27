import React from 'react';
import { Icons } from './Icons.jsx';
import { DATA_BADGES } from '../config/appMetadata.js';

export function DemoWatermarkBanner({ onExitDemo }) {
  return (
    <div className="banner banner-warn demo-banner" role="alert">
      <Icons.AlertTriangle width={18} height={18} style={{ color: '#fbbf24', flexShrink: 0, marginTop: 2 }} />
      <div style={{ flex: 1 }}>
        <div className="banner-title">{DATA_BADGES.DEMO}</div>
        <div className="banner-body">
          Vous consultez un jeu de données fictif chargé uniquement en mémoire. Aucune donnée réelle d’ALSICO n’est affichée ni modifiée, et votre base locale IndexedDB reste intacte.
        </div>
      </div>
      {onExitDemo && (
        <button type="button" className="btn btn-sm" onClick={onExitDemo}>
          Quitter le mode démo
        </button>
      )}
    </div>
  );
}

export function ProvenanceTag({ kind = 'estimation' }) {
  if (kind === 'demo') return <span className="badge badge-warn">{DATA_BADGES.DEMO}</span>;
  if (kind === 'simulation') return <span className="badge badge-lavender">{DATA_BADGES.SIMULATION}</span>;
  if (kind === 'actual') return <span className="badge badge-ok">VALEUR RÉELLE</span>;
  return <span className="badge badge-cyan">{DATA_BADGES.ESTIMATION}</span>;
}
