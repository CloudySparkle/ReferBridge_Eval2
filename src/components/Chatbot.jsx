import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { aiService } from '../services/aiService';

const DEFAULT_SUGGESTIONS = [
  'Nearest hospital to me',
  'Find hospitals in Mohali with available ICU beds',
  'How many referrals are pending?',
  'Which hospital has the highest available bed capacity?',
];

function renderRich(text) {
  // minimal **bold** / *italic* renderer so replies don't show raw asterisks
  return String(text).split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^\*[^*\n]+\*$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export default function Chatbot() {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState('en-IN');
  const [suggestions, setSuggestions] = useState(DEFAULT_SUGGESTIONS);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);

  useEffect(() => {
    aiService.getHistory().then((hist) => {
      if (hist && hist.length > 0) {
        setMessages(hist);
      } else {
        setMessages([
          {
            id: 'welcome',
            role: 'assistant',
            content:
              "Hi! 👋 Ask me in **English, Hindi or Hinglish** — hospital beds, referrals, or the **nearest hospital** to you.",
            source: 'AI Knowledge',
            created_at: new Date().toISOString()
          }
        ]);
      }
    });
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, isOpen]);

  const sendMessage = async (textOverride = null) => {
    const query = (textOverride ?? input).trim();
    if (!query || loading) return;

    setErrorMsg('');
    if (!textOverride) setInput('');

    const userEntry = {
      id: 'u-' + Date.now(),
      role: 'user',
      content: query,
      created_at: new Date().toISOString()
    };

    setMessages((prev) => [...prev, userEntry]);
    await aiService.saveMessage(userEntry);

    setLoading(true);
    try {
      const res = await aiService.askCopilot(query, [...messages, userEntry]);
      const botEntry = {
        id: 'b-' + Date.now(),
        role: 'assistant',
        content: res.text,
        source: res.source || 'AI Knowledge',
        route: res.route,
        routeLabel: res.routeLabel,
        created_at: new Date().toISOString()
      };
      setMessages((prev) => [...prev, botEntry]);
      await aiService.saveMessage(botEntry);

      if (res.followUps?.length) setSuggestions(res.followUps);
      if (res.autoNavigate && res.route) navigate(res.route);
    } catch (err) {
      setErrorMsg(err.message || 'AI Copilot encountered an error.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegenerate = async () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUser) await sendMessage(lastUser.content);
  };

  const handleClear = async () => {
    await aiService.clearHistory();
    setMessages([
      {
        id: 'welcome-' + Date.now(),
        role: 'assistant',
        content: 'Conversation cleared. How can I assist you with ReferBridge today?',
        source: 'AI Knowledge',
        created_at: new Date().toISOString()
      }
    ]);
    setSuggestions(DEFAULT_SUGGESTIONS);
  };

  const handleCopy = (text) => {
    navigator.clipboard?.writeText(text);
  };

  useEffect(() => {
    const onOpenVoice = () => {
      setIsOpen(true);
      setTimeout(() => toggleVoice(), 150);
    };
    window.addEventListener('referbridge:open-voice-copilot', onOpenVoice);
    return () => {
      window.removeEventListener('referbridge:open-voice-copilot', onOpenVoice);
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch {}
      }
    };
  }, [voiceLang]);

  const toggleVoice = () => {
    setErrorMsg('');
    if (listening && recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      setListening(false);
      return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMsg('Voice input requires Chrome, Edge, or Safari with Web Speech API support.');
      return;
    }

    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      setErrorMsg('Microphone access requires HTTPS or localhost.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = voiceLang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;

      let finalTranscript = '';

      rec.onstart = () => {
        setListening(true);
      };

      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0]?.transcript || '';
          if (e.results[i].isFinal) {
            finalTranscript += t;
          } else {
            interim += t;
          }
        }
        const combined = (finalTranscript || interim).trim();
        if (combined) setInput(combined);
      };

      rec.onerror = (e) => {
        setListening(false);
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          setErrorMsg('Microphone permission denied. Allow mic access in browser site settings.');
        } else if (e.error === 'no-speech') {
          setErrorMsg('No speech detected. Please speak clearly near the mic.');
        } else if (e.error === 'network') {
          setErrorMsg('Speech recognition network error. Check internet connection.');
        } else {
          setErrorMsg(`Voice input error: ${e.error}`);
        }
      };

      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
        if (finalTranscript.trim()) {
          sendMessage(finalTranscript.trim());
        }
      };

      rec.start();
    } catch (err) {
      setListening(false);
      setErrorMsg(err.message || 'Could not start microphone.');
    }
  };

  return (
    <>
      <button
        type="button"
        className="referbot-launcher"
        onClick={() => setIsOpen((v) => !v)}
        aria-label="Open ReferBridge AI Copilot"
        style={{
          position: 'fixed',
          bottom: 24,
          right: 24,
          zIndex: 1100,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '12px 18px',
          borderRadius: 999,
          border: '1px solid rgba(34,200,255,0.45)',
          background: 'linear-gradient(135deg, #0b2239, #0f3456)',
          color: '#fff',
          fontWeight: 700,
          fontSize: 13,
          boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
          cursor: 'pointer'
        }}
      >
        <span>✨</span>
        <span>ReferBot AI</span>
        <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 999, background: '#14e4b8', color: '#04121f' }}>RAG</span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="ReferBridge AI Copilot"
          style={{
            position: 'fixed',
            bottom: 84,
            right: 24,
            width: 'min(400px, calc(100vw - 32px))',
            height: 540,
            zIndex: 1100,
            display: 'flex',
            flexDirection: 'column',
            background: '#081828',
            border: '1px solid rgba(34,200,255,0.35)',
            borderRadius: 18,
            boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
            overflow: 'hidden'
          }}
        >
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', background: 'rgba(15,23,42,0.9)', borderBottom: '1px solid rgba(148,163,184,0.15)' }}>
            <div>
              <strong style={{ color: '#f8fafc', fontSize: 14 }}>🤖 ReferBridge AI Copilot</strong>
              <div style={{ fontSize: 11, color: '#14e4b8' }}>● Live DB Connected · EN / HI / Hinglish</div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" onClick={handleRegenerate} title="Regenerate last response" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 14 }}>🔄</button>
              <button type="button" onClick={handleClear} title="Clear conversation" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 14 }}>🗑️</button>
              <button type="button" onClick={() => setIsOpen(false)} title="Close" style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 15 }}>✕</button>
            </div>
          </div>

          {/* Messages */}
          <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: m.role === 'user' ? 'rgba(34,200,255,0.18)' : 'rgba(15,23,42,0.85)',
                  border: m.role === 'user' ? '1px solid rgba(34,200,255,0.35)' : '1px solid rgba(148,163,184,0.18)',
                  color: '#f1f5f9',
                  fontSize: 12.5,
                  whiteSpace: 'pre-wrap',
                  lineHeight: 1.45
                }}
              >
                {renderRich(m.content)}
                {m.role === 'assistant' && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, paddingTop: 6, borderTop: '1px solid rgba(148,163,184,0.12)', fontSize: 10, color: '#94a3b8', gap: 8 }}>
                    <span style={{ padding: '2px 6px', borderRadius: 6, background: 'rgba(20,228,184,0.12)', color: '#14e4b8' }}>
                      Source: {m.source || 'AI Knowledge'}
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {m.route && (
                        <button type="button" onClick={() => navigate(m.route)} style={{ background: 'transparent', border: 'none', color: '#22c8ff', cursor: 'pointer', fontSize: 10, fontWeight: 700 }}>
                          {m.routeLabel || 'Open →'}
                        </button>
                      )}
                      <button type="button" onClick={() => handleCopy(m.content)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 10 }}>
                        Copy
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div style={{ alignSelf: 'flex-start', padding: '8px 12px', borderRadius: 10, background: 'rgba(15,23,42,0.85)', fontSize: 12, color: '#22c8ff' }}>
                Typing…
              </div>
            )}
            {errorMsg && (
              <div style={{ color: '#f87171', fontSize: 11 }}>⚠ {errorMsg}</div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Suggested Chips */}
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '6px 12px', borderTop: '1px solid rgba(148,163,184,0.1)' }}>
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => sendMessage(s)}
                style={{
                  whiteSpace: 'nowrap',
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: 'rgba(34,200,255,0.1)',
                  border: '1px solid rgba(34,200,255,0.25)',
                  color: '#22c8ff',
                  fontSize: 11,
                  cursor: 'pointer'
                }}
              >
                {s}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => { e.preventDefault(); sendMessage(); }}
            style={{ display: 'flex', gap: 8, padding: 10, background: 'rgba(15,23,42,0.95)', borderTop: '1px solid rgba(148,163,184,0.15)' }}
          >
            <button
              type="button"
              onClick={() => setVoiceLang((l) => (l === 'en-IN' ? 'hi-IN' : 'en-IN'))}
              title="Switch Voice Language (English / Hindi)"
              style={{
                padding: '0 8px',
                height: 36,
                borderRadius: 10,
                border: '1px solid rgba(148,163,184,0.25)',
                background: 'rgba(15,23,42,0.8)',
                color: '#22c8ff',
                fontSize: 10,
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              {voiceLang === 'en-IN' ? 'EN' : 'HI'}
            </button>
            <button
              type="button"
              onClick={toggleVoice}
              title={listening ? 'Stop Listening' : `Voice Input (${voiceLang === 'en-IN' ? 'English' : 'Hindi'})`}
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                border: listening ? '1px solid #ef4444' : '1px solid rgba(148,163,184,0.25)',
                background: listening ? 'rgba(239,68,68,0.25)' : 'transparent',
                color: '#fff',
                cursor: 'pointer'
              }}
            >
              {listening ? '⏹️' : '🎙️'}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask in English, Hindi or Hinglish..."
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: 10,
                border: '1px solid rgba(148,163,184,0.25)',
                background: '#0b1526',
                color: '#fff',
                fontSize: 12.5
              }}
            />
            <button
              type="submit"
              disabled={loading}
              style={{
                padding: '0 14px',
                borderRadius: 10,
                border: 'none',
                background: '#14e4b8',
                color: '#04121f',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              ➤
            </button>
          </form>
        </div>
      )}
    </>
  );
}
