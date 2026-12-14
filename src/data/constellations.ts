import {
  ConstellationData,
  ConstellationId,
  ConstellationStar,
  SpectralClass,
  StarExperienceConfig,
} from '../types/stars';

export const CONSTELLATION_ORDER: ConstellationId[] = [
  'orion',
  'leo',
  'cygnus',
  'scorpius',
  'cassiopeia',
  'lyra',
];

/**
 * Representative Planckian colors by stellar spectral class (O-M).
 */
export const SPECTRAL_CLASS_COLORS: Record<SpectralClass, string> = {
  O: '#8DB2FF', // Blue (> 30,000 K)
  B: '#A6C4FF', // Blue-White (10,000 - 30,000 K)
  A: '#F4F7FF', // White (7,500 - 10,000 K)
  F: '#FFF3D4', // Yellow-White (6,000 - 7,500 K)
  G: '#FFE08E', // Yellow (5,200 - 6,000 K)
  K: '#FFB062', // Orange (3,700 - 5,200 K)
  M: '#FF7547', // Red-Orange (< 3,700 K)
};

export const SPECTRAL_LEGEND_ITEMS: Array<{
  label: string;
  color: string;
  temp: string;
}> = [
  { label: 'O / B', color: SPECTRAL_CLASS_COLORS.B, temp: 'Blue-White' },
  { label: 'A', color: SPECTRAL_CLASS_COLORS.A, temp: 'White' },
  { label: 'F / G', color: SPECTRAL_CLASS_COLORS.G, temp: 'Yellow' },
  { label: 'K', color: SPECTRAL_CLASS_COLORS.K, temp: 'Orange' },
  { label: 'M', color: SPECTRAL_CLASS_COLORS.M, temp: 'Red-Orange' },
];

export function hmsToHours(h: number, m: number, s: number): number {
  return h + m / 60 + s / 3600;
}

export function dmsToDeg(sign: 1 | -1, d: number, m: number, s: number): number {
  return sign * (d + m / 60 + s / 3600);
}

/**
 * Maps visual apparent magnitude (V) to relative star size factor.
 * Brighter stars (lower magnitude) render noticeably larger.
 */
export function magnitudeToSize(apparentMagnitude: number): number {
  const clamped = Math.max(-0.2, Math.min(5.0, apparentMagnitude));
  return Number((2.55 - clamped * 0.36).toFixed(3));
}

function spectralToWarmth(spectralClass: SpectralClass): number {
  switch (spectralClass) {
    case 'M':
      return 0.96;
    case 'K':
      return 0.82;
    case 'G':
      return 0.62;
    case 'F':
      return 0.42;
    case 'A':
      return 0.16;
    case 'B':
    case 'O':
    default:
      return 0.08;
  }
}

interface RawStarInput {
  id: string;
  name: string;
  designation: string;
  raHours: number;
  decDeg: number;
  apparentMagnitude: number;
  spectralType: string;
  spectralClass: SpectralClass;
}

/**
 * Projects verified J2000 RA/Dec coordinates onto an isotropic 3D sky tangent plane
 * centered at the constellation's angular midpoint (East/increasing RA -> -X, North -> +Y).
 */
function buildProjectedStars(rawStars: RawStarInput[], targetSpan = 7.0): ConstellationStar[] {
  const radPerHour = Math.PI / 12;
  const radPerDeg = Math.PI / 180;

  let minRa = Infinity;
  let maxRa = -Infinity;
  let minDec = Infinity;
  let maxDec = -Infinity;

  for (const s of rawStars) {
    if (s.raHours < minRa) minRa = s.raHours;
    if (s.raHours > maxRa) maxRa = s.raHours;
    if (s.decDeg < minDec) minDec = s.decDeg;
    if (s.decDeg > maxDec) maxDec = s.decDeg;
  }

  const ra0 = ((minRa + maxRa) * 0.5) * radPerHour;
  const dec0 = ((minDec + maxDec) * 0.5) * radPerDeg;
  const sinDec0 = Math.sin(dec0);
  const cosDec0 = Math.cos(dec0);

  const rawXY = rawStars.map((s) => {
    const ra = s.raHours * radPerHour;
    const dec = s.decDeg * radPerDeg;
    const dRa = ra - ra0;
    const sinDec = Math.sin(dec);
    const cosDec = Math.cos(dec);
    // Tangent projection facing celestial sphere from Earth
    const x = -cosDec * Math.sin(dRa);
    const y = sinDec * cosDec0 - cosDec * sinDec0 * Math.cos(dRa);
    const zCurve = (sinDec * sinDec0 + cosDec * cosDec0 * Math.cos(dRa) - 1.0) * 6.0;
    return { x, y, zCurve };
  });

  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;

  for (const pt of rawXY) {
    if (pt.x < xMin) xMin = pt.x;
    if (pt.x > xMax) xMax = pt.x;
    if (pt.y < yMin) yMin = pt.y;
    if (pt.y > yMax) yMax = pt.y;
  }

  const cx = (xMin + xMax) * 0.5;
  const cy = (yMin + yMax) * 0.5;
  const span = Math.max(xMax - xMin, yMax - yMin, 0.01);
  const scale = targetSpan / span;

  return rawStars.map((s, idx) => {
    const pt = rawXY[idx];
    const px = Number(((pt.x - cx) * scale).toFixed(3));
    const py = Number(((pt.y - cy) * scale).toFixed(3));
    const pz = Number((pt.zCurve * scale * 0.25).toFixed(3));

    return {
      ...s,
      position: [px, py, pz],
      magnitude: magnitudeToSize(s.apparentMagnitude),
      warmth: spectralToWarmth(s.spectralClass),
    };
  });
}

/**
 * Verified astronomical data (IAU boundaries, J2000 RA/Dec, V magnitude, spectral class)
 * for all six selectable constellations.
 */
export const DEFAULT_CONSTELLATIONS: Record<ConstellationId, ConstellationData> = {
  orion: {
    id: 'orion',
    name: 'Orion',
    displayName: 'ORION',
    astronomicalInfo: {
      areaSqDeg: 594.12,
      brightestStarName: 'Rigel',
      brightestStarMagnitude: 0.12,
    },
    stars: buildProjectedStars(
      [
        {
          id: 'betelgeuse',
          name: 'Betelgeuse',
          designation: 'Alpha Orionis',
          raHours: hmsToHours(5, 55, 10),
          decDeg: dmsToDeg(1, 7, 24, 25),
          apparentMagnitude: 0.5,
          spectralType: 'M1-M2 Ia',
          spectralClass: 'M',
        },
        {
          id: 'bellatrix',
          name: 'Bellatrix',
          designation: 'Gamma Orionis',
          raHours: hmsToHours(5, 25, 8),
          decDeg: dmsToDeg(1, 6, 20, 59),
          apparentMagnitude: 1.64,
          spectralType: 'B2 III',
          spectralClass: 'B',
        },
        {
          id: 'mintaka',
          name: 'Mintaka',
          designation: 'Delta Orionis',
          raHours: hmsToHours(5, 32, 0),
          decDeg: dmsToDeg(-1, 0, 17, 57),
          apparentMagnitude: 2.23,
          spectralType: 'O9.5 II',
          spectralClass: 'O',
        },
        {
          id: 'alnilam',
          name: 'Alnilam',
          designation: 'Epsilon Orionis',
          raHours: hmsToHours(5, 36, 13),
          decDeg: dmsToDeg(-1, 1, 12, 7),
          apparentMagnitude: 1.69,
          spectralType: 'B0 Ia',
          spectralClass: 'B',
        },
        {
          id: 'alnitak',
          name: 'Alnitak',
          designation: 'Zeta Orionis',
          raHours: hmsToHours(5, 40, 46),
          decDeg: dmsToDeg(-1, 1, 56, 34),
          apparentMagnitude: 1.77,
          spectralType: 'O9.5 Iab',
          spectralClass: 'O',
        },
        {
          id: 'saiph',
          name: 'Saiph',
          designation: 'Kappa Orionis',
          raHours: hmsToHours(5, 47, 45),
          decDeg: dmsToDeg(-1, 9, 40, 11),
          apparentMagnitude: 2.06,
          spectralType: 'B0.5 Ia',
          spectralClass: 'B',
        },
        {
          id: 'rigel',
          name: 'Rigel',
          designation: 'Beta Orionis',
          raHours: hmsToHours(5, 14, 32),
          decDeg: dmsToDeg(-1, 8, 12, 6),
          apparentMagnitude: 0.12,
          spectralType: 'B8 Ia',
          spectralClass: 'B',
        },
      ],
      6.9,
    ),
    connections: [
      { from: 0, to: 1 },
      { from: 0, to: 4 },
      { from: 1, to: 2 },
      { from: 4, to: 3 },
      { from: 3, to: 2 },
      { from: 4, to: 5 },
      { from: 2, to: 6 },
      { from: 5, to: 6 },
    ],
  },

  leo: {
    id: 'leo',
    name: 'Leo',
    displayName: 'LEO',
    astronomicalInfo: {
      areaSqDeg: 946.96,
      brightestStarName: 'Regulus',
      brightestStarMagnitude: 1.35,
    },
    stars: buildProjectedStars(
      [
        {
          id: 'regulus',
          name: 'Regulus',
          designation: 'Alpha Leonis',
          raHours: hmsToHours(10, 8, 22.3),
          decDeg: dmsToDeg(1, 11, 58, 2),
          apparentMagnitude: 1.35,
          spectralType: 'B7 V',
          spectralClass: 'B',
        },
        {
          id: 'eta-leonis',
          name: 'Eta Leonis',
          designation: 'Eta Leonis',
          raHours: hmsToHours(10, 7, 20.0),
          decDeg: dmsToDeg(1, 16, 45, 46),
          apparentMagnitude: 3.49,
          spectralType: 'A0 Ib',
          spectralClass: 'A',
        },
        {
          id: 'algieba',
          name: 'Algieba',
          designation: 'Gamma Leonis',
          raHours: hmsToHours(10, 19, 58.4),
          decDeg: dmsToDeg(1, 19, 50, 30),
          apparentMagnitude: 2.01,
          spectralType: 'K0 III',
          spectralClass: 'K',
        },
        {
          id: 'adhafera',
          name: 'Adhafera',
          designation: 'Zeta Leonis',
          raHours: hmsToHours(10, 16, 41.4),
          decDeg: dmsToDeg(1, 23, 25, 2),
          apparentMagnitude: 3.43,
          spectralType: 'F0 III',
          spectralClass: 'F',
        },
        {
          id: 'rasalas',
          name: 'Rasalas',
          designation: 'Mu Leonis',
          raHours: hmsToHours(9, 52, 45.8),
          decDeg: dmsToDeg(1, 26, 0, 25),
          apparentMagnitude: 3.88,
          spectralType: 'K2 IIIb',
          spectralClass: 'K',
        },
        {
          id: 'algenubi',
          name: 'Algenubi',
          designation: 'Epsilon Leonis',
          raHours: hmsToHours(9, 45, 51.1),
          decDeg: dmsToDeg(1, 23, 46, 27),
          apparentMagnitude: 2.98,
          spectralType: 'G1 III',
          spectralClass: 'G',
        },
        {
          id: 'zosma',
          name: 'Zosma',
          designation: 'Delta Leonis',
          raHours: hmsToHours(11, 14, 6.5),
          decDeg: dmsToDeg(1, 20, 31, 25),
          apparentMagnitude: 2.56,
          spectralType: 'A4 V',
          spectralClass: 'A',
        },
        {
          id: 'chertan',
          name: 'Chertan',
          designation: 'Theta Leonis',
          raHours: hmsToHours(11, 14, 14.4),
          decDeg: dmsToDeg(1, 15, 25, 46),
          apparentMagnitude: 3.33,
          spectralType: 'A2 V',
          spectralClass: 'A',
        },
        {
          id: 'denebola',
          name: 'Denebola',
          designation: 'Beta Leonis',
          raHours: hmsToHours(11, 49, 3.6),
          decDeg: dmsToDeg(1, 14, 34, 19),
          apparentMagnitude: 2.13,
          spectralType: 'A3 V',
          spectralClass: 'A',
        },
      ],
      7.4,
    ),
    connections: [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
      { from: 2, to: 3 },
      { from: 3, to: 4 },
      { from: 4, to: 5 },
      { from: 2, to: 6 },
      { from: 0, to: 7 },
      { from: 6, to: 7 },
      { from: 6, to: 8 },
      { from: 7, to: 8 },
    ],
  },

  cygnus: {
    id: 'cygnus',
    name: 'Cygnus',
    displayName: 'CYGNUS',
    astronomicalInfo: {
      areaSqDeg: 803.98,
      brightestStarName: 'Deneb',
      brightestStarMagnitude: 1.25,
    },
    stars: buildProjectedStars(
      [
        {
          id: 'deneb',
          name: 'Deneb',
          designation: 'Alpha Cygni',
          raHours: hmsToHours(20, 41, 26),
          decDeg: dmsToDeg(1, 45, 16, 49),
          apparentMagnitude: 1.25,
          spectralType: 'A2 Ia',
          spectralClass: 'A',
        },
        {
          id: 'sadr',
          name: 'Sadr',
          designation: 'Gamma Cygni',
          raHours: hmsToHours(20, 22, 14),
          decDeg: dmsToDeg(1, 40, 15, 24),
          apparentMagnitude: 2.23,
          spectralType: 'F8 Iab',
          spectralClass: 'F',
        },
        {
          id: 'albireo',
          name: 'Albireo',
          designation: 'Beta Cygni',
          raHours: hmsToHours(19, 30, 43),
          decDeg: dmsToDeg(1, 27, 57, 35),
          apparentMagnitude: 3.05,
          spectralType: 'K3 II',
          spectralClass: 'K',
        },
        {
          id: 'gienah-cygni',
          name: 'Gienah',
          designation: 'Epsilon Cygni',
          raHours: hmsToHours(20, 46, 13),
          decDeg: dmsToDeg(1, 33, 58, 13),
          apparentMagnitude: 2.48,
          spectralType: 'K0 III',
          spectralClass: 'K',
        },
        {
          id: 'zeta-cygni',
          name: 'Zeta Cygni',
          designation: 'Zeta Cygni',
          raHours: hmsToHours(21, 12, 56),
          decDeg: dmsToDeg(1, 30, 13, 36),
          apparentMagnitude: 3.21,
          spectralType: 'G8 III',
          spectralClass: 'G',
        },
        {
          id: 'fawaris',
          name: 'Fawaris',
          designation: 'Delta Cygni',
          raHours: hmsToHours(19, 44, 58),
          decDeg: dmsToDeg(1, 45, 7, 51),
          apparentMagnitude: 2.87,
          spectralType: 'B9.5 III',
          spectralClass: 'B',
        },
        {
          id: 'kappa-cygni',
          name: 'Kappa Cygni',
          designation: 'Kappa Cygni',
          raHours: hmsToHours(19, 17, 6),
          decDeg: dmsToDeg(1, 53, 22, 6),
          apparentMagnitude: 3.81,
          spectralType: 'G9 III',
          spectralClass: 'G',
        },
      ],
      6.8,
    ),
    connections: [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
      { from: 6, to: 5 },
      { from: 5, to: 1 },
      { from: 1, to: 3 },
      { from: 3, to: 4 },
    ],
  },

  scorpius: {
    id: 'scorpius',
    name: 'Scorpius',
    displayName: 'SCORPIUS',
    astronomicalInfo: {
      areaSqDeg: 496.78,
      brightestStarName: 'Antares',
      brightestStarMagnitude: 0.96,
    },
    stars: buildProjectedStars(
      [
        {
          id: 'graffias',
          name: 'Graffias',
          designation: 'Beta Scorpii',
          raHours: hmsToHours(16, 5, 26),
          decDeg: dmsToDeg(-1, 19, 48, 35),
          apparentMagnitude: 2.62,
          spectralType: 'B1 V',
          spectralClass: 'B',
        },
        {
          id: 'dschubba',
          name: 'Dschubba',
          designation: 'Delta Scorpii',
          raHours: hmsToHours(16, 0, 20),
          decDeg: dmsToDeg(-1, 22, 37, 18),
          apparentMagnitude: 2.32,
          spectralType: 'B0.2 IVe',
          spectralClass: 'B',
        },
        {
          id: 'pi-scorpii',
          name: 'Pi Scorpii',
          designation: 'Pi Scorpii',
          raHours: hmsToHours(15, 58, 51),
          decDeg: dmsToDeg(-1, 26, 6, 51),
          apparentMagnitude: 2.89,
          spectralType: 'B1 V',
          spectralClass: 'B',
        },
        {
          id: 'antares',
          name: 'Antares',
          designation: 'Alpha Scorpii',
          raHours: hmsToHours(16, 29, 24),
          decDeg: dmsToDeg(-1, 26, 25, 55),
          apparentMagnitude: 0.96,
          spectralType: 'M1.5 Iab',
          spectralClass: 'M',
        },
        {
          id: 'tau-scorpii',
          name: 'Alniyat',
          designation: 'Tau Scorpii',
          raHours: hmsToHours(16, 35, 53),
          decDeg: dmsToDeg(-1, 28, 12, 58),
          apparentMagnitude: 2.82,
          spectralType: 'B0.2 V',
          spectralClass: 'B',
        },
        {
          id: 'larawag',
          name: 'Larawag',
          designation: 'Epsilon Scorpii',
          raHours: hmsToHours(16, 50, 10),
          decDeg: dmsToDeg(-1, 34, 17, 36),
          apparentMagnitude: 2.29,
          spectralType: 'K1 III',
          spectralClass: 'K',
        },
        {
          id: 'xamidimura',
          name: 'Mu1 Scorpii',
          designation: 'Mu1 Scorpii',
          raHours: hmsToHours(16, 51, 52),
          decDeg: dmsToDeg(-1, 38, 2, 51),
          apparentMagnitude: 3.05,
          spectralType: 'B1.5 V',
          spectralClass: 'B',
        },
        {
          id: 'zeta-scorpii',
          name: 'Zeta1 Scorpii',
          designation: 'Zeta1 Scorpii',
          raHours: hmsToHours(16, 54, 0),
          decDeg: dmsToDeg(-1, 42, 21, 43),
          apparentMagnitude: 4.7,
          spectralType: 'B1.5 Iae',
          spectralClass: 'B',
        },
        {
          id: 'eta-scorpii',
          name: 'Eta Scorpii',
          designation: 'Eta Scorpii',
          raHours: hmsToHours(17, 12, 9),
          decDeg: dmsToDeg(-1, 43, 14, 21),
          apparentMagnitude: 3.33,
          spectralType: 'F5 IV',
          spectralClass: 'F',
        },
        {
          id: 'sargas',
          name: 'Sargas',
          designation: 'Theta Scorpii',
          raHours: hmsToHours(17, 37, 19),
          decDeg: dmsToDeg(-1, 42, 59, 52),
          apparentMagnitude: 1.84,
          spectralType: 'F1 II',
          spectralClass: 'F',
        },
        {
          id: 'shaula',
          name: 'Shaula',
          designation: 'Lambda Scorpii',
          raHours: hmsToHours(17, 33, 37),
          decDeg: dmsToDeg(-1, 37, 6, 14),
          apparentMagnitude: 1.63,
          spectralType: 'B1.5 IV',
          spectralClass: 'B',
        },
      ],
      6.8,
    ),
    connections: [
      { from: 0, to: 3 },
      { from: 1, to: 3 },
      { from: 2, to: 3 },
      { from: 3, to: 4 },
      { from: 4, to: 5 },
      { from: 5, to: 6 },
      { from: 6, to: 7 },
      { from: 7, to: 8 },
      { from: 8, to: 9 },
      { from: 9, to: 10 },
    ],
  },

  cassiopeia: {
    id: 'cassiopeia',
    name: 'Cassiopeia',
    displayName: 'CASSIOPEIA',
    astronomicalInfo: {
      areaSqDeg: 598.41,
      brightestStarName: 'Schedar',
      brightestStarMagnitude: 2.24,
    },
    stars: buildProjectedStars(
      [
        {
          id: 'caph',
          name: 'Caph',
          designation: 'Beta Cassiopeiae',
          raHours: hmsToHours(0, 9, 11),
          decDeg: dmsToDeg(1, 59, 8, 59),
          apparentMagnitude: 2.28,
          spectralType: 'F2 III',
          spectralClass: 'F',
        },
        {
          id: 'schedar',
          name: 'Schedar',
          designation: 'Alpha Cassiopeiae',
          raHours: hmsToHours(0, 40, 30),
          decDeg: dmsToDeg(1, 56, 32, 13),
          apparentMagnitude: 2.24,
          spectralType: 'K0 IIIa',
          spectralClass: 'K',
        },
        {
          id: 'gamma-cas',
          name: 'Gamma Cas',
          designation: 'Gamma Cassiopeiae',
          raHours: hmsToHours(0, 56, 43),
          decDeg: dmsToDeg(1, 60, 43, 0),
          apparentMagnitude: 2.39,
          spectralType: 'B0.5 IVe',
          spectralClass: 'B',
        },
        {
          id: 'ruchbah',
          name: 'Ruchbah',
          designation: 'Delta Cassiopeiae',
          raHours: hmsToHours(1, 25, 49),
          decDeg: dmsToDeg(1, 60, 14, 7),
          apparentMagnitude: 2.68,
          spectralType: 'A5 IV',
          spectralClass: 'A',
        },
        {
          id: 'segin',
          name: 'Segin',
          designation: 'Epsilon Cassiopeiae',
          raHours: hmsToHours(1, 54, 23),
          decDeg: dmsToDeg(1, 63, 40, 12),
          apparentMagnitude: 3.37,
          spectralType: 'B3 V',
          spectralClass: 'B',
        },
      ],
      6.8,
    ),
    connections: [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
      { from: 2, to: 3 },
      { from: 3, to: 4 },
    ],
  },

  lyra: {
    id: 'lyra',
    name: 'Lyra',
    displayName: 'LYRA',
    astronomicalInfo: {
      areaSqDeg: 286.48,
      brightestStarName: 'Vega',
      brightestStarMagnitude: 0.03,
    },
    stars: buildProjectedStars(
      [
        {
          id: 'vega',
          name: 'Vega',
          designation: 'Alpha Lyrae',
          raHours: hmsToHours(18, 36, 56),
          decDeg: dmsToDeg(1, 38, 47, 1),
          apparentMagnitude: 0.03,
          spectralType: 'A0 V',
          spectralClass: 'A',
        },
        {
          id: 'epsilon-lyrae',
          name: 'Epsilon1 Lyrae',
          designation: 'The Double-Double',
          raHours: hmsToHours(18, 44, 20),
          decDeg: dmsToDeg(1, 39, 40, 12),
          apparentMagnitude: 4.66,
          spectralType: 'A3 V',
          spectralClass: 'A',
        },
        {
          id: 'zeta-lyrae',
          name: 'Zeta1 Lyrae',
          designation: 'Zeta1 Lyrae',
          raHours: hmsToHours(18, 44, 46),
          decDeg: dmsToDeg(1, 37, 36, 18),
          apparentMagnitude: 4.37,
          spectralType: 'kA5hF0mF2',
          spectralClass: 'A',
        },
        {
          id: 'delta-lyrae',
          name: 'Delta2 Lyrae',
          designation: 'Delta2 Lyrae',
          raHours: hmsToHours(18, 54, 30),
          decDeg: dmsToDeg(1, 36, 53, 55),
          apparentMagnitude: 4.22,
          spectralType: 'M4 II',
          spectralClass: 'M',
        },
        {
          id: 'sulafat',
          name: 'Sulafat',
          designation: 'Gamma Lyrae',
          raHours: hmsToHours(18, 58, 56),
          decDeg: dmsToDeg(1, 32, 41, 21),
          apparentMagnitude: 3.24,
          spectralType: 'B9 III',
          spectralClass: 'B',
        },
        {
          id: 'sheliak',
          name: 'Sheliak',
          designation: 'Beta Lyrae',
          raHours: hmsToHours(18, 50, 5),
          decDeg: dmsToDeg(1, 33, 21, 46),
          apparentMagnitude: 3.52,
          spectralType: 'B6-8 II',
          spectralClass: 'B',
        },
      ],
      6.4,
    ),
    connections: [
      { from: 0, to: 1 },
      { from: 0, to: 2 },
      { from: 1, to: 2 },
      { from: 2, to: 3 },
      { from: 3, to: 4 },
      { from: 4, to: 5 },
      { from: 5, to: 2 },
    ],
  },
};

export function cloneConstellations(
  source: Record<ConstellationId, ConstellationData> = DEFAULT_CONSTELLATIONS,
): Record<ConstellationId, ConstellationData> {
  const result = {} as Record<ConstellationId, ConstellationData>;
  for (const id of CONSTELLATION_ORDER) {
    const item = source[id];
    result[id] = {
      ...item,
      astronomicalInfo: { ...item.astronomicalInfo },
      stars: item.stars.map((s) => ({
        ...s,
        position: [...s.position] as [number, number, number],
      })),
      connections: item.connections.map((c) => ({ ...c })),
    };
  }
  return result;
}

export const DEFAULT_CONFIG: StarExperienceConfig = {
  primaryColor: '#F7F8FC',
  accentColor: '#F5C469',
  lineColor: '#E9C98A',
  particleSize: 1.0,
  density: 4200,
  animationSpeed: 1.0,
  sphereRadius: 4.1,
};

export function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
