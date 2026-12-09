import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { matchingService } from '../../services/matchingService';

export default function SmartHospitalMatcher({
  initialSpecialty = '',
  initialUrgency = 'High',
  originHospitalId = null,
  onSelectHospital
}) {
  const navigate = useNavigate();
  const [specialty, setSpecialty] = useState(initialSpecialty);
  const [urgency, setUrgency] = useState(initialUrgency);
  const [needsIcu, setNeedsIcu] = useState(initialUrgency === 'Critical');
  const [needsPicu, setNeedsPicu] = useState(false);
  const [category, setCategory] = useState('All');
  const [city, setCity] = useState('All');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);

  const runMatch = async () => {
    setLoading(true);
    try {
      const ranked = await matchingService.recommendHospitals({
        requiredSpecialty: specialty,
        urgency,
        needsIcu,
        needsPicu,
        preferredCategory: category,
        preferredCity: city,
        originHospitalId
      });
      setResults(ranked.slice(0, 5));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runMatch();
  }, [specialty, urgency, needsIcu, needsPicu, category, city, originHospitalId]);

  return (
    <div style={{
      background: 'rgba(15, 23, 42, 0.72)',
      border: '1px solid rgba(34, 200, 255, 0.25)',
      borderRadius: 14,
      padding: 16,
      marginTop: 12
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <strong style={{ color: '#22c8ff', fontSize: 13 }}>🤖 AI Smart Hospital Matching</strong>
          <p style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
            Ranked from live database capacity &amp; distance. Assists administrators — final decision remains with clinical staff.
          </p>
        </div>
        <button type="button" onClick={runMatch} style={{ padding: '6px 12px', borderRadius: 8, background: 'rgba(34,200,255,0.15)', color: '#22c8ff', border: '1px solid rgba(34,200,255,0.3)', fontSize: 12, cursor: 'pointer' }}>
          {loading ? 'Scoring...' : 'Re-rank Matches'}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginBottom: 12 }}>
        <input
          type="text"
          placeholder="Specialty (e.g. Cardiology)"
          value={specialty}
          onChange={(e) => setSpecialty(e.target.value)}
          style={{ padding: '7px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(148,163,184,0.2)', fontSize: 12 }}
        />
        <select value={city} onChange={(e) => setCity(e.target.value)} style={{ padding: '7px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(148,163,184,0.2)', fontSize: 12 }}>
          <option value="All">All Tricity</option>
          <option value="Chandigarh">Chandigarh</option>
          <option value="Mohali">Mohali</option>
          <option value="Panchkula">Panchkula</option>
          <option value="Zirakpur">Zirakpur</option>
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ padding: '7px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(148,163,184,0.2)', fontSize: 12 }}>
          <option value="All">Gov &amp; Private</option>
          <option value="Government">Government</option>
          <option value="Private">Private</option>
        </select>
        <select value={urgency} onChange={(e) => setUrgency(e.target.value)} style={{ padding: '7px 10px', borderRadius: 8, background: '#0b1526', color: '#fff', border: '1px solid rgba(148,163,184,0.2)', fontSize: 12 }}>
          <option value="Critical">Critical</option>
          <option value="High">High</option>
          <option value="Moderate">Moderate</option>
          <option value="Low">Low</option>
        </select>
      </div>

      <div style={{ display: 'flex', gap: 16, marginBottom: 12, fontSize: 12, color: '#cbd5e1' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={needsIcu} onChange={(e) => setNeedsIcu(e.target.checked)} />
          Requires ICU Bed
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={needsPicu} onChange={(e) => setNeedsPicu(e.target.checked)} />
          Requires PICU Bed
        </label>
      </div>

      <div style={{ display: 'grid', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
        {results.map((item, idx) => (
          <div key={item.hospital.id} style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            padding: '10px 12px',
            borderRadius: 10,
            background: idx === 0 ? 'rgba(20, 228, 184, 0.08)' : 'rgba(15, 23, 42, 0.9)',
            border: idx === 0 ? '1px solid rgba(20, 228, 184, 0.35)' : '1px solid rgba(148, 163, 184, 0.15)'
          }}>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, color: '#f8fafc', fontSize: 13 }}>#{idx + 1} {item.hospital.name}</span>
                <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, background: 'rgba(34,200,255,0.15)', color: '#22c8ff' }}>
                  Match {item.score}%
                </span>
                <span style={{ fontSize: 11, color: '#94a3b8' }}>
                  {item.hospital.city} · {item.hospital.category}
                </span>
              </div>
              <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4 }}>
                {item.reasons.join(' · ')}
              </div>
              <div style={{ fontSize: 11, color: '#14e4b8', marginTop: 3 }}>
                Beds: {item.generalAvailable} Gen · {item.icuAvailable} ICU · {item.picuAvailable} PICU · {item.distanceKm} km (~{item.estimatedMinutes} min)
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {onSelectHospital && (
                <button
                  type="button"
                  onClick={() => onSelectHospital(item.hospital)}
                  style={{ padding: '6px 10px', borderRadius: 8, background: '#14e4b8', color: '#04121f', fontWeight: 700, border: 'none', fontSize: 11, cursor: 'pointer' }}
                >
                  Confirm Hospital
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/map')}
                style={{ padding: '5px 10px', borderRadius: 8, background: 'transparent', color: '#22c8ff', border: '1px solid rgba(34,200,255,0.3)', fontSize: 11, cursor: 'pointer' }}
              >
                View Map
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
