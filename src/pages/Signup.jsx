import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import '../styles/signup.css';

export default function Signup() {
  const { register } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [adminName, setAdminName] = useState('');
  const [hospitalName, setHospitalName] = useState('');
  const [city, setCity] = useState('Chandigarh');
  const [role, setRole] = useState('admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [infoText, setInfoText] = useState('');

  const getStrength = (pw) => {
    if (!pw) return { label: 'Weak', width: '0%', color: '#ef4444' };
    let score = 0;
    if (pw.length >= 6) score++;
    if (pw.length >= 10) score++;
    if (/[A-Z]/.test(pw) && /[0-9]/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    if (score <= 1) return { label: 'Weak', width: '30%', color: '#ef4444' };
    if (score === 2) return { label: 'Moderate', width: '65%', color: '#f59e0b' };
    return { label: 'Strong', width: '100%', color: '#10b981' };
  };

  const strength = getStrength(password);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorText('');
    setInfoText('');

    if (!adminName.trim() || !hospitalName.trim() || !email.trim()) {
      setErrorText('Please complete all required hospital and administrator fields.');
      return;
    }
    if (password.length < 6) {
      setErrorText('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorText('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await register({
        email: email.trim(),
        password,
        displayName: adminName.trim(),
        hospitalName: hospitalName.trim(),
        city,
        role
      });
      setInfoText('Registration successful! Redirecting to login...');
      showToast('Hospital account registered! You can now sign in.', 'success', '✅');
      setTimeout(() => navigate('/login'), 1200);
    } catch (err) {
      setErrorText(err.message || 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page">
      <div className="brand-panel">
        <div className="brand-content fade-in-up">
          <Link to="/login" className="brand-mark">
            <span className="brand-mark-icon">
              <img src="/assets/referbridge-icon.png" alt="ReferBridge logo" style={{ width: 24, height: 24, objectFit: 'contain' }} />
            </span>
            <span className="brand-name">Refer<span>Bridge</span></span>
          </Link>

          <div className="live-pill" style={{ marginBottom: 20 }}>
            <span className="live-radar-dot" />
            <span>HOSPITAL ONBOARDING PORTAL</span>
          </div>

          <h1 className="brand-tagline">Bring your medical facility onto the referral network</h1>
          <p className="brand-sub">
            Register to coordinate bed capacity, triage critical patient transfers, track live ambulances, and access partner hospital specialties in real-time.
          </p>

          <ul className="checklist">
            <li><span className="check-icon">✓</span> <span>Track general, ICU, PICU &amp; trauma capacity dynamically</span></li>
            <li><span className="check-icon">✓</span> <span>Triage &amp; accept incoming referral transfers with AI matching</span></li>
            <li><span className="check-icon">✓</span> <span>Live GPS ambulance dispatch &amp; driver coordination</span></li>
            <li><span className="check-icon">✓</span> <span>Monitor hospital demand &amp; export PDF analytics</span></li>
          </ul>
        </div>
      </div>

      <div className="auth-panel">
        <div className="auth-card fade-in-up">
          <div className="auth-card-top">
            <p className="eyebrow">CREATE ACCOUNT</p>
          </div>

          <h2 className="auth-title">Register Hospital</h2>
          <p className="auth-subtitle">Sets up your credentials and hospital capacity profile.</p>

          {errorText && (
            <div className="error-box" style={{ display: 'flex' }}>
              <span>⚠</span>
              <span>{errorText}</span>
            </div>
          )}
          {infoText && (
            <div className="info-box" style={{ display: 'flex' }}>
              <span>✓</span>
              <span>{infoText}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label htmlFor="adminName">Full Name / Medical Director</label>
              <input id="adminName" type="text" placeholder="e.g. Dr. Priya Sharma" value={adminName} onChange={(e) => setAdminName(e.target.value)} required />
            </div>

            <div className="field-split">
              <div className="field">
                <label htmlFor="hospitalName">Hospital / Facility</label>
                <input id="hospitalName" type="text" placeholder="e.g. Fortis Mohali" value={hospitalName} onChange={(e) => setHospitalName(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="city">City (Permitted Zone)</label>
                <select id="city" value={city} onChange={(e) => setCity(e.target.value)} style={{ width: '100%', padding: '12px 14px', borderRadius: 10, background: 'rgba(15,23,42,0.85)', color: '#fff', border: '1px solid rgba(148,163,184,0.2)' }}>
                  <option value="Chandigarh">Chandigarh</option>
                  <option value="Mohali">Mohali</option>
                  <option value="Panchkula">Panchkula</option>
                  <option value="Zirakpur">Zirakpur</option>
                </select>
              </div>
            </div>

            <div className="field-split">
              <div className="field">
                <label htmlFor="email">Official Email</label>
                <input id="email" type="email" placeholder="admin@hospital.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="role">Account Role</label>
                <select id="role" value={role} onChange={(e) => setRole(e.target.value)} style={{ width: '100%', padding: '12px 14px', borderRadius: 10, background: 'rgba(15,23,42,0.85)', color: '#fff', border: '1px solid rgba(148,163,184,0.2)' }}>
                  <option value="admin">Hospital Admin</option>
                  <option value="hospital_staff">Hospital Staff</option>
                  <option value="doctor">Doctor</option>
                  <option value="dispatcher">Dispatcher</option>
                  <option value="driver">Ambulance Driver</option>
                </select>
              </div>
            </div>

            <div className="field-split">
              <div className="field">
                <label htmlFor="password">Password</label>
                <input id="password" type="password" placeholder="At least 6 chars" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="confirmPassword">Confirm Password</label>
                <input id="confirmPassword" type="password" placeholder="Re-enter password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
              </div>
            </div>

            {password && (
              <div className="strength-meter-wrap" style={{ display: 'block' }}>
                <div className="strength-labels">
                  <span>Password Security:</span>
                  <strong style={{ color: strength.color }}>{strength.label}</strong>
                </div>
                <div className="strength-track">
                  <div className="strength-bar" style={{ width: strength.width, background: strength.color }} />
                </div>
              </div>
            )}

            <button type="submit" className="btn-primary btn-ripple" disabled={loading}>
              <span>{loading ? 'Registering...' : 'Complete Registration'}</span>
              <span style={{ fontSize: 16 }}>→</span>
            </button>
          </form>

          <p className="switch-auth">Already registered? <Link to="/login">Log in here</Link></p>
        </div>
      </div>
    </div>
  );
}
