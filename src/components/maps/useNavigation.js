import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getRoute, projectOnRoute, currentStepState, watchPosition, clearWatch, simulateAlongRoute,
  formatDistance, speak, stopSpeaking, AMBULANCE_SPEED_FACTOR
} from '../../services/geoService';

/**
 * Live turn-by-turn navigation engine (Google-Maps-like).
 *  - follows the real GPS (watchPosition) OR a simulated drive along the road route
 *  - snaps the position to the route, finds the next manoeuvre, remaining distance/time
 *  - speaks instructions at ~500 m, ~150 m and at the turn
 *  - re-routes automatically if the driver leaves the route
 */
export default function useNavigation({ onPosition } = {}) {
  const [route, setRoute] = useState(null);
  const [active, setActive] = useState(false);
  const [nav, setNav] = useState(null);
  const [position, setPosition] = useState(null);
  const [voiceOn, setVoiceOn] = useState(true);
  const [error, setError] = useState('');

  const routeRef = useRef(null);
  const destRef = useRef(null);
  const watchRef = useRef(null);
  const stopSimRef = useRef(null);
  const hintRef = useRef(0);
  const offCountRef = useRef(0);
  const spokenRef = useRef({});
  const voiceRef = useRef(true);
  const reroutingRef = useRef(false);
  const onPosRef = useRef(onPosition);
  onPosRef.current = onPosition;
  voiceRef.current = voiceOn;

  const halt = useCallback(() => {
    clearWatch(watchRef.current); watchRef.current = null;
    stopSimRef.current?.(); stopSimRef.current = null;
    stopSpeaking();
  }, []);

  useEffect(() => halt, [halt]);

  const say = (key, text) => {
    if (!voiceRef.current || spokenRef.current[key]) return;
    spokenRef.current[key] = true;
    speak(text);
  };

  const handlePosition = useCallback(async (pos) => {
    const r = routeRef.current;
    if (!r) return;
    setPosition(pos);
    onPosRef.current?.(pos);
    const proj = projectOnRoute(r, pos, hintRef.current);
    hintRef.current = proj.idx;
    const total = r.cum[r.cum.length - 1];
    const remainingM = Math.max(0, total - proj.alongM);
    const remainingMin = (remainingM / Math.max(total, 1)) * r.durationMin;
    const st = currentStepState(r, proj.alongM);
    const arrived = remainingM < 40;
    const offRoute = proj.offRouteM > 70 && !pos.simulated;

    // voice prompts
    const k = st.next === r.steps[r.steps.length - 1] ? 'arrive' : `s${r.steps.indexOf(st.next)}`;
    if (!arrived) {
      if (st.distToNextM < 600 && st.distToNextM > 250) say(`${k}-far`, `In ${formatDistance(st.distToNextM)}, ${st.next.instruction}`);
      if (st.distToNextM <= 250 && st.distToNextM > 60) say(`${k}-mid`, `In ${formatDistance(st.distToNextM)}, ${st.next.instruction}`);
      if (st.distToNextM <= 60) say(`${k}-now`, st.next.instruction);
    } else {
      say('arrived', 'You have arrived at the hospital.');
    }

    setNav({
      next: st.next,
      distToNextM: st.distToNextM,
      remainingM,
      remainingMin,
      alongM: proj.alongM,
      progressPct: (proj.alongM / Math.max(total, 1)) * 100,
      offRoute,
      arrived,
      simulated: !!pos.simulated,
      speedKmh: pos.speedKmh || 0
    });

    if (arrived) { halt(); setActive(false); return; }

    // automatic re-route
    if (offRoute) {
      offCountRef.current += 1;
      if (offCountRef.current >= 3 && !reroutingRef.current && destRef.current) {
        reroutingRef.current = true;
        const fresh = await getRoute({ lat: pos.lat, lng: pos.lng }, destRef.current);
        routeRef.current = fresh; hintRef.current = 0; offCountRef.current = 0; spokenRef.current = {};
        setRoute(fresh);
        reroutingRef.current = false;
      }
    } else {
      offCountRef.current = 0;
    }
  }, [halt]);

  const prepare = useCallback(async (from, to) => {
    setError('');
    destRef.current = to;
    const r = await getRoute(from, to);
    routeRef.current = r; hintRef.current = 0; spokenRef.current = {};
    setRoute(r);
    setNav(null);
    return r;
  }, []);

  const start = useCallback(async ({ simulate = false, multiplier = 1 } = {}) => {
    const r = routeRef.current;
    if (!r) return;
    halt();
    setActive(true);
    spokenRef.current = {};
    if (voiceRef.current) speak(`Starting navigation. ${r.steps[0]?.instruction || ''}`);
    if (simulate) {
      stopSimRef.current = simulateAlongRoute(r, {
        speedKmh: 55, multiplier, tickMs: 800,
        onPosition: handlePosition,
        onDone: () => setActive(false)
      });
    } else {
      watchRef.current = watchPosition(handlePosition, (e) => {
        setError(e?.message || 'GPS signal lost');
      });
      if (watchRef.current == null) setError('GPS is not available on this device.');
    }
  }, [halt, handlePosition]);

  const stop = useCallback(() => {
    halt();
    setActive(false);
    setNav(null);
  }, [halt]);

  const clear = useCallback(() => {
    halt(); setActive(false); setNav(null); setRoute(null); routeRef.current = null; destRef.current = null;
  }, [halt]);

  return { route, nav, active, position, voiceOn, setVoiceOn, error, prepare, start, stop, clear, AMBULANCE_SPEED_FACTOR };
}
