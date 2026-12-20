/* KP (Krishnamurti Paddhati) calculation engine.
 * Works in the browser (global `KP`) and in Node (module.exports).
 * Needs astronomy-engine (global `Astronomy` in the browser).
 *
 * All longitudes returned are SIDEREAL (KP ayanamsa by default; KP-New,
 * Lahiri or Raman on request), in degrees 0..360.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('astronomy-engine'));
  } else {
    root.KP = factory(root.Astronomy);
  }
})(typeof self !== 'undefined' ? self : this, function (A) {
  'use strict';

  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const norm = (x) => ((x % 360) + 360) % 360;
  const sind = (x) => Math.sin(x * D2R), cosd = (x) => Math.cos(x * D2R);
  const tand = (x) => Math.tan(x * D2R);
  const atan2d = (y, x) => Math.atan2(y, x) * R2D;

  // ---- Planets ---------------------------------------------------------
  // Index order used everywhere: Su Mo Ma Me Ju Ve Sa Ra Ke
  const PLANETS = ['Su', 'Mo', 'Ma', 'Me', 'Ju', 'Ve', 'Sa', 'Ra', 'Ke'];
  // Optional outer planets (Uranus = Harshal, Neptune, Pluto): shown and used
  // as occupants, but they own no signs and rule no stars.
  const OUTER = ['Ur', 'Ne', 'Pl'];

  // Vimshottari order and years
  const DASHA_ORDER = ['Ke', 'Ve', 'Su', 'Mo', 'Ma', 'Ra', 'Ju', 'Sa', 'Me'];
  const DASHA_YEARS = { Ke: 7, Ve: 20, Su: 6, Mo: 10, Ma: 7, Ra: 18, Ju: 16, Sa: 19, Me: 17 };

  // Sign lords: Ar Ta Ge Cn Le Vi Li Sc Sg Cp Aq Pi
  const SIGN_LORDS = ['Ma', 'Ve', 'Me', 'Mo', 'Su', 'Me', 'Ve', 'Ma', 'Ju', 'Sa', 'Sa', 'Ju'];

  const NAK_SPAN = 360 / 27; // 13°20'

  // ---- Ayanamsa (Krishnamurti, as in Swiss Ephemeris SE_SIDM_KRISHNAMURTI) ---
  // 22°21'50" (22.363889°) at JD 2415020.0 (1900 Jan 0.5), carried forward
  // with the IAU 2006 general precession in longitude.
  function precessionArcsec(jdTT) {
    const T = (jdTT - 2451545.0) / 36525;
    return ((((-0.0000000434 * T - 0.000000573) * T + 0.00020034) * T + 1.1054348) * T + 5028.796195) * T;
  }
  const KP_AYAN_T0 = 22.363889, KP_JD_T0 = 2415020.0;
  // Other ayanamsas as fixed offsets from KP (arcsec), taken from Swiss
  // Ephemeris; the offsets drift < 0.05" per century.
  const AYAN_OFFSET = { kp: 0, kpnew: 72.45, lahiri: 348.668, raman: -4858.016 };
  function ayanamsa(jdTT, mode) {
    const kp = KP_AYAN_T0 + (precessionArcsec(jdTT) - precessionArcsec(KP_JD_T0)) / 3600;
    return kp + (AYAN_OFFSET[mode] || 0) / 3600;
  }

  // ---- Time helpers ----------------------------------------------------
  // local civil date/time + tz offset (hours east of UTC) -> JS Date (UTC)
  function toUTCDate(y, m, d, hh, mm, ss, tzHours) {
    const ms = Date.UTC(y, m - 1, d, hh, mm, ss || 0) - tzHours * 3600 * 1000;
    return new Date(ms);
  }

  // ---- Tropical apparent longitudes (true equinox of date) --------------
  const BODY = { Su: 'Sun', Mo: 'Moon', Ma: 'Mars', Me: 'Mercury', Ju: 'Jupiter', Ve: 'Venus', Sa: 'Saturn',
    Ur: 'Uranus', Ne: 'Neptune', Pl: 'Pluto' };

  function tropicalLon(code, time) {
    if (code === 'Su') return A.SunPosition(time).elon;
    if (code === 'Mo') return A.EclipticGeoMoon(time).lon;
    const v = A.GeoVector(BODY[code], time, true);
    return A.Ecliptic(v).elon;
  }

  // Mean lunar node (Meeus 47.7), tropical, mean equinox of date
  function meanNode(time) {
    const T = time.tt / 36525;
    return norm(125.0445479 - 1934.1362891 * T + 0.0020754 * T * T + T * T * T / 467441 - T * T * T * T / 60616000);
  }

  // Nutation in longitude (deg) & true obliquity (deg) via astronomy-engine
  function nutationAndObliquity(time) {
    const e = A.e_tilt(time); // {dpsi (arcsec), deps, mobl, tobl ...}
    return { dpsi: e.dpsi / 3600, tobl: e.tobl };
  }

  // ---- Placidus house cusps (tropical) ------------------------------------
  function placidusCusps(time, latDeg, lonDeg) {
    const { tobl: eps } = nutationAndObliquity(time);
    const gast = A.SiderealTime(time); // hours, apparent
    const ramc = norm(gast * 15 + lonDeg);
    return placidusFromRamc(ramc, eps, latDeg);
  }

  const ascFromRamc = (ramc, eps, phi) =>
    norm(atan2d(cosd(ramc), -(sind(ramc) * cosd(eps) + tand(phi) * sind(eps))));

  // RAMC that puts the (tropical) Ascendant exactly at targetAsc
  function ramcForAsc(targetAsc, eps, phi) {
    const g = (r) => ((ascFromRamc(r, eps, phi) - targetAsc + 540) % 360) - 180;
    let prev = g(0);
    for (let r = 1; r <= 360; r++) {
      const cur = g(r);
      // a real root: sign change without the ±180 wrap jump
      if (prev < 0 && cur >= 0 && cur - prev < 90) {
        let lo = r - 1, hi = r;
        for (let i = 0; i < 60; i++) {
          const mid = (lo + hi) / 2;
          if (g(mid) < 0) lo = mid; else hi = mid;
        }
        return norm((lo + hi) / 2);
      }
      prev = cur;
    }
    throw new Error('Ascendant not reachable at this latitude');
  }

  function placidusFromRamc(ramc, eps, latDeg) {
    const phi = latDeg;
    const mc = norm(atan2d(sind(ramc), cosd(ramc) * cosd(eps)));
    const asc = ascFromRamc(ramc, eps, phi);

    // lon from right ascension along ecliptic
    const lonFromRA = (ra) => norm(atan2d(sind(ra), cosd(ra) * cosd(eps)));
    const decl = (lon) => Math.asin(sind(eps) * sind(lon)) * R2D;
    const dsa = (lon) => {
      const x = -tand(phi) * tand(decl(lon));
      return Math.acos(Math.max(-1, Math.min(1, x))) * R2D;
    };

    // above horizon (11, 12): RA = RAMC + f*DSA
    // below horizon (2, 3):   RA = RAMC + 180 - f*NSA, NSA = 180 - DSA
    function solve(f, below) {
      let lon = below ? norm(asc + 30) : norm(mc + 30);
      for (let i = 0; i < 100; i++) {
        const d = dsa(lon);
        const ra = below ? ramc + 180 - f * (180 - d) : ramc + f * d;
        const nl = lonFromRA(norm(ra));
        if (Math.abs(((nl - lon + 540) % 360) - 180) < 1e-9) { lon = nl; break; }
        lon = nl;
      }
      return lon;
    }

    const c = new Array(13);
    c[1] = asc; c[10] = mc;
    c[11] = solve(1 / 3, false);
    c[12] = solve(2 / 3, false);
    c[2] = solve(2 / 3, true);
    c[3] = solve(1 / 3, true);
    c[4] = norm(mc + 180); c[7] = norm(asc + 180);
    c[5] = norm(c[11] + 180); c[6] = norm(c[12] + 180);
    c[8] = norm(c[2] + 180); c[9] = norm(c[3] + 180);
    return { cusps: c, ramc, eps };
  }

  // ---- KP lords for a sidereal longitude ------------------------------
  function subDivision(startLord, spanDeg, offsetDeg) {
    // splits spanDeg into 9 parts by Vimshottari years starting from startLord
    let i = DASHA_ORDER.indexOf(startLord), acc = 0;
    for (let k = 0; k < 9; k++) {
      const lord = DASHA_ORDER[(i + k) % 9];
      const part = spanDeg * DASHA_YEARS[lord] / 120;
      if (offsetDeg < acc + part || k === 8) {
        return { lord, start: acc, span: part, offset: offsetDeg - acc };
      }
      acc += part;
    }
  }

  function lords(lon) {
    lon = norm(lon);
    const sign = Math.floor(lon / 30);
    const nak = Math.floor(lon / NAK_SPAN);
    const starLord = DASHA_ORDER[nak % 9];
    const inNak = lon - nak * NAK_SPAN;
    const sub = subDivision(starLord, NAK_SPAN, inNak);
    const ssub = subDivision(sub.lord, sub.span, sub.offset);
    return {
      lon, sign, signDeg: lon - sign * 30, nak, pada: Math.floor(inNak / (NAK_SPAN / 4)) + 1,
      signLord: SIGN_LORDS[sign], starLord, subLord: sub.lord, subSubLord: ssub.lord,
    };
  }

  // ---- KP horary numbers 1..249 -----------------------------------------
  // The 243 subs (27 stars x 9) cut at sign boundaries give 249 segments.
  let SEGMENTS = null;
  function horarySegments() {
    if (SEGMENTS) return SEGMENTS;
    const out = [];
    for (let n = 0; n < 27; n++) {
      const star = DASHA_ORDER[n % 9];
      let a = n * NAK_SPAN;
      const i0 = DASHA_ORDER.indexOf(star);
      for (let k = 0; k < 9; k++) {
        const sub = DASHA_ORDER[(i0 + k) % 9];
        const b = a + NAK_SPAN * DASHA_YEARS[sub] / 120;
        // sign boundary strictly inside this sub?
        const cut = Math.ceil(a / 30 - 1e-9) * 30;
        const pieces = cut > a + 1e-9 && cut < b - 1e-9 ? [[a, cut], [cut, b]] : [[a, b]];
        for (const [s, e] of pieces) {
          out.push({ no: out.length + 1, start: s, end: e, sign: Math.floor((s + 1e-9) / 30),
            signLord: SIGN_LORDS[Math.floor((s + 1e-9) / 30)], starLord: star, subLord: sub });
        }
        a = b;
      }
    }
    SEGMENTS = out;
    return out;
  }

  // ---- Main chart ----------------------------------------------------
  // Pass `horary: N` (1..249) for a KP prashna chart: the Ascendant is fixed
  // at the start of segment N; the other cusps are Placidus for that Ascendant
  // at the given place; planets are for the given (judgment) time.
  function chart({ year, month, day, hour, minute, second = 0, tz = 5.5, lat, lon, node = 'mean', horary = null,
    ayan: ayanMode = 'kp', outer = false, light = false, noVaar = false }) {
    const date = toUTCDate(year, month, day, hour, minute, second, tz);
    const time = A.MakeTime(date);
    const jdTT = time.tt + 2451545.0;
    const { dpsi } = nutationAndObliquity(time);
    const ayan = ayanamsa(jdTT, ayanMode); // mean ayanamsa
    const ayanTrue = ayan + dpsi;      // apparent positions include nutation

    const planets = {};
    const tp = (code, t) => {
      if (code === 'Ra') {
        if (node === 'true') return trueNode(t);
        return norm(meanNode(t) + nutationAndObliquity(t).dpsi);
      }
      if (code === 'Ke') return norm(tp('Ra', t) + 180);
      return tropicalLon(code, t);
    };
    const BODIES = outer ? PLANETS.concat(OUTER) : PLANETS;
    for (const p of BODIES) {
      const L = norm(tp(p, time) - ayanTrue);
      const t1 = time.AddDays(-0.5), t2 = time.AddDays(0.5);
      const speed = ((tp(p, t2) - tp(p, t1) + 540) % 360) - 180; // deg/day
      planets[p] = Object.assign(lords(L), { speed, retro: speed < 0 });
    }

    let tc, seg = null;
    if (horary) {
      seg = horarySegments()[horary - 1];
      if (!seg) throw new Error('Horary number must be 1..249');
      // a hair past the start so the cusp falls inside its own sub
      const targetTropical = norm(seg.start + 1e-6 + ayanTrue);
      const eps = nutationAndObliquity(time).tobl;
      tc = placidusFromRamc(ramcForAsc(targetTropical, eps, lat), eps, lat).cusps;
    } else {
      tc = placidusCusps(time, lat, lon).cusps;
    }
    const cusps = [null];
    for (let h = 1; h <= 12; h++) cusps.push(lords(norm(tc[h] - ayanTrue)));

    // house occupied by each planet (KP: between cusp h and cusp h+1)
    const houseOf = (L) => {
      for (let h = 1; h <= 12; h++) {
        const a = cusps[h].lon, b = cusps[h === 12 ? 1 : h + 1].lon;
        const span = norm(b - a), off = norm(L - a);
        if (off < span) return h;
      }
      return 1;
    };
    for (const p of BODIES) planets[p].house = houseOf(planets[p].lon);

    // houses owned by each planet (sign on cusp, plus intercepted signs)
    const owned = {};
    PLANETS.forEach((p) => (owned[p] = []));
    for (let h = 1; h <= 12; h++) {
      const a = cusps[h].lon, b = cusps[h === 12 ? 1 : h + 1].lon;
      const signs = new Set([cusps[h].sign]);
      const span = norm(b - a);
      for (let s = 0; s < 12; s++) {
        const off = norm(s * 30 - a);
        if (off > 0 && off + 30 <= span) signs.add(s); // whole sign inside the house
      }
      for (const s of signs) {
        const lord = SIGN_LORDS[s];
        if (!owned[lord].includes(h)) owned[lord].push(h);
      }
    }
    PLANETS.forEach((p) => owned[p].sort((x, y) => x - y));

    // Planet significations (levels A..D, KSK):
    //  A: houses occupied by its star lord  B: house it occupies
    //  C: houses owned by its star lord      D: houses it owns
    const sig = {};
    for (const p of PLANETS) {
      const s = planets[p].starLord;
      sig[p] = { A: [planets[s].house], B: [planets[p].house], C: owned[s].slice(), D: owned[p].slice() };
    }
    for (const p of OUTER) if (planets[p]) {
      const s = planets[p].starLord;
      sig[p] = { A: [planets[s].house], B: [planets[p].house], C: owned[s].slice(), D: [] };
    }

    // Aspects (degree based, as KP uses): conj 0, sextile 60, square 90,
    // trine 120, opposition 180.
    const aspects = findAspects(planets, BODIES);

    // Rahu / Ketu act as agents of: their sign lord, planets conjoined with
    // them, and planets aspecting them (their star lord is already in A/C).
    const housesOfPlanet = (q) => Array.from(new Set([planets[q].house].concat(owned[q] || [])));
    for (const n of ['Ra', 'Ke']) {
      const sl = planets[n].signLord;
      const conj = aspects.filter((a) => a.type === 0 && (a.a === n || a.b === n))
        .map((a) => (a.a === n ? a.b : a.a)).filter((q) => q !== 'Ra' && q !== 'Ke' && PLANETS.includes(q));
      const asp = aspects.filter((a) => a.type !== 0 && (a.a === n || a.b === n))
        .map((a) => (a.a === n ? a.b : a.a)).filter((q) => q !== 'Ra' && q !== 'Ke' && PLANETS.includes(q));
      const all = new Set(housesOfPlanet(sl));
      conj.concat(asp).forEach((q) => housesOfPlanet(q).forEach((h) => all.add(h)));
      sig[n].agentOf = sl;
      sig[n].conj = Array.from(new Set(conj));
      sig[n].aspectedBy = Array.from(new Set(asp));
      sig[n].E = Array.from(all).sort((x, y) => x - y);
    }

    // House significators (4 levels)
    const houses = [null];
    for (let h = 1; h <= 12; h++) {
      const occupants = BODIES.filter((p) => planets[p].house === h);
      const owners = PLANETS.filter((p) => owned[p].includes(h));
      const inStarOf = (list) => PLANETS.filter((p) => list.includes(planets[p].starLord));
      houses.push({ L1: inStarOf(occupants), L2: occupants, L3: inStarOf(owners), L4: owners });
    }

    // Strength notes (KSK): a planet in its own star gives its own results
    // fully; a planet with no planet in its stars gives the results of the
    // houses it occupies and owns strongly.
    const strength = {};
    for (const p of PLANETS) {
      const tenants = PLANETS.filter((q) => q !== p && planets[q].starLord === p);
      strength[p] = { selfStar: planets[p].starLord === p, emptyStar: tenants.length === 0, tenants };
    }

    // Part of Fortune (KP: Asc + Moon - Sun, day or night)
    const fortuna = lords(norm(cusps[1].lon + planets.Mo.lon - planets.Su.lon));
    fortuna.house = houseOf(fortuna.lon);

    return {
      date, jdTT, ayanamsa: ayanTrue, ayanMode, bodies: BODIES, planets, cusps, owned, sig, houses, horary: seg,
      aspects, strength, fortuna, houseOf, panchang: panchang(planets.Su.lon, planets.Mo.lon),
      weekday: weekdayLocal(date, tz),
      vaar: light || noVaar ? null : vaar(time, lat, lon, tz),
      dasha: light ? null : vimshottari(planets.Mo.lon, date),
      opts: { lat, lon, tz, node, ayan: ayanMode, outer },
    };
  }

  // ---- Aspects ----------------------------------------------------------
  const ASPECTS = [{ type: 0, orb: 8 }, { type: 60, orb: 6 }, { type: 90, orb: 8 }, { type: 120, orb: 8 }, { type: 180, orb: 8 }];
  function findAspects(planets, bodies) {
    const out = [];
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i], b = bodies[j];
        if ((a === 'Ra' && b === 'Ke') || (a === 'Ke' && b === 'Ra')) continue;
        const d = Math.abs(((planets[a].lon - planets[b].lon + 540) % 360) - 180);
        for (const asp of ASPECTS) {
          const orb = Math.abs(d - asp.type);
          if (orb <= asp.orb) { out.push({ a, b, type: asp.type, orb }); break; }
        }
      }
    }
    return out;
  }

  // ---- Panchang -----------------------------------------------------------
  function panchang(sun, moon) {
    const diff = norm(moon - sun);
    const tithi = Math.floor(diff / 12) + 1;            // 1..30
    const yoga = Math.floor(norm(sun + moon) / NAK_SPAN); // 0..26
    const k = Math.floor(diff / 6);                      // 0..59
    // karana index into the 11 names: 0 Kimstughna, 1..7 movable, 8 Shakuni, 9 Chatushpada, 10 Naga
    const karana = k === 0 ? 0 : k >= 57 ? k - 49 : ((k - 1) % 7) + 1;
    return { tithi, paksha: tithi <= 15 ? 'shukla' : 'krishna', yoga, karana, tithiLeft: 1 - (diff % 12) / 12 };
  }

  function trueNode(time) {
    // Osculating (true) node, as in Swiss Ephemeris: the line where the Moon's
    // instantaneous orbit plane (r x v) cuts the true ecliptic of date.
    // Already apparent (true equinox of date), so no nutation is added.
    const dt = 1 / 1440; // one minute, in days
    const ecl = (t) => A.Ecliptic(A.GeoMoon(t)).vec;
    const r = ecl(time), r1 = ecl(time.AddDays(dt)), r0 = ecl(time.AddDays(-dt));
    const v = { x: r1.x - r0.x, y: r1.y - r0.y, z: r1.z - r0.z };
    const hx = r.y * v.z - r.z * v.y, hy = r.z * v.x - r.x * v.z;
    return norm(atan2d(hx, -hy));
  }

  function weekdayLocal(date, tz) {
    // civil (midnight-to-midnight) weekday at the given time zone
    const local = new Date(date.getTime() + tz * 3600 * 1000);
    return local.getUTCDay(); // 0 = Sunday
  }

  // Vedic day (vaar) runs sunrise to sunrise: it is the civil weekday of the
  // most recent sunrise at the place. Sunrise = upper limb on the horizon,
  // with standard refraction (astronomy-engine's rise/set convention).
  function vaar(time, lat, lon, tz) {
    try {
      const obs = new A.Observer(lat, lon, 0);
      const rise = A.SearchRiseSet(A.Body.Sun, obs, +1, time, -2);
      if (rise) return { weekday: weekdayLocal(rise.date, tz), sunrise: rise.date };
    } catch (e) { /* polar day/night: fall back below */ }
    return { weekday: weekdayLocal(time.date, tz), sunrise: null };
  }
  const WEEKDAY_LORDS = ['Su', 'Mo', 'Ma', 'Me', 'Ju', 'Ve', 'Sa'];

  // ---- Vimshottari dasha ---------------------------------------------
  const YEAR_DAYS = 365.25;
  function vimshottari(moonLon, birthDate) {
    const nak = Math.floor(moonLon / NAK_SPAN);
    const lord = DASHA_ORDER[nak % 9];
    const frac = (moonLon - nak * NAK_SPAN) / NAK_SPAN; // elapsed part
    const startIdx = DASHA_ORDER.indexOf(lord);
    // the first maha dasha started before birth
    let start = new Date(birthDate.getTime() - frac * DASHA_YEARS[lord] * YEAR_DAYS * 86400000);
    const out = [];
    for (let k = 0; k < 9; k++) {
      const md = DASHA_ORDER[(startIdx + k) % 9];
      const mdYears = DASHA_YEARS[md];
      const mdEnd = addYears(start, mdYears);
      const antar = [];
      let as = start;
      for (let j = 0; j < 9; j++) {
        const ad = DASHA_ORDER[(DASHA_ORDER.indexOf(md) + j) % 9];
        const adYears = mdYears * DASHA_YEARS[ad] / 120;
        const ae = addYears(as, adYears);
        const praty = [];
        let ps = as;
        for (let i = 0; i < 9; i++) {
          const pd = DASHA_ORDER[(DASHA_ORDER.indexOf(ad) + i) % 9];
          const pe = addYears(ps, adYears * DASHA_YEARS[pd] / 120);
          praty.push({ lord: pd, start: ps, end: pe });
          ps = pe;
        }
        antar.push({ lord: ad, start: as, end: ae, praty });
        as = ae;
      }
      out.push({ lord: md, start, end: mdEnd, antar });
      start = mdEnd;
    }
    return { balanceLord: lord, balanceYears: (1 - frac) * DASHA_YEARS[lord], periods: out };
  }
  function addYears(d, y) { return new Date(d.getTime() + y * YEAR_DAYS * 86400000); }

  // nine sub-periods of a period (used for sookshma and prana dasha)
  function subPeriods(period) {
    const years = (period.end - period.start) / (YEAR_DAYS * 86400000);
    const out = [];
    let s = period.start;
    const i0 = DASHA_ORDER.indexOf(period.lord);
    for (let i = 0; i < 9; i++) {
      const lord = DASHA_ORDER[(i0 + i) % 9];
      const e = addYears(s, years * DASHA_YEARS[lord] / 120);
      out.push({ lord, start: s, end: e });
      s = e;
    }
    return out;
  }

  // ---- Events: promise (cuspal sub-lord) and timing ------------------------
  // Matters with the cusp to judge, favourable houses and negating houses
  // (standard KP house groups).
  const MATTERS = {
    marriage: { cusp: 7, fav: [2, 7, 11], neg: [1, 6, 10] },
    job: { cusp: 10, fav: [2, 6, 10, 11], neg: [1, 5, 9] },
    business: { cusp: 7, fav: [2, 7, 10, 11], neg: [5, 8, 12] },
    children: { cusp: 5, fav: [2, 5, 11], neg: [1, 4, 10] },
    education: { cusp: 4, fav: [4, 9, 11], neg: [3, 8, 12] },
    property: { cusp: 4, fav: [4, 11, 12], neg: [3, 5, 10] },
    vehicle: { cusp: 4, fav: [4, 11], neg: [3, 8, 12] },
    foreign: { cusp: 12, fav: [3, 9, 12], neg: [2, 4, 11] },
    wealth: { cusp: 11, fav: [2, 6, 11], neg: [5, 8, 12] },
    disease: { cusp: 6, fav: [6, 8, 12], neg: [1, 5, 11] },
    recovery: { cusp: 1, fav: [1, 5, 11], neg: [6, 8, 12] },
    wish: { cusp: 11, fav: [1, 6, 11], neg: [5, 8, 12] },
    litigation: { cusp: 6, fav: [1, 6, 11], neg: [5, 7, 12] },
    divorce: { cusp: 7, fav: [1, 6, 10, 12], neg: [2, 7, 11] },
  };

  // all houses a planet signifies (A..D, plus agent houses for nodes)
  function housesSignified(c, p) {
    const s = c.sig[p];
    if (!s) return [];
    return Array.from(new Set([].concat(s.A, s.B, s.C, s.D, s.E || []))).sort((x, y) => x - y);
  }

  // KP: the sub-lord of the matter's cusp promises the event if its STAR
  // LORD signifies the favourable houses; negating houses mean obstacles.
  function promise(c, m) {
    const csl = c.cusps[m.cusp].subLord;
    const star = c.planets[csl].starLord;
    const viaStar = housesSignified(c, star);
    const own = housesSignified(c, csl);
    const fav = m.fav.filter((h) => viaStar.includes(h));
    const neg = m.neg.filter((h) => viaStar.includes(h));
    let verdict;
    if (!fav.length) verdict = 'no';
    else if (neg.length >= fav.length) verdict = 'weak';
    else if (neg.length) verdict = 'obstacles';
    else verdict = 'yes';
    return { csl, star, viaStar, own, fav, neg, verdict };
  }

  // KP: a planet gives the results of the houses signified by its STAR
  // LORD. A planet is an event significator when its star lord signifies more
  // favourable than negating houses (nodes also through their agent houses).
  // KP: the STAR LORD of a planet shows which houses' results it gives; its
  // SUB LORD decides whether it actually gives them (good) or spoils them.
  function planetForMatter(c, p, m) {
    const star = new Set(housesSignified(c, c.planets[p].starLord));
    if (p === 'Ra' || p === 'Ke') (c.sig[p].E || []).forEach((h) => star.add(h));
    const sub = new Set(housesSignified(c, c.planets[p].subLord));
    const fStar = m.fav.filter((h) => star.has(h)), nStar = m.neg.filter((h) => star.has(h));
    const fSub = m.fav.filter((h) => sub.has(h)), nSub = m.neg.filter((h) => sub.has(h));
    let result;
    if (!fStar.length || nStar.length >= fStar.length) result = 'none';
    else if (nSub.length > fSub.length) result = 'spoils';
    else if (!fSub.length) result = 'weak';
    else result = 'gives';
    return { p, starLord: c.planets[p].starLord, subLord: c.planets[p].subLord,
      star: Array.from(star).sort((x, y) => x - y), sub: Array.from(sub).sort((x, y) => x - y),
      fStar, nStar, fSub, nSub, result };
  }

  // planets that signify the matter through their star lord and are not
  // spoiled by their sub lord, strongest first
  function eventSignificators(c, m) {
    const out = [];
    for (const p of PLANETS) {
      const a = planetForMatter(c, p, m);
      if (a.result === 'gives' || a.result === 'weak') {
        a.score = (a.fStar.length - a.nStar.length) + (a.fSub.length - a.nSub.length);
        out.push(a);
      }
    }
    return out.sort((x, y) => y.score - x.score);
  }

  // dasha periods (MD-AD-PD) from `from` for `years` whose three lords all
  // signify the matter; the strongest `limit` periods, in date order
  function timing(c, m, from, years, limit) {
    const ranked = eventSignificators(c, m);
    const score = {};
    ranked.forEach((x) => { score[x.p] = Math.max(1, x.score); });
    const sigs = ranked.map((x) => x.p);
    const until = addYears(from, years);
    let out = [];
    for (const md of c.dasha.periods) {
      if (md.end < from || md.start > until || !sigs.includes(md.lord)) continue;
      for (const ad of md.antar) {
        if (ad.end < from || ad.start > until || !sigs.includes(ad.lord)) continue;
        for (const pd of ad.praty) {
          if (pd.end < from || pd.start > until || !sigs.includes(pd.lord)) continue;
          out.push({ md: md.lord, ad: ad.lord, pd: pd.lord, start: pd.start, end: pd.end,
            score: score[md.lord] + score[ad.lord] + score[pd.lord] });
        }
      }
    }
    const total = out.length;
    out = out.sort((x, y) => y.score - x.score || x.start - y.start).slice(0, limit || 10)
      .sort((x, y) => x.start - y.start);
    return { sigs, ranked, periods: out, total };
  }

  // ---- Event day: Sun and Moon transits over the dasha lords -----------------
  function sunMoonSidereal(date, ayanMode) {
    const time = A.MakeTime(date);
    const ay = ayanamsa(time.tt + 2451545.0, ayanMode) + nutationAndObliquity(time).dpsi;
    return { sun: lords(norm(A.SunPosition(time).elon - ay)), moon: lords(norm(A.EclipticGeoMoon(time).lon - ay)) };
  }
  // Scores each day (local noon) of a period: the transiting Sun's sign/star
  // lord and the Moon's sign/star/sub lord should be among the period's lords.
  function eventDays(c, period, maxDays, limit) {
    const D = new Set([period.md, period.ad, period.pd]);
    const tz = c.opts.tz;
    const start = new Date(Math.max(period.start.getTime(), Date.now() - 86400000));
    const out = [];
    for (let i = 0; i < (maxDays || 400); i++) {
      const day = new Date(start.getTime() + i * 86400000);
      if (day > period.end) break;
      const loc = new Date(day.getTime() + tz * 3600000);
      const noon = new Date(Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate(), 12) - tz * 3600000);
      const { sun, moon } = sunMoonSidereal(noon, c.opts.ayan);
      const hits = [D.has(sun.signLord), D.has(sun.starLord), D.has(moon.signLord), D.has(moon.starLord), D.has(moon.subLord)];
      const score = hits.filter(Boolean).length;
      out.push({ date: noon, score, sun, moon });
    }
    return out.filter((d) => d.score >= 3).sort((x, y) => y.score - x.score || x.date - y.date)
      .slice(0, limit || 8).sort((x, y) => x.date - y.date);
  }

  // ---- Event hour: the Ascendant (lagna) transiting the fruitful planets ------
  // Sidereal Ascendant at a place and moment.
  function ascAt(date, lat, lon, ayanMode) {
    const time = A.MakeTime(date);
    const { dpsi, tobl } = nutationAndObliquity(time);
    const ramc = norm(A.SiderealTime(time) * 15 + lon);
    return norm(ascFromRamc(ramc, tobl, lat) - ayanamsa(time.tt + 2451545.0, ayanMode) - dpsi);
  }
  // KP timing of the hour: the event happens while the rising sign/star/sub
  // belong to the fruitful planets. Scans minute by minute from `from` for
  // `hours` (a window already running at `from` is skipped: the event comes
  // with the NEXT entry), and returns windows where the lagna's star lord AND sub lord are
  // in the set (score 3 = sign lord too). Nodes count through their sign lord.
  function lagnaTimes(c, planets, from, hours, limit, keepRunning) {
    const set = new Set(planets);
    for (const n of ['Ra', 'Ke']) if (c.planets[n] && set.has(c.planets[n].signLord)) set.add(n);
    const { lat, lon, ayan } = c.opts;
    const out = [];
    let cur = null, skip = undefined;
    const steps = Math.round(hours * 60);
    for (let i = 0; i <= steps; i++) {
      const d = new Date(from.getTime() + i * 60000);
      const l = lords(ascAt(d, lat, lon, ayan));
      const ok = set.has(l.starLord) && set.has(l.subLord);
      const key = ok ? l.signLord + l.starLord + l.subLord : null;
      if (i === 0 && !keepRunning) skip = key;
      if (skip !== undefined) { if (key === skip) continue; skip = undefined; }
      if (cur && key !== cur.key) { cur.end = d; out.push(cur); cur = null; }
      if (ok && !cur) cur = { key, start: d, end: d, sign: l.signLord, star: l.starLord, sub: l.subLord,
        score: 2 + (set.has(l.signLord) ? 1 : 0) };
    }
    if (cur) { cur.end = new Date(from.getTime() + steps * 60000); out.push(cur); }
    out.forEach((w) => { delete w.key; });
    const best = out.find((w) => w.score === 3) || out[0] || null;
    return { set: Array.from(set), windows: out.slice(0, limit || 8), best };
  }

  // ---- Horary: ruling planets that are also significators of the matter -----
  function horaryCheck(c, m, rp) {
    const rpSet = new Set([rp.lagna.sign, rp.lagna.star, rp.lagna.sub, rp.moon.sign, rp.moon.star, rp.moon.sub, rp.dayLord]);
    for (const n of ['Ra', 'Ke']) if (rpSet.has(rp.chart.planets[n].signLord)) rpSet.add(n);
    const sigs = eventSignificators(c, m).map((x) => x.p);
    const common = sigs.filter((p) => rpSet.has(p));
    return { rp: Array.from(rpSet), sigs, common };
  }

  // chart for an exact Date with the same place/options as `base`
  function chartAtDate(base, date, extra) {
    const loc = new Date(date.getTime() + base.tz * 3600000);
    return chart(Object.assign({}, base, {
      year: loc.getUTCFullYear(), month: loc.getUTCMonth() + 1, day: loc.getUTCDate(),
      hour: loc.getUTCHours(), minute: loc.getUTCMinutes(), second: loc.getUTCSeconds(), horary: null,
    }, extra || {}));
  }

  // ---- Birth-time rectification from a known past event ---------------------
  // For each candidate birth time: is the matter promised, and do the dasha
  // lords running on the event date signify it?
  function rectifyByEvent(birth, matterKey, eventDate, windowMin, stepMin) {
    const m = MATTERS[matterKey];
    const base = toUTCDate(birth.year, birth.month, birth.day, birth.hour, birth.minute, birth.second || 0, birth.tz);
    const vs = { yes: 2, obstacles: 1, weak: 0, no: -2 };
    const rows = [];
    for (let k = -windowMin; k <= windowMin; k += (stepMin || 1)) {
      const d = new Date(base.getTime() + k * 60000);
      const c = chartAtDate(birth, d, { noVaar: true });
      const pr = promise(c, m);
      const md = c.dasha.periods.find((x) => x.start <= eventDate && eventDate < x.end);
      const ad = md && md.antar.find((x) => x.start <= eventDate && eventDate < x.end);
      const pd = ad && ad.praty.find((x) => x.start <= eventDate && eventDate < x.end);
      const sigs = eventSignificators(c, m).map((x) => x.p);
      const lordsRun = [md, ad, pd].map((x) => x && x.lord);
      const match = lordsRun.filter((l) => l && sigs.includes(l)).length;
      rows.push({ d, offsetMin: k, verdict: pr.verdict, csl: pr.csl, lordsRun, match, score: vs[pr.verdict] + match * 2,
        asc: c.cusps[1] });
    }
    // group neighbouring minutes with the same result
    const ranges = [];
    for (const r of rows) {
      const last = ranges[ranges.length - 1];
      if (last && last.score === r.score && last.csl === r.csl && last.lordsRun.join() === r.lordsRun.join()) {
        last.end = r.d; last.offsets.push(r.offsetMin);
      } else ranges.push(Object.assign({}, r, { start: r.d, end: r.d, offsets: [r.offsetMin] }));
    }
    ranges.forEach((x) => { x.offsetMin = (x.offsets[0] + x.offsets[x.offsets.length - 1]) / 2; });
    const best = Math.max(...ranges.map((x) => x.score));
    return { best, ranges: ranges.filter((x) => x.score >= best - 1)
      .sort((x, y) => y.score - x.score || Math.abs(x.offsetMin) - Math.abs(y.offsetMin)).slice(0, 8) };
  }

  // ---- Birth-time rectification with ruling planets ------------------------
  // Scans birth times around the given one; keeps times whose Ascendant sign
  // lord, star lord and sub lord are all among the ruling planets.
  function rectify(birth, rp, windowMin, stepSec) {
    const rpSet = new Set([rp.lagna.sign, rp.lagna.star, rp.lagna.sub, rp.moon.sign, rp.moon.star, rp.moon.sub, rp.dayLord]);
    // Rahu/Ketu stand for the lord of the sign they occupy
    for (const n of ['Ra', 'Ke']) if (rpSet.has(rp.chart.planets[n].signLord)) rpSet.add(n);
    const base = toUTCDate(birth.year, birth.month, birth.day, birth.hour, birth.minute, birth.second || 0, birth.tz);
    const step = (stepSec || 10) * 1000;
    const hits = [];
    for (let ms = -windowMin * 60000; ms <= windowMin * 60000; ms += step) {
      const d = new Date(base.getTime() + ms);
      const time = A.MakeTime(d);
      const ay = ayanamsa(time.tt + 2451545.0, birth.ayan) + nutationAndObliquity(time).dpsi;
      const asc = lords(norm(placidusCusps(time, birth.lat, birth.lon).cusps[1] - ay));
      // KP: the Ascendant's star lord and sub lord must be ruling planets;
      // a ruling sign lord as well makes the match stronger
      const ok = rpSet.has(asc.starLord) && rpSet.has(asc.subLord);
      hits.push({ d, ok, asc, full: ok && rpSet.has(asc.signLord) });
    }
    // group consecutive matches into ranges
    const ranges = [];
    let cur = null;
    for (const h of hits) {
      if (h.ok && cur && cur.asc.subLord === h.asc.subLord && cur.asc.starLord === h.asc.starLord) cur.end = h.d;
      else if (h.ok) { cur = { start: h.d, end: h.d, asc: h.asc, full: h.full }; ranges.push(cur); }
      else cur = null;
    }
    ranges.forEach((r) => {
      const mid = (r.start.getTime() + r.end.getTime()) / 2;
      r.offsetMin = (mid - base.getTime()) / 60000;
    });
    ranges.sort((x, y) => (y.full - x.full) || Math.abs(x.offsetMin) - Math.abs(y.offsetMin));
    return { rp: Array.from(rpSet), ranges };
  }

  // ---- Ruling planets (for "now" at a place) ---------------------------
  function rulingPlanets(opts) {
    const c = chart(opts);
    return {
      chart: c,
      dayLord: WEEKDAY_LORDS[c.vaar.weekday],
      sunrise: c.vaar.sunrise,
      lagna: { sign: c.cusps[1].signLord, star: c.cusps[1].starLord, sub: c.cusps[1].subLord },
      moon: { sign: c.planets.Mo.signLord, star: c.planets.Mo.starLord, sub: c.planets.Mo.subLord },
    };
  }

  return {
    PLANETS, OUTER, DASHA_ORDER, DASHA_YEARS, SIGN_LORDS, NAK_SPAN, MATTERS,
    ayanamsa, lords, chart, rulingPlanets, placidusCusps, placidusFromRamc, ramcForAsc,
    horarySegments, nutationAndObliquity, norm, subPeriods, housesSignified, promise,
    eventSignificators, planetForMatter, timing, rectify, eventDays, lagnaTimes, ascAt, horaryCheck, chartAtDate,
    rectifyByEvent, sunMoonSidereal,
  };
});
