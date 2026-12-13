import React from 'react';
import { ARROW_GLYPH, formatDistance, formatDuration, formatClock } from '../../services/geoService';

/**
 * Google-Maps style navigation card: big next-turn arrow + distance, remaining distance / time /
 * arrival clock, and the upcoming steps list. Pure presentational — the page owns the state.
 */
export default function TurnByTurnPanel({
  route,
  nav, // { next, distToNextM, remainingM, remainingMin, offRoute, arrived, simulated }
  voiceOn,
  onToggleVoice,
  onStop
}) {
  if (!route || !nav) return null;
  const arrival = new Date(Date.now() + nav.remainingMin * 60000);
  const upcoming = route.steps.filter((s) => s.startAlongM > (nav.alongM || 0) + 1).slice(0, 5);

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px', borderRadius: 14,
          background: nav.arrived ? 'linear-gradient(135deg,#047857,#10b981)' : 'linear-gradient(135deg,#0b3a5c,#0e5a85)',
          border: '1px solid rgba(34,200,255,0.4)', color: '#fff'
        }}
      >
        <div style={{ fontSize: 38, lineHeight: 1, minWidth: 48, textAlign: 'center' }}>
          {nav.arrived ? '🏁' : ARROW_GLYPH[nav.next.arrow] || '⬆️'}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 22, fontWeight: 800 }}>
            {nav.arrived ? 'Arrived' : formatDistance(nav.distToNextM)}
          </div>
          <div style={{ fontSize: 13, opacity: 0.95 }}>
            {nav.arrived ? 'You have reached the destination hospital.' : nav.next.instruction}
          </div>
        </div>
      </div>

      {nav.offRoute && (
        <div style={{ padding: '8px 12px', borderRadius: 10, background: 'rgba(245,183,56,0.15)', border: '1px solid rgba(245,183,56,0.5)', color: '#f5b738', fontSize: 12, fontWeight: 700 }}>
          ⚠ You left the route — recalculating…
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
        {[
          ['Remaining', formatDistance(nav.remainingM)],
          ['Time left', formatDuration(nav.remainingMin)],
          ['Arrive by', formatClock(arrival)]
        ].map(([k, v]) => (
          <div key={k} style={{ padding: '8px 6px', textAlign: 'center', borderRadius: 10, background: 'rgba(255,255,255,0.04)', border: '1px solid var(--rb-border)' }}>
            <small style={{ fontSize: 10, color: 'var(--rb-text-muted)' }}>{k}</small>
            <b style={{ display: 'block', fontSize: 15, color: 'var(--rb-cyan)' }}>{v}</b>
          </div>
        ))}
      </div>

      <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(100, Math.max(0, nav.progressPct))}%`, height: '100%', background: 'linear-gradient(90deg,#14e4b8,#22c8ff)', transition: 'width .6s' }} />
      </div>

      {upcoming.length > 0 && (
        <div style={{ display: 'grid', gap: 4, maxHeight: 150, overflowY: 'auto' }}>
          <small style={{ color: 'var(--rb-text-muted)', fontWeight: 700 }}>THEN</small>
          {upcoming.map((s, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, color: 'var(--rb-text-main)' }}>
              <span style={{ width: 22, textAlign: 'center' }}>{ARROW_GLYPH[s.arrow] || '⬆️'}</span>
              <span style={{ flex: 1 }}>{s.instruction}</span>
              <span style={{ color: 'var(--rb-text-muted)' }}>{formatDistance(s.startAlongM - (nav.alongM || 0))}</span>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onToggleVoice} className="btn-hero-secondary" style={{ flex: 1, padding: '8px 10px', fontSize: 12 }}>
          {voiceOn ? '🔊 Voice on' : '🔇 Voice off'}
        </button>
        <button type="button" onClick={onStop} style={{ flex: 1, padding: '8px 10px', fontSize: 12, borderRadius: 10, border: 'none', background: '#ef4444', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
          ■ End navigation
        </button>
      </div>
      {nav.simulated && (
        <small style={{ color: '#f5b738' }}>Demo drive in progress — the vehicle is simulated along the real road route.</small>
      )}
    </div>
  );
}
