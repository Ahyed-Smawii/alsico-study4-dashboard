import React from 'react';

function fmtCompact(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/**
 * Clean industrial bar / stacked bar chart (zero external deps, crisp offline SVG).
 */
export function BarChart({
  data = [],
  labelKey = 'label',
  series = [{ key: 'value', name: 'Value', color: '#3b82f6' }],
  height = 220,
  unit = '',
  stacked = false,
  yAxisLabel = '',
  xAxisLabel = '',
  emptyText = 'Aucune donnée disponible pour ce graphique.',
}) {
  if (!data || data.length === 0) {
    return <div className="chart-empty">{emptyText}</div>;
  }

  const width = 640;
  const padL = yAxisLabel ? 62 : 50;
  const padR = 16;
  const padT = 18;
  const padB = xAxisLabel ? 46 : 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const totals = data.map((d) =>
    stacked
      ? series.reduce((s, sr) => s + Math.max(0, Number(d[sr.key]) || 0), 0)
      : Math.max(...series.map((sr) => Math.max(0, Number(d[sr.key]) || 0)), 0),
  );
  const maxVal = Math.max(...totals, 1);
  const niceMax = maxVal * 1.15;

  const slotW = innerW / data.length;
  const groupW = Math.min(slotW * 0.68, stacked ? 54 : 68);
  const barW = stacked ? groupW : Math.max(6, (groupW - (series.length - 1) * 4) / series.length);

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img">
        {ticks.map((t) => {
          const y = padT + innerH - t * innerH;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray={t === 0 ? undefined : '3 4'} />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10.5" fill="#7c90aa" fontFamily="var(--font-mono)">
                {fmtCompact(niceMax * t)}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padL + idx * slotW + slotW / 2;
          const lbl = String(d[labelKey] || '').slice(0, 12);

          if (stacked) {
            let acc = 0;
            return (
              <g key={idx}>
                {series.map((sr) => {
                  const val = Math.max(0, Number(d[sr.key]) || 0);
                  const h = (val / niceMax) * innerH;
                  const y = padT + innerH - ((acc + val) / niceMax) * innerH;
                  acc += val;
                  return (
                    <rect
                      key={sr.key}
                      x={cx - barW / 2}
                      y={y}
                      width={barW}
                      height={Math.max(0, h)}
                      rx="3"
                      fill={sr.color}
                    >
                      <title>{`${d[labelKey]} · ${sr.name}: ${val.toFixed(1)}${unit}`}</title>
                    </rect>
                  );
                })}
                <text x={cx} y={height - (xAxisLabel ? 22 : 10)} textAnchor="middle" fontSize="10.5" fill="#9fb0c6" fontFamily="var(--font-mono)">
                  {lbl}
                </text>
              </g>
            );
          }

          return (
            <g key={idx}>
              {series.map((sr, sIdx) => {
                const val = Math.max(0, Number(d[sr.key]) || 0);
                const h = (val / niceMax) * innerH;
                const x = cx - groupW / 2 + sIdx * (barW + 4);
                const y = padT + innerH - h;
                return (
                  <rect
                    key={sr.key}
                    x={x}
                    y={y}
                    width={barW}
                    height={Math.max(0, h)}
                    rx="3"
                    fill={sr.color}
                  >
                    <title>{`${d[labelKey]} · ${sr.name}: ${val.toFixed(1)}${unit}`}</title>
                  </rect>
                );
              })}
              <text x={cx} y={height - (xAxisLabel ? 22 : 10)} textAnchor="middle" fontSize="10.5" fill="#9fb0c6" fontFamily="var(--font-mono)">
                {lbl}
              </text>
            </g>
          );
        })}
        {yAxisLabel && (
          <text
            x={14}
            y={padT + innerH / 2}
            textAnchor="middle"
            fontSize="10"
            fill="#7c90aa"
            fontWeight="600"
            transform={`rotate(-90 14 ${padT + innerH / 2})`}
          >
            {yAxisLabel}
          </text>
        )}
        {xAxisLabel && (
          <text
            x={padL + innerW / 2}
            y={height - 5}
            textAnchor="middle"
            fontSize="10"
            fill="#7c90aa"
            fontWeight="600"
          >
            {xAxisLabel}
          </text>
        )}
      </svg>
      {series.length > 1 && (
        <div className="chart-legend">
          {series.map((sr) => (
            <span key={sr.key} className="chart-legend-item">
              <span className="chart-swatch" style={{ background: sr.color }} />
              {sr.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Dual/multi line chart for historical vs. expected comparisons and trend lines.
 */
export function LineChart({
  data = [],
  labelKey = 'label',
  series = [{ key: 'value', name: 'Value', color: '#3b82f6', dashed: false }],
  height = 220,
  unit = '',
  yAxisLabel = '',
  xAxisLabel = '',
  emptyText = 'Aucune série temporelle disponible.',
}) {
  if (!data || data.length === 0) {
    return <div className="chart-empty">{emptyText}</div>;
  }

  const width = 640;
  const padL = yAxisLabel ? 62 : 50;
  const padR = 20;
  const padT = 18;
  const padB = xAxisLabel ? 46 : 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const vals = [];
  for (const d of data) {
    for (const sr of series) {
      const v = d[sr.key];
      if (typeof v === 'number' && Number.isFinite(v)) vals.push(v);
    }
  }
  if (vals.length === 0) return <div className="chart-empty">{emptyText}</div>;
  const maxVal = Math.max(...vals, 1) * 1.15;
  const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img">
        {ticks.map((t) => {
          const y = padT + innerH - t * innerH;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray={t === 0 ? undefined : '3 4'} />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10.5" fill="#7c90aa" fontFamily="var(--font-mono)">
                {fmtCompact(maxVal * t)}
              </text>
            </g>
          );
        })}

        {series.map((sr) => {
          const pts = data
            .map((d, i) => {
              const v = d[sr.key];
              if (typeof v !== 'number' || !Number.isFinite(v)) return null;
              const x = data.length > 1 ? padL + i * stepX : padL + innerW / 2;
              const y = padT + innerH - (v / maxVal) * innerH;
              return { x, y, v, lbl: d[labelKey] };
            })
            .filter(Boolean);

          if (pts.length === 0) return null;
          const dPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

          return (
            <g key={sr.key}>
              <path
                d={dPath}
                fill="none"
                stroke={sr.color}
                strokeWidth="2.4"
                strokeDasharray={sr.dashed ? '6 5' : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {pts.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r="4" fill={sr.color} stroke="#0a1019" strokeWidth="1.5">
                  <title>{`${p.lbl} · ${sr.name}: ${p.v.toFixed(1)}${unit}`}</title>
                </circle>
              ))}
            </g>
          );
        })}

        {data.map((d, i) => {
          const x = data.length > 1 ? padL + i * stepX : padL + innerW / 2;
          return (
            <text key={i} x={x} y={height - (xAxisLabel ? 22 : 10)} textAnchor="middle" fontSize="10.5" fill="#9fb0c6" fontFamily="var(--font-mono)">
              {String(d[labelKey] || '').slice(0, 10)}
            </text>
          );
        })}
        {yAxisLabel && (
          <text
            x={14}
            y={padT + innerH / 2}
            textAnchor="middle"
            fontSize="10"
            fill="#7c90aa"
            fontWeight="600"
            transform={`rotate(-90 14 ${padT + innerH / 2})`}
          >
            {yAxisLabel}
          </text>
        )}
        {xAxisLabel && (
          <text
            x={padL + innerW / 2}
            y={height - 5}
            textAnchor="middle"
            fontSize="10"
            fill="#7c90aa"
            fontWeight="600"
          >
            {xAxisLabel}
          </text>
        )}
      </svg>
      <div className="chart-legend">
        {series.map((sr) => (
          <span key={sr.key} className="chart-legend-item">
            <span className="chart-swatch" style={{ background: sr.color, borderStyle: sr.dashed ? 'dashed' : 'solid' }} />
            {sr.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Horizontal ranking bars for top products / chains / defects.
 */
export function HorizontalBarList({
  items = [],
  labelKey = 'label',
  valueKey = 'value',
  color = '#3b82f6',
  formatValue = (v) => String(v),
  emptyText = 'Aucun élément à afficher.',
}) {
  if (!items || items.length === 0) {
    return <div className="chart-empty">{emptyText}</div>;
  }
  const maxVal = Math.max(...items.map((i) => Math.max(0, Number(i[valueKey]) || 0)), 1);

  return (
    <div className="hbar-list">
      {items.map((item, idx) => {
        const v = Number(item[valueKey]) || 0;
        const pct = Math.max(2, (v / maxVal) * 100);
        return (
          <div key={item.key || item[labelKey] || idx} className="hbar-row">
            <div className="hbar-meta">
              <span className="hbar-label" title={String(item[labelKey])}>
                {item[labelKey]}
              </span>
              <span className="hbar-val mono">{formatValue(v, item)}</span>
            </div>
            <div className="hbar-track">
              <div className="hbar-fill" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Crisp two-part split bar (e.g., Rework vs. Scrap cost distribution).
 */
export function SplitDistributionBar({ segments = [], unit = '' }) {
  const total = segments.reduce((s, seg) => s + Math.max(0, Number(seg.value) || 0), 0);
  if (total <= 0) {
    return <div className="chart-empty">Configurez les paramètres de coût et importez des événements QC pour afficher la répartition.</div>;
  }

  return (
    <div className="stack-12">
      <div className="split-bar" role="img">
        {segments.map((seg) => {
          const val = Math.max(0, Number(seg.value) || 0);
          const pct = (val / total) * 100;
          if (pct <= 0) return null;
          return (
            <div
              key={seg.key}
              className="split-seg"
              style={{ width: `${pct}%`, background: seg.color }}
              title={`${seg.label}: ${val.toFixed(1)} ${unit} (${pct.toFixed(1)}%)`}
            />
          );
        })}
      </div>
      <div className="split-legend">
        {segments.map((seg) => {
          const val = Math.max(0, Number(seg.value) || 0);
          const pct = (val / total) * 100;
          return (
            <div key={seg.key} className="split-legend-item">
              <span className="chart-swatch" style={{ background: seg.color }} />
              <span className="text-secondary">{seg.label}</span>
              <span className="mono" style={{ color: '#fff', fontWeight: 700, marginLeft: 'auto' }}>
                {val.toFixed(1)} {unit} ({pct.toFixed(1)}%)
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Industrial Defect Pareto Chart: occurrence bars + cumulative percentage line.
 */
export function ParetoChart({
  data = [],
  labelKey = 'defectId',
  valueKey = 'occurrences',
  height = 240,
  emptyText = 'Aucune occurrence de défaut à analyser.',
}) {
  if (!data || data.length === 0) {
    return <div className="chart-empty">{emptyText}</div>;
  }

  const sliced = data.slice(0, 8);
  const total = sliced.reduce((s, d) => s + Math.max(0, Number(d[valueKey]) || 0), 0);
  if (total <= 0) return <div className="chart-empty">{emptyText}</div>;

  const width = 640;
  const padL = 44;
  const padR = 46;
  const padT = 18;
  const padB = 40;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const maxBar = Math.max(...sliced.map((d) => Number(d[valueKey]) || 0), 1) * 1.15;
  const slotW = innerW / sliced.length;
  const barW = Math.min(46, slotW * 0.62);

  let running = 0;
  const pts = sliced.map((d, idx) => {
    const val = Math.max(0, Number(d[valueKey]) || 0);
    running += val;
    const cumPct = (running / total) * 100;
    const cx = padL + idx * slotW + slotW / 2;
    const barH = (val / maxBar) * innerH;
    const barY = padT + innerH - barH;
    const lineY = padT + innerH - (cumPct / 100) * innerH;
    return { d, val, cumPct, cx, barH, barY, lineY };
  });

  const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.cx.toFixed(1)} ${p.lineY.toFixed(1)}`).join(' ');
  const y80 = padT + innerH * 0.2;

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" role="img">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + innerH - t * innerH;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray={t === 0 ? undefined : '3 4'} />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#7c90aa" fontFamily="var(--font-mono)">
                {Math.round(maxBar * t)}
              </text>
              <text x={width - padR + 8} y={y + 4} textAnchor="start" fontSize="10" fill="#7c90aa" fontFamily="var(--font-mono)">
                {Math.round(t * 100)}%
              </text>
            </g>
          );
        })}

        {/* 80% Pareto reference line */}
        <line x1={padL} y1={y80} x2={width - padR} y2={y80} stroke="#f59e0b" strokeDasharray="4 4" strokeOpacity="0.6" />

        {pts.map((p, i) => (
          <g key={i}>
            <rect x={p.cx - barW / 2} y={p.barY} width={barW} height={Math.max(0, p.barH)} rx="4" fill="#3b82f6">
              <title>{`${p.d[labelKey]} : ${p.val} occ. (${p.cumPct.toFixed(1)}% cumulé)`}</title>
            </rect>
            <text x={p.cx} y={height - 12} textAnchor="middle" fontSize="9.5" fill="#9fb0c6" fontFamily="var(--font-mono)">
              {String(p.d[labelKey] || '').slice(0, 10)}
            </text>
          </g>
        ))}

        <path d={pathD} fill="none" stroke="#14b8a6" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        {pts.map((p, i) => (
          <circle key={i} cx={p.cx} cy={p.lineY} r="3.8" fill="#14b8a6" stroke="#0a1019" strokeWidth="1.4">
            <title>{`${p.d[labelKey]} · Cumul : ${p.cumPct.toFixed(1)}%`}</title>
          </circle>
        ))}
      </svg>
      <div className="chart-legend">
        <span className="chart-legend-item"><span className="chart-swatch" style={{ background: '#3b82f6' }} />Occurrences défaut</span>
        <span className="chart-legend-item"><span className="chart-swatch" style={{ background: '#14b8a6' }} />% cumulé</span>
        <span className="chart-legend-item"><span className="chart-swatch" style={{ background: '#f59e0b' }} />Seuil 80%</span>
      </div>
    </div>
  );
}
