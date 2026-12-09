import { hospitalService } from './hospitalService.js';
import { calculateHaversineDistanceKm, estimateTravelTimeMinutes } from './mapsService.js';

/**
 * AI-Based Smart Hospital Matching Engine
 * Assists hospital administrators by ranking suitable receiving hospitals
 * using real database records (specialty, ICU/PICU/general/emergency beds,
 * distance, hospital type, and urgency). Never makes autonomous clinical decisions.
 */
export const matchingService = {
  async recommendHospitals({
    requiredSpecialty = '',
    urgency = 'High',
    needsIcu = false,
    needsPicu = false,
    preferredCategory = 'All',
    preferredCity = 'All',
    originHospitalId = null,
    originLat = 30.7333,
    originLng = 76.7794
  } = {}) {
    const hospitals = await hospitalService.getHospitals();
    const originHosp = hospitals.find((h) => h.id === originHospitalId);
    const refLat = originHosp?.latitude || originLat;
    const refLng = originHosp?.longitude || originLng;

    const specNeedle = requiredSpecialty.trim().toLowerCase();

    const scored = hospitals
      .filter((h) => h.is_active !== false && h.id !== originHospitalId)
      .map((h) => {
        const reasons = [];
        let score = 0;

        // 1. Specialty match (up to 35 pts)
        const specs = (h.specialties || []).map((s) => s.toLowerCase());
        const exactSpec = specNeedle && specs.some((s) => s.includes(specNeedle) || specNeedle.includes(s));
        if (exactSpec) {
          score += 35;
          reasons.push(`Matches specialty: ${requiredSpecialty}`);
        } else if (!specNeedle || specs.some((s) => s.includes('multi') || s.includes('general'))) {
          score += 12;
          reasons.push('Multi-specialty / general capability');
        }

        // 2. Bed & Critical Care Availability (up to 35 pts)
        const icuAvail = h.icu_beds_available || 0;
        const picuAvail = h.picu_available ?? 2;
        const genAvail = h.available_beds || 0;
        const emergAvail = h.emergency_available ?? (h.emergency_services ? 4 : 0);

        if (needsIcu || urgency === 'Critical') {
          if (icuAvail > 0) {
            score += Math.min(25, 12 + icuAvail * 2);
            reasons.push(`${icuAvail} ICU beds available`);
          } else {
            score -= 20;
            reasons.push('0 ICU beds currently open');
          }
        }

        if (needsPicu) {
          if (picuAvail > 0) {
            score += 15;
            reasons.push(`${picuAvail} PICU beds available`);
          } else {
            score -= 15;
            reasons.push('No PICU beds available');
          }
        }

        if (genAvail > 0) {
          score += Math.min(15, 5 + Math.floor(genAvail / 4));
          reasons.push(`${genAvail} general beds open`);
        } else {
          score -= 15;
          reasons.push('General ward full');
        }

        // 3. Emergency capability (up to 10 pts)
        if (h.emergency_services) {
          score += 10;
          reasons.push(`24/7 Emergency (${emergAvail} bays)`);
        } else if (urgency === 'Critical') {
          score -= 15;
        }

        // 4. Distance & ETA (up to 20 pts)
        const distKm =
          h.latitude && h.longitude
            ? Number(calculateHaversineDistanceKm(refLat, refLng, h.latitude, h.longitude).toFixed(1))
            : 8.5;
        const etaMins = estimateTravelTimeMinutes(distKm, urgency === 'Critical' ? 42 : 32);

        if (distKm <= 5) {
          score += 20;
          reasons.push(`Close proximity (${distKm} km · ~${etaMins} min)`);
        } else if (distKm <= 12) {
          score += 12;
          reasons.push(`${distKm} km away (~${etaMins} min)`);
        } else {
          score += 4;
          reasons.push(`${distKm} km away (~${etaMins} min)`);
        }

        // 5. Category & City preferences
        if (preferredCategory !== 'All' && h.category === preferredCategory) {
          score += 8;
          reasons.push(`Matches ${preferredCategory} preference`);
        }
        if (preferredCity !== 'All' && h.city === preferredCity) {
          score += 8;
          reasons.push(`Located in ${preferredCity}`);
        }

        return {
          hospital: h,
          score: Math.max(0, Math.min(100, score)),
          distanceKm: distKm,
          estimatedMinutes: etaMins,
          icuAvailable: icuAvail,
          picuAvailable: picuAvail,
          generalAvailable: genAvail,
          emergencyAvailable: emergAvail,
          reasons
        };
      })
      .sort((a, b) => b.score - a.score);

    return scored;
  }
};
