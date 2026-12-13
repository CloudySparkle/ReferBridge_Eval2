import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { hospitalService } from '../services/hospitalService';
import { referralService } from '../services/referralService';

const NETWORK_NODES = [
  { id: 'H1', cx: 90, cy: 70, title: 'PGIMER Chandigarh', info: '1,900 Beds · Trauma, Cardiology, Neuro' },
  { id: 'H2', cx: 410, cy: 70, title: 'Fortis Hospital Mohali', info: '262 Beds · Cardiac, Oncology, ICU' },
  { id: 'H3', cx: 70, cy: 270, title: 'GMCH Sector 32', info: '900 Beds · Emergency, Burn Unit, Ortho' },
  { id: 'H4', cx: 430, cy: 270, title: 'Paras Hospital Panchkula', info: '250 Beds · Emergency, Neurosciences' },
  { id: 'H5', cx: 250, cy: 320, title: 'Lifeline Hospital Zirakpur', info: '210 Beds · Trauma, Critical Care' }
];

export default function Home() {
  const { user, profile } = useAuth();
  const [hospitals, setHospitals] = useState([]);
  const [referrals, setReferrals] = useState([]);
  const [tooltip, setTooltip] = useState({
    title: 'Active Referral Matrix',
    info: 'Hover over any hospital node to inspect capacity'
  });

  useEffect(() => {
    Promise.all([hospitalService.getHospitals(), referralService.getReferrals()])
      .then(([hList, rList]) => {
        setHospitals(hList || []);
        setReferrals(rList || []);
      })
      .catch(() => {});
  }, []);

  const displayName = profile?.display_name || user?.email?.split('@')[0] || 'Admin';
  const email = user?.email || profile?.email || 'admin@referbridge.com';
  const avatarLetter = displayName.charAt(0).toUpperCase();

  const totalSpecialties = new Set(hospitals.flatMap((h) => h.specialties || [])).size || 12;
  const acceptedCount = referrals.filter((r) => ['Accepted', 'Completed', 'Arrived', 'In Transit'].includes(r.status)).length;

  const tickerItems = referrals.length > 0
    ? referrals.slice(0, 6).map((r) => {
        const icon = r.status === 'Accepted' || r.status === 'Completed' ? '✅' : r.urgency === 'Critical' ? '🚨' : '⚠️';
        const fromName = r.sending_hospital?.name || 'Origin Hospital';
        const toName = r.receiving_hospital?.name || 'Partner Facility';
        return `${icon} ${r.referral_code} · ${r.patient?.primary_condition || r.referral_reason} · ${fromName} → ${toName} · ${r.status}`;
      })
    : [
        '🚨 REQ-101 · Cardiac Emergency · Lotus Care → PGIMER · Accepted',
        '⚠️ REQ-103 · Stroke Unit · Green Valley → Searching ICU...',
        '✅ REQ-105 · Acute Appendicitis · Civil Hospital → GMCH 32 · Dispatched'
      ];

  return (
    <div style={{ position: 'relative', minHeight: '100vh', padding: '24px 32px 48px' }}>
      {/* Animated Background Particles & Video */}
      <div className="particle-field" aria-hidden="true">
        {Array.from({ length: 12 }).map((_, i) => (
          <div className="particle" key={i} />
        ))}
      </div>

      <video className="home-video-background" autoPlay muted loop playsInline preload="auto" aria-hidden="true">
        <source src="/assets/home-network-background.mp4" type="video/mp4" />
      </video>
      <div className="home-video-overlay" aria-hidden="true" />

      <div className="home-main" style={{ padding: 0 }}>
        {/* Top Header */}
        <header className="home-top fade-in-up">
          <div>
            <p className="eyebrow">HOSPITAL REFERRAL NETWORK</p>
            <h1>Welcome back, <span>{displayName}</span> 👋</h1>
            <p className="top-desc">Coordinate capacity, emergency referrals, live ambulance GPS and partner hospitals from a single command hub.</p>
          </div>
          <div className="topbar-quick-actions">
            <Link className="profile-chip" to="/profile" title="View & Edit Hospital Profile">
              <div className="avatar-circle">{avatarLetter}</div>
              <div className="profile-chip-text">
                <b>{displayName}</b>
                <small>{email}</small>
              </div>
            </Link>
          </div>
        </header>

        {/* Animated Patient Journey Story Card */}
        <section className="journey-story-card fade-in-up" aria-label="Patient referral journey animation">
          <div className="journey-header">
            <div className="journey-badge">
              <span className="live-radar-dot" />
              <span>LIVE REFERRAL JOURNEY</span>
            </div>
            <p className="journey-tagline">See how ReferBridge coordinates critical care in real time</p>
          </div>

          <div className="journey-track">
            <div className="journey-step">
              <div className="journey-node"><div className="jnode-icon">🚑</div><div className="jnode-pulse" /></div>
              <div className="journey-label">
                <strong>Patient Arrives</strong>
                <span>Emergency triage · Origin</span>
              </div>
            </div>

            <div className="journey-connector">
              <div className="conn-line" />
              <div className="conn-dot moving" />
            </div>

            <div className="journey-step">
              <div className="journey-node danger"><div className="jnode-icon">⚠</div><div className="jnode-pulse danger" /></div>
              <div className="journey-label">
                <strong>ICU Full</strong>
                <span>Referred · No capacity</span>
              </div>
              <div className="journey-badge-mini danger">FULL</div>
            </div>

            <div className="journey-connector">
              <div className="conn-line" />
              <div className="conn-dot moving" style={{ animationDelay: '1.2s' }} />
            </div>

            <div className="journey-step">
              <div className="journey-node hub">
                <div className="jnode-icon">🔍</div>
                <div className="jnode-pulse hub" />
                <div className="jnode-pulse hub delay1" />
              </div>
              <div className="journey-label">
                <strong>ReferBridge</strong>
                <span>Scanning network · AI Match</span>
              </div>
              <div className="journey-badge-mini hub">LIVE</div>
            </div>

            <div className="journey-connector">
              <div className="conn-line" />
              <div className="conn-dot moving green" style={{ animationDelay: '2.4s' }} />
            </div>

            <div className="journey-step">
              <div className="journey-node success"><div className="jnode-icon">✅</div><div className="jnode-pulse success" /></div>
              <div className="journey-label">
                <strong>Match Found</strong>
                <span>Live GPS Ambulance Dispatched</span>
              </div>
              <div className="journey-badge-mini success">OPEN</div>
            </div>

            <div className="journey-connector">
              <div className="conn-line" />
              <div className="conn-dot moving green" style={{ animationDelay: '3.6s' }} />
            </div>

            <div className="journey-step">
              <div className="journey-node final"><div className="jnode-icon">🏥</div><div className="jnode-pulse final" /></div>
              <div className="journey-label">
                <strong>Care Delivered</strong>
                <span>Digital Handoff Complete</span>
              </div>
              <div className="journey-badge-mini final">SAVED</div>
            </div>
          </div>

          {/* Live Ticker */}
          <div className="journey-ticker">
            <span className="ticker-label">LIVE ACTIVITY</span>
            <div className="ticker-scroll">
              <div className="ticker-inner">
                {[...tickerItems, ...tickerItems].map((t, idx) => (
                  <span className="tick" key={idx}>{t}</span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Hero Card with Network Map */}
        <section className="hero-card fade-in-up">
          <div className="hero-copy">
            <div className="live-pill">
              <span className="live-radar-dot" />
              <span>LIVE HOSPITAL NETWORK</span>
            </div>
            <h2>When one hospital can't help,<br /><span>the network keeps care moving.</span></h2>
            <p>
              ReferBridge gives hospital administrators across Chandigarh, Mohali, Panchkula, and Zirakpur a shared real-time view of bed capacity, AI hospital matching, live ambulance GPS tracking, and incoming referral requests.
            </p>

            <div className="hero-actions">
              <Link to="/dashboard" className="btn-hero-primary btn-ripple">Open Admin Dashboard →</Link>
              <Link to="/network" className="btn-hero-secondary btn-ripple">View Hospital Network</Link>
            </div>

            <div className="stats">
              <div className="stat-box">
                <b>{hospitals.length || 20}</b>
                <span>Partner hospitals</span>
              </div>
              <div className="stat-box">
                <b>{totalSpecialties}</b>
                <span>Core specialties</span>
              </div>
              <div className="stat-box">
                <b>24/7</b>
                <span>Capacity visibility</span>
              </div>
              <div className="stat-box">
                <b>{140 + acceptedCount}</b>
                <span>Lives connected</span>
              </div>
            </div>
          </div>

          <div className="network-card">
            <div className="network-head">
              <span>NETWORK MAP</span>
              <b className="sync-status"><span className="live-radar-dot" /> REAL-TIME SYNC</b>
            </div>

            <svg viewBox="0 0 500 360" className="network-svg" aria-label="Hospital network transfer routes animation">
              <defs>
                <filter id="nodeGlow" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <linearGradient id="routeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#22c8ff" stopOpacity="0.7" />
                  <stop offset="100%" stopColor="#14e4b8" stopOpacity="0.3" />
                </linearGradient>
              </defs>

              <g className="routes">
                <path d="M250 180 L90 70" stroke="url(#routeGrad)" />
                <path d="M250 180 L410 70" stroke="url(#routeGrad)" />
                <path d="M250 180 L70 270" stroke="url(#routeGrad)" />
                <path d="M250 180 L430 270" stroke="url(#routeGrad)" />
                <path d="M250 180 L250 320" stroke="url(#routeGrad)" />
                <path d="M90 70 L410 70" stroke="rgba(34,200,255,0.15)" strokeDasharray="4,4" />
                <path d="M70 270 L430 270" stroke="rgba(34,200,255,0.15)" strokeDasharray="4,4" />
              </g>

              <g className="nodes">
                {NETWORK_NODES.map((node) => (
                  <g
                    key={node.id}
                    className="node-group"
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setTooltip({ title: node.title, info: node.info })}
                  >
                    <circle cx={node.cx} cy={node.cy} r="14" className="node-circle" filter="url(#nodeGlow)" />
                    <text x={node.cx} y={node.cy + 4} textAnchor="middle" className="node-icon">{node.id}</text>
                  </g>
                ))}
              </g>

              <circle className="core-halo" cx="250" cy="180" r="36" />
              <circle className="core-halo-2" cx="250" cy="180" r="28" />
              <circle className="core" cx="250" cy="180" r="22" filter="url(#nodeGlow)" />
              <text x="250" y="186" textAnchor="middle" className="core-text">🔮</text>

              <g className="pulse-dot"><circle r="5"><animateMotion dur="2.2s" repeatCount="indefinite" path="M250 180 L90 70" /></circle></g>
              <g className="pulse-dot green"><circle r="5"><animateMotion dur="2.7s" begin="0.4s" repeatCount="indefinite" path="M250 180 L430 270" /></circle></g>
              <g className="pulse-dot blue"><circle r="5"><animateMotion dur="2.5s" begin="0.9s" repeatCount="indefinite" path="M250 180 L250 320" /></circle></g>
              <g className="pulse-dot"><circle r="5"><animateMotion dur="3.1s" begin="1.2s" repeatCount="indefinite" path="M410 70 L250 180" /></circle></g>
              <g className="pulse-dot green"><circle r="5"><animateMotion dur="2.9s" begin="0.7s" repeatCount="indefinite" path="M70 270 L250 180" /></circle></g>
            </svg>

            <div className="network-tooltip-card">
              <strong>{tooltip.title}</strong>
              <span>{tooltip.info}</span>
            </div>

            <div className="network-note">
              <b>Active Referral Matrix</b>
              <span>Live capacity synchronization across regional emergency centers</span>
            </div>
          </div>
        </section>

        {/* Quick Actions Grid */}
        <section className="quick-grid fade-in-up">
          <Link to="/beds" className="quick-card btn-ripple">
            <div className="quick-icon-wrap" style={{ background: 'rgba(45,213,131,0.15)', color: 'var(--rb-green)' }}>🛏️</div>
            <div>
              <b>Manage Beds</b>
              <small>Update ICU, PICU, Trauma &amp; general ward capacity</small>
            </div>
            <strong className="quick-arrow">→</strong>
          </Link>

          <Link to="/requests" className="quick-card btn-ripple">
            <div className="quick-icon-wrap" style={{ background: 'rgba(34,200,255,0.15)', color: 'var(--rb-cyan)' }}>📥</div>
            <div>
              <b>Review Requests</b>
              <small>Triage, AI-match and accept incoming patient referrals</small>
            </div>
            <strong className="quick-arrow">→</strong>
          </Link>

          <Link to="/map" className="quick-card btn-ripple">
            <div className="quick-icon-wrap" style={{ background: 'rgba(245,183,56,0.15)', color: 'var(--rb-yellow)' }}>🗺️</div>
            <div>
              <b>Live Hospital Map</b>
              <small>Nearest hospitals from your location &amp; turn-by-turn route</small>
            </div>
            <strong className="quick-arrow">→</strong>
          </Link>

          <Link to="/analytics" className="quick-card btn-ripple">
            <div className="quick-icon-wrap" style={{ background: 'rgba(139,106,255,0.15)', color: 'var(--rb-purple)' }}>📈</div>
            <div>
              <b>View Analytics</b>
              <small>Track trends, AI insights &amp; export PDF reports</small>
            </div>
            <strong className="quick-arrow">→</strong>
          </Link>
        </section>
      </div>
    </div>
  );
}
