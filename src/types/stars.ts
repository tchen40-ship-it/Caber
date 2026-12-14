export type ParticleState = 'sphere' | 'starfield' | 'constellation';

export type ConstellationId =
  | 'orion'
  | 'leo'
  | 'cygnus'
  | 'scorpius'
  | 'cassiopeia'
  | 'lyra';

export type GestureName = 'None' | 'Open_Palm' | 'Closed_Fist' | 'Thumb_Up';

export type SpectralClass = 'O' | 'B' | 'A' | 'F' | 'G' | 'K' | 'M';

export interface ConstellationStar {
  id: string;
  name: string;
  designation: string;
  raHours: number; // J2000 Right Ascension in decimal hours
  decDeg: number; // J2000 Declination in decimal degrees
  apparentMagnitude: number; // Visual apparent magnitude (V)
  spectralType: string; // Full MK spectral classification
  spectralClass: SpectralClass;
  position: [number, number, number]; // Tangent-plane sky projection (editable)
  magnitude: number; // Visual size factor derived from apparentMagnitude
  warmth: number; // Fallback warm tint for sphere/starfield
}

export interface ConstellationConnection {
  from: number;
  to: number;
}

export interface AstronomicalInfo {
  areaSqDeg: number; // Official IAU area in square degrees
  brightestStarName: string;
  brightestStarMagnitude: number;
}

export interface ConstellationData {
  id: ConstellationId;
  name: string;
  displayName: string;
  astronomicalInfo: AstronomicalInfo;
  stars: ConstellationStar[];
  connections: ConstellationConnection[];
}

export interface StarExperienceConfig {
  primaryColor: string;
  accentColor: string;
  lineColor: string;
  particleSize: number;
  density: number;
  animationSpeed: number;
  sphereRadius: number;
}

export interface HandTrackingState {
  isActive: boolean;
  isLoading: boolean;
  error: string | null;
  handDetected: boolean;
  rawGesture: GestureName;
  confirmedGesture: GestureName;
  confidence: number;
  palmPosition: { x: number; y: number } | null;
}
