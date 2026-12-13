import React, { useState, useEffect, useRef } from 'react';
import { notificationService } from '../../services/notificationService';

export default function NotificationCenter() {
  const [notifications, setNotifications] = useState([]);
  const [open, setOpen] = useState(false);
  const panelRef = useRef(null);

  const load = async () => {
    const data = await notificationService.getNotifications();
    setNotifications(data);
  };

  useEffect(() => {
    load();
    const unsub = notificationService.subscribe(() => load());

    const handleOutside = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => {
      unsub();
      document.removeEventListener('mousedown', handleOutside);
    };
  }, []);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const handleMarkRead = async (id) => {
    const updated = await notificationService.markAsRead(id);
    setNotifications(updated);
  };

  const handleMarkAll = async () => {
    const updated = await notificationService.markAllRead();
    setNotifications(updated);
  };

  const getIcon = (type) => {
    if (type?.includes('emergency') || type?.includes('delay')) return '🚨';
    if (type?.includes('ambulance')) return '🚑';
    if (type?.includes('bed')) return '🛏️';
    if (type?.includes('accept')) return '✅';
    if (type?.includes('reject')) return '❌';
    return '🔔';
  };

  return (
    <div ref={panelRef} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        title="Real-time Notification Center"
        style={{
          position: 'relative',
          width: 38,
          height: 38,
          borderRadius: 12,
          border: '1px solid rgba(56,198,232,0.25)',
          background: 'rgba(8,24,40,0.75)',
          color: '#e2e8f0',
          fontSize: 17,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        🔔
        {unreadCount > 0 && (
          <span style={{
            position: 'absolute',
            top: -5,
            right: -5,
            minWidth: 18,
            height: 18,
            borderRadius: 999,
            background: '#ef4444',
            color: '#fff',
            fontSize: 10,
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 4px'
          }}>
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div style={{
          position: 'absolute',
          right: 0,
          top: 46,
          width: 340,
          maxHeight: 420,
          overflowY: 'auto',
          background: '#081828',
          border: '1px solid rgba(34,200,255,0.3)',
          borderRadius: 14,
          boxShadow: '0 16px 40px rgba(0,0,0,0.55)',
          zIndex: 999,
          padding: 12
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 8, borderBottom: '1px solid rgba(148,163,184,0.15)' }}>
            <strong style={{ fontSize: 13, color: '#f8fafc' }}>Notifications ({unreadCount} unread)</strong>
            {unreadCount > 0 && (
              <button type="button" onClick={handleMarkAll} style={{ background: 'transparent', border: 'none', color: '#14e4b8', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>
                Mark all read
              </button>
            )}
          </div>

          <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
            {notifications.length === 0 ? (
              <p style={{ fontSize: 12, color: '#94a3b8', textAlign: 'center', padding: 16 }}>No notifications yet.</p>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => !n.is_read && handleMarkRead(n.id)}
                  style={{
                    padding: '9px 10px',
                    borderRadius: 10,
                    background: n.is_read ? 'rgba(15,23,42,0.5)' : 'rgba(34,200,255,0.1)',
                    border: n.is_read ? '1px solid rgba(148,163,184,0.1)' : '1px solid rgba(34,200,255,0.3)',
                    cursor: n.is_read ? 'default' : 'pointer',
                    fontSize: 12
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                    <strong style={{ color: n.is_read ? '#cbd5e1' : '#22c8ff' }}>{getIcon(n.type)} {n.title}</strong>
                    {!n.is_read && <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#14e4b8', flexShrink: 0, marginTop: 4 }} />}
                  </div>
                  <p style={{ color: '#94a3b8', fontSize: 11, marginTop: 3 }}>{n.message}</p>
                  <span style={{ color: '#64748b', fontSize: 10 }}>{new Date(n.created_at).toLocaleString()}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
