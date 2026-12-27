import React, { useState } from 'react';
import { Logo } from './Logo.jsx';
import { Icons } from './Icons.jsx';
import { StatusBadge } from './StatusBadge.jsx';

export const NAV_ITEMS = [
  { id: 'overview', label: 'Tableau de direction', fullLabel: 'Tableau de direction', icon: Icons.Overview, group: 'Pilotage & Analyse' },
  { id: 'economics', label: 'Économie qualité', fullLabel: 'Économie de la qualité & COPQ', icon: Icons.Dollar, group: 'Pilotage & Analyse' },
  { id: 'capacity', label: 'Retouches & capacité', fullLabel: 'Retouches & capacité', icon: Icons.Gauge, group: 'Pilotage & Analyse' },
  { id: 'predictive', label: 'Intelligence prédictive', fullLabel: 'Intelligence prédictive & anomalies', icon: Icons.Sparkles, group: 'Pilotage & Analyse' },
  { id: 'priorisation', label: 'Priorisation retouches', fullLabel: 'Priorisation des ordres de retouche', icon: Icons.Activity, group: 'Décision industrielle' },
  { id: 'optimisation', label: 'Optimisation capacité', fullLabel: 'Optimisation de la capacité', icon: Icons.Compare, group: 'Décision industrielle' },
  { id: 'qc-intake', label: 'Import données QC', fullLabel: 'Import données QC (lecture seule)', icon: Icons.Database, group: 'Données & Système', countKey: 'qc' },
  { id: 'schedule', label: 'Gestion du planning', fullLabel: 'Gestion du planning', icon: Icons.Calendar, group: 'Données & Système' },
  { id: 'readiness', label: 'Maturation données', fullLabel: 'Maturation des données', icon: Icons.ShieldCheck, group: 'Données & Système' },
  { id: 'sync-kaizen', label: 'Synchro & Kaizen', fullLabel: 'Synchronisation hybride & Kaizen', icon: Icons.History, group: 'Données & Système' },
  { id: 'settings', label: 'Paramètres', fullLabel: 'Paramètres & configuration', icon: Icons.Settings, group: 'Système' },
];

export function AppShell({
  activeRoute,
  onNavigate,
  activeVersion,
  qcEventsCount = 0,
  isDemoMode = false,
  supabaseUser = null,
  onToggleDemo,
  children,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const current = NAV_ITEMS.find((n) => n.id === activeRoute) || NAV_ITEMS[0];

  const handleNav = (id) => {
    onNavigate(id);
    setMenuOpen(false);
  };

  const groups = ['Pilotage & Analyse', 'Décision industrielle', 'Données & Système', 'Système'];

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${menuOpen ? 'open' : ''}`}
        onClick={() => setMenuOpen(false)}
      />

      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <Logo />
        </div>

        <nav className="nav-list" aria-label="Navigation principale">
          {groups.map((group, gIdx) => (
            <div key={group} className={`nav-group ${gIdx > 0 ? 'has-divider' : ''}`}>
              <div className="nav-section-label">{group}</div>
              <div className="nav-group-items">
                {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                  const Icon = item.icon;
                  const isActive = item.id === activeRoute;
                  const badgeVal = item.countKey === 'qc' && qcEventsCount > 0 ? qcEventsCount : null;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`nav-btn ${isActive ? 'active' : ''}`}
                      onClick={() => handleNav(item.id)}
                      title={item.fullLabel}
                      aria-current={isActive ? 'page' : undefined}
                    >
                      <span className="nav-btn-left">
                        <span className="nav-icon-wrap">
                          <Icon width={16} height={16} />
                        </span>
                        <span className="nav-btn-label">{item.label}</span>
                      </span>
                      {badgeVal !== null && (
                        <span className="nav-count mono">{badgeVal}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className={`sidebar-demo-btn ${isDemoMode ? 'is-demo' : ''}`}
            onClick={onToggleDemo}
          >
            <Icons.Eye width={15} height={15} />
            <span>{isDemoMode ? 'Quitter la démo fictive' : 'Aperçu démo fictive'}</span>
          </button>

          <div className="storage-pill">
            <div className="storage-pill-title">
              <span className="status-dot-live" />
              <span>Stockage local isolé</span>
              <span className="storage-ver mono">v3</span>
            </div>
            <div className="storage-pill-sub mono">alsico-study4 · sans lien QC</div>
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Ouvrir le menu de navigation"
            >
              <Icons.Menu width={18} height={18} />
            </button>
            <div className="breadcrumb">
              <span className="breadcrumb-parent">Étude 4</span>
              <span className="breadcrumb-sep">/</span>
              <span className="breadcrumb-current">{current.fullLabel}</span>
            </div>
          </div>
          <div className="topbar-right">
            {isDemoMode ? (
              <StatusBadge tone="warn">DÉMONSTRATION — FICTIVE</StatusBadge>
            ) : (
              <>
                <StatusBadge tone={qcEventsCount > 0 ? 'cyan' : 'neutral'}>
                  QC : {qcEventsCount} évt
                </StatusBadge>
                {activeVersion ? (
                  <StatusBadge tone="ok" title={`Version active du planning : ${activeVersion.versionId}`}>
                    Plan : {activeVersion.revisionLabel}
                  </StatusBadge>
                ) : (
                  <StatusBadge tone="neutral">Sans planning</StatusBadge>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => handleNav('sync-kaizen')}
              title={
                supabaseUser
                  ? `Connecté à Supabase (${supabaseUser.email} — ${supabaseUser.role}). Cliquer pour ouvrir Synchro & Kaizen.`
                  : 'Ouvrir Synchro & Kaizen pour se connecter à Supabase'
              }
              style={{
                background: 'transparent',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                display: 'inline-flex',
              }}
            >
              <StatusBadge tone={supabaseUser ? 'ok' : 'warn'}>
                {supabaseUser ? `Connecté · ${supabaseUser.role}` : 'Connexion Supabase'}
              </StatusBadge>
            </button>
          </div>
        </header>

        <main className="content">{children}</main>
      </div>
    </div>
  );
}
