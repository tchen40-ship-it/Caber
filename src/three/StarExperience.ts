import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SPECTRAL_CLASS_COLORS, seededRandom } from '../data/constellations';
import {
  ConstellationData,
  ParticleState,
  StarExperienceConfig,
} from '../types/stars';

const _projVec = new THREE.Vector3();
const _tmpColor = new THREE.Color();

const MAX_PARTICLES = 8000;
const MAX_ANCHOR_STARS = 12;
const CLUSTER_PER_STAR = 22;
const CLUSTER_END = MAX_ANCHOR_STARS + MAX_ANCHOR_STARS * CLUSTER_PER_STAR;
const MAX_LINES = 16;

const PARTICLE_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aColorMix;
  attribute float aPhase;
  attribute float aRole;
  attribute vec3 aSpectralColor;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uBaseSize;
  uniform float uConstellationBoost;

  varying float vColorMix;
  varying float vTwinkle;
  varying float vRole;
  varying vec3 vSpectralColor;

  void main() {
    vColorMix = aColorMix;
    vRole = aRole;
    vSpectralColor = aSpectralColor;

    // Gentle, organic stellar scintillation
    float twinkleFreq = mix(1.4, 2.3, fract(aPhase * 0.37));
    vTwinkle = 0.78 + 0.22 * sin(uTime * twinkleFreq + aPhase);

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mvPosition.z, 1.5);

    // Boost active constellation's principal stars cleanly while keeping magnitude differences legible
    float isAnchor = step(0.8, aRole);
    float isCluster = step(0.4, aRole) * (1.0 - isAnchor);
    float isField = 1.0 - step(0.4, aRole);

    float roleScale = mix(1.0, mix(1.12, 2.22, uConstellationBoost), isAnchor);
    float clusterScale = mix(1.0, mix(1.0, 0.78, uConstellationBoost), isCluster);
    float fieldScale = mix(1.0, mix(1.0, 0.80, uConstellationBoost), isField);

    float size = aSize * uBaseSize * roleScale * clusterScale * fieldScale * uPixelRatio * (195.0 / dist);
    gl_PointSize = clamp(size, 1.1, 72.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uPrimaryColor;
  uniform vec3 uAccentColor;
  uniform float uConstellationBoost;

  varying float vColorMix;
  varying float vTwinkle;
  varying float vRole;
  varying vec3 vSpectralColor;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float isAnchor = step(0.8, vRole);
    float isCluster = step(0.4, vRole) * (1.0 - isAnchor);
    float isField = 1.0 - step(0.4, vRole);

    // Crisp, prominent anchor star core & restrained halo so sizes and spectral colors stand out cleanly
    float corePower = mix(42.0, 38.0, uConstellationBoost * isAnchor);
    float core = exp(-d * d * corePower);
    float inner = exp(-d * d * mix(10.5, 14.5, uConstellationBoost * isAnchor)) * mix(0.62, 0.68, uConstellationBoost * isAnchor);
    float halo = exp(-d * d * 3.2) * mix(0.24, 0.06, uConstellationBoost);

    // Subtle 4-point diffraction spikes on principal stars
    float spikeIntensity = mix(0.06, 0.20 * uConstellationBoost + 0.08, isAnchor);
    float spikeX = exp(-abs(uv.y) * 40.0) * exp(-abs(uv.x) * 8.5);
    float spikeY = exp(-abs(uv.x) * 40.0) * exp(-abs(uv.y) * 8.5);
    float spikes = (spikeX + spikeY) * spikeIntensity;

    // Dim surrounding decorative particles & cluster dust when constellation forms
    float roleAlphaScale = mix(1.0, 1.38, uConstellationBoost * isAnchor);
    roleAlphaScale = mix(roleAlphaScale, mix(1.0, 0.06, uConstellationBoost), isCluster);
    roleAlphaScale = mix(roleAlphaScale, mix(1.0, 0.22, uConstellationBoost), isField);

    float intensity = (core + inner + halo + spikes) * vTwinkle * roleAlphaScale;
    float edgeFade = smoothstep(0.5, 0.08, d);

    vec3 sphereTint = mix(uPrimaryColor, uAccentColor, vColorMix);
    vec3 starTint = mix(sphereTint, vSpectralColor, uConstellationBoost * (1.0 - isField));

    // Preserve true spectral color in core instead of blowing out to pure white
    float whiteCoreMix = clamp(core * mix(0.82, 0.20, uConstellationBoost * isAnchor), 0.0, 1.0);
    vec3 finalColor = mix(starTint, vec3(1.0), whiteCoreMix);

    float alpha = clamp(intensity * edgeFade, 0.0, 1.0);
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

const LINE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPosA;
  attribute vec3 aPosB;
  attribute float aLineT;
  attribute float aSide;
  attribute float aSegNorm;

  uniform vec2 uResolution;
  uniform float uLineWidth;

  varying float vLineT;
  varying float vSegNorm;
  varying float vEdgePx;
  varying float vSegLenPx;

  void main() {
    vLineT = aLineT;
    vSegNorm = aSegNorm;

    vec4 clipA = projectionMatrix * modelViewMatrix * vec4(aPosA, 1.0);
    vec4 clipB = projectionMatrix * modelViewMatrix * vec4(aPosB, 1.0);

    float wA = max(clipA.w, 0.001);
    float wB = max(clipB.w, 0.001);

    vec2 ndcA = clipA.xy / wA;
    vec2 ndcB = clipB.xy / wB;

    vec2 pxA = (ndcA * 0.5 + 0.5) * uResolution;
    vec2 pxB = (ndcB * 0.5 + 0.5) * uResolution;

    vec2 deltaPx = pxB - pxA;
    float segLenPx = max(length(deltaPx), 0.001);
    vSegLenPx = segLenPx;

    vec2 dir = deltaPx / segLenPx;
    vec2 perp = vec2(-dir.y, dir.x);

    float halfExtent = uLineWidth * 0.5 + 0.75;
    vEdgePx = aSide * halfExtent;

    vec4 clipPos = mix(clipA, clipB, aLineT);
    vec2 offsetNdc = (perp * aSide * halfExtent * 2.0) / max(uResolution, vec2(1.0));
    clipPos.xy += offsetNdc * clipPos.w;

    gl_Position = clipPos;
  }
`;

const LINE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uLineColor;
  uniform float uReveal;
  uniform float uOpacity;
  uniform float uLineWidth;

  varying float vLineT;
  varying float vSegNorm;
  varying float vEdgePx;
  varying float vSegLenPx;

  void main() {
    if (uOpacity <= 0.005 || uReveal <= 0.005) discard;

    // Staggered reveal across segments
    float startAt = vSegNorm * 0.52;
    float segProgress = clamp((uReveal - startAt) / 0.48, 0.0, 1.0);
    if (segProgress <= 0.001) discard;

    // Clean drawing edge without fuzzy glow
    float drawMask = 1.0 - smoothstep(segProgress - 0.03, segProgress, vLineT);

    // Clean pixel-measured endpoint trim so lines terminate cleanly at star rims
    float distFromA = vLineT * vSegLenPx;
    float distFromB = (1.0 - vLineT) * vSegLenPx;
    float marginInner = min(3.5, vSegLenPx * 0.10);
    float marginOuter = min(8.5, vSegLenPx * 0.22);
    float endMask = smoothstep(marginInner, marginOuter, distFromA) * smoothstep(marginInner, marginOuter, distFromB);

    // Sharp anti-aliased stroke with minimal edge feathering
    float halfW = uLineWidth * 0.5;
    float strokeMask = 1.0 - smoothstep(halfW - 0.45, halfW + 0.55, abs(vEdgePx));

    float alpha = drawMask * endMask * strokeMask * 0.88 * uOpacity;
    if (alpha <= 0.004) discard;

    gl_FragColor = vec4(uLineColor, alpha);
    #include <colorspace_fragment>
  }
`;

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export interface StarExperienceCallbacks {
  onConstellationRevealed?: (revealed: boolean) => void;
  onContextLost?: (lost: boolean) => void;
}

export class StarExperience {
  private container: HTMLElement;
  private callbacks: StarExperienceCallbacks;
  private isSoftwareGl: boolean;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private cosmicGroup: THREE.Group;

  private particleGeometry: THREE.BufferGeometry;
  private particleMaterial: THREE.ShaderMaterial;
  private particlesMesh: THREE.Points;

  private sizeAttr: THREE.BufferAttribute;
  private colorMixAttr: THREE.BufferAttribute;
  private roleAttr: THREE.BufferAttribute;
  private spectralColorAttr: THREE.BufferAttribute;

  private lineGeometry: THREE.BufferGeometry;
  private lineMaterial: THREE.ShaderMaterial;
  private linesMesh: THREE.Mesh;

  // CPU simulation buffers for ultra-fluid spring/damping transitions
  private currentPositions: Float32Array;
  private velocities: Float32Array;
  private sphereTargets: Float32Array;
  private starfieldTargets: Float32Array;
  private constellationTargets: Float32Array;
  private particleSeeds: Float32Array;

  private state: ParticleState = 'sphere';
  private config: StarExperienceConfig;
  private activeConstellation: ConstellationData;
  private brightestStarIndex = 0;
  private brightestOverlayEl: HTMLElement | null = null;

  private constellationBoost = 0;
  private lineReveal = 0;
  private lineOpacity = 0;
  private lastRevealedFlag = false;

  private handParallax = new THREE.Vector2(0, 0);
  private targetHandParallax = new THREE.Vector2(0, 0);
  private userDragging = false;
  private resetCameraRequested = false;

  private clock = new THREE.Clock();
  private elapsed = 0;
  private frameId = 0;
  private disposed = false;

  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialConfig: StarExperienceConfig,
    initialConstellation: ConstellationData,
    callbacks: StarExperienceCallbacks = {},
  ) {
    this.container = container;
    this.config = initialConfig;
    this.activeConstellation = initialConstellation;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    // Scene with pure black background
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);

    // Camera centered horizontally and vertically with full-sphere framing
    const aspect = width / height;
    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.1, 150);
    this.camera.position.set(0, 0, this.getFramedCameraZ(aspect));
    this.camera.lookAt(0, 0, 0);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    const pixelRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(0x000000, 1);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    // Mouse OrbitControls fallback
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.055;
    this.controls.enablePan = false;
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = 4.5;
    this.controls.maxDistance = 42;
    this.controls.rotateSpeed = 0.65;
    this.controls.zoomSpeed = 0.8;
    this.controls.addEventListener('start', () => {
      this.userDragging = true;
      this.resetCameraRequested = false;
    });
    this.controls.addEventListener('end', () => {
      this.userDragging = false;
    });

    // Main rotating cosmic group
    this.cosmicGroup = new THREE.Group();
    this.scene.add(this.cosmicGroup);

    // Allocate simulation arrays
    this.currentPositions = new Float32Array(MAX_PARTICLES * 3);
    this.velocities = new Float32Array(MAX_PARTICLES * 3);
    this.sphereTargets = new Float32Array(MAX_PARTICLES * 3);
    this.starfieldTargets = new Float32Array(MAX_PARTICLES * 3);
    this.constellationTargets = new Float32Array(MAX_PARTICLES * 3);
    this.particleSeeds = new Float32Array(MAX_PARTICLES);

    this.particleGeometry = new THREE.BufferGeometry();
    const sizes = new Float32Array(MAX_PARTICLES);
    const colorMixes = new Float32Array(MAX_PARTICLES);
    const phases = new Float32Array(MAX_PARTICLES);
    const roles = new Float32Array(MAX_PARTICLES);
    const spectralColors = new Float32Array(MAX_PARTICLES * 3);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particleSeeds[i] = seededRandom(i * 3 + 1);
      phases[i] = seededRandom(i * 3 + 2) * Math.PI * 2;
    }

    this.sizeAttr = new THREE.BufferAttribute(sizes, 1);
    this.colorMixAttr = new THREE.BufferAttribute(colorMixes, 1);
    this.roleAttr = new THREE.BufferAttribute(roles, 1);
    this.spectralColorAttr = new THREE.BufferAttribute(spectralColors, 3);

    this.applyConstellationAttributes();
    this.computeSphereTargets();
    this.computeStarfieldTargets();
    this.computeConstellationTargets();

    // Start smoothly in the rotating sphere formation
    this.currentPositions.set(this.sphereTargets);

    const posAttr = new THREE.BufferAttribute(this.currentPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    this.particleGeometry.setAttribute('position', posAttr);
    this.particleGeometry.setAttribute('aSize', this.sizeAttr);
    this.particleGeometry.setAttribute('aColorMix', this.colorMixAttr);
    this.particleGeometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    this.particleGeometry.setAttribute('aRole', this.roleAttr);
    this.particleGeometry.setAttribute('aSpectralColor', this.spectralColorAttr);
    this.particleGeometry.setDrawRange(0, Math.min(this.config.density, MAX_PARTICLES));

    this.particleMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uBaseSize: { value: this.config.particleSize },
        uConstellationBoost: { value: 0 },
        uPrimaryColor: { value: new THREE.Color(this.config.primaryColor) },
        uAccentColor: { value: new THREE.Color(this.config.accentColor) },
      },
      vertexShader: PARTICLE_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.particlesMesh = new THREE.Points(this.particleGeometry, this.particleMaterial);
    this.particlesMesh.frustumCulled = false;
    this.particlesMesh.renderOrder = 1;
    this.cosmicGroup.add(this.particlesMesh);

    // Pre-allocate screen-space quad ribbon geometry for crisp constellation lines
    this.lineGeometry = new THREE.BufferGeometry();
    const quadVerts = MAX_LINES * 4;
    this.lineGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(quadVerts * 3), 3),
    );
    this.lineGeometry.setAttribute(
      'aPosA',
      new THREE.BufferAttribute(new Float32Array(quadVerts * 3), 3),
    );
    this.lineGeometry.setAttribute(
      'aPosB',
      new THREE.BufferAttribute(new Float32Array(quadVerts * 3), 3),
    );
    this.lineGeometry.setAttribute(
      'aLineT',
      new THREE.BufferAttribute(new Float32Array(quadVerts), 1),
    );
    this.lineGeometry.setAttribute(
      'aSide',
      new THREE.BufferAttribute(new Float32Array(quadVerts), 1),
    );
    this.lineGeometry.setAttribute(
      'aSegNorm',
      new THREE.BufferAttribute(new Float32Array(quadVerts), 1),
    );

    const lineIndices = new Uint16Array(MAX_LINES * 6);
    for (let s = 0; s < MAX_LINES; s++) {
      const v = s * 4;
      const idx = s * 6;
      lineIndices[idx] = v;
      lineIndices[idx + 1] = v + 1;
      lineIndices[idx + 2] = v + 2;
      lineIndices[idx + 3] = v;
      lineIndices[idx + 4] = v + 2;
      lineIndices[idx + 5] = v + 3;
    }
    this.lineGeometry.setIndex(new THREE.BufferAttribute(lineIndices, 1));

    this.lineMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uLineColor: { value: new THREE.Color(this.config.lineColor) },
        uReveal: { value: 0 },
        uOpacity: { value: 0 },
        uResolution: { value: new THREE.Vector2(width, height) },
        uLineWidth: { value: 1.85 },
      },
      vertexShader: LINE_VERTEX_SHADER,
      fragmentShader: LINE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });

    this.updateConstellationLines();
    this.linesMesh = new THREE.Mesh(this.lineGeometry, this.lineMaterial);
    this.linesMesh.frustumCulled = false;
    this.linesMesh.renderOrder = 2;
    this.cosmicGroup.add(this.linesMesh);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.clock.start();
    this.tick();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = () => {
    this.callbacks.onContextLost?.(false);
    this.clock.start();
    this.tick();
  };

  private applyConstellationAttributes() {
    const sizes = this.sizeAttr.array as Float32Array;
    const colorMixes = this.colorMixAttr.array as Float32Array;
    const roles = this.roleAttr.array as Float32Array;
    const spectralColors = this.spectralColorAttr.array as Float32Array;

    const stars = this.activeConstellation.stars;
    const activeCount = Math.min(stars.length, MAX_ANCHOR_STARS);

    // Find brightest star (minimum apparent magnitude)
    let bestIdx = 0;
    let bestMag = Infinity;
    for (let s = 0; s < activeCount; s++) {
      if (stars[s].apparentMagnitude < bestMag) {
        bestMag = stars[s].apparentMagnitude;
        bestIdx = s;
      }
    }
    this.brightestStarIndex = bestIdx;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const r1 = seededRandom(i * 3 + 1);
      const r2 = seededRandom(i * 3 + 2);
      const r3 = seededRandom(i * 3 + 3);
      const cIdx = i * 3;

      if (i < activeCount) {
        const star = stars[i];
        roles[i] = 1.0;
        sizes[i] = star.magnitude * 2.1;
        colorMixes[i] = star.warmth;
        _tmpColor.set(SPECTRAL_CLASS_COLORS[star.spectralClass]);
        spectralColors[cIdx] = _tmpColor.r;
        spectralColors[cIdx + 1] = _tmpColor.g;
        spectralColors[cIdx + 2] = _tmpColor.b;
      } else if (i >= MAX_ANCHOR_STARS && i < CLUSTER_END && activeCount > 0) {
        const starIdx = (i - MAX_ANCHOR_STARS) % activeCount;
        const star = stars[starIdx];
        roles[i] = 0.55;
        sizes[i] = 0.55 + r3 * 0.75;
        colorMixes[i] = Math.min(1, Math.max(0, star.warmth + (r1 - 0.5) * 0.35));
        _tmpColor.set(SPECTRAL_CLASS_COLORS[star.spectralClass]);
        spectralColors[cIdx] = _tmpColor.r;
        spectralColors[cIdx + 1] = _tmpColor.g;
        spectralColors[cIdx + 2] = _tmpColor.b;
      } else {
        roles[i] = 0.0;
        const magBias = Math.pow(r3, 2.4);
        sizes[i] = 0.32 + magBias * 1.15;
        colorMixes[i] = r1 < 0.58 ? r2 * 0.22 : 0.65 + r2 * 0.35;
        spectralColors[cIdx] = 0.95;
        spectralColors[cIdx + 1] = 0.96;
        spectralColors[cIdx + 2] = 1.0;
      }
    }

    this.sizeAttr.needsUpdate = true;
    this.colorMixAttr.needsUpdate = true;
    this.roleAttr.needsUpdate = true;
    this.spectralColorAttr.needsUpdate = true;
  }

  private getFramedCameraZ(aspect: number): number {
    const outerRadius = this.config.sphereRadius + 0.2;
    const minHalfSpan = outerRadius * 1.42;
    const halfTanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const halfTanH = halfTanV * Math.max(aspect, 0.35);
    return Math.max(13.8, minHalfSpan / halfTanV, minHalfSpan / halfTanH);
  }

  private computeSphereTargets() {
    const radius = this.config.sphereRadius;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const activeCount = Math.max(2, Math.min(this.config.density, MAX_PARTICLES));

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const idx = i * 3;
      const unitIdx = i % activeCount;
      const y = 1 - ((unitIdx + 0.5) / activeCount) * 2;
      const rAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * unitIdx;

      const shellJitter = (seededRandom(i * 7 + 19) - 0.5) * 0.36;
      const r = radius + shellJitter;

      this.sphereTargets[idx] = Math.cos(theta) * rAtY * r;
      this.sphereTargets[idx + 1] = y * r;
      this.sphereTargets[idx + 2] = Math.sin(theta) * rAtY * r;
    }
  }

  private computeStarfieldTargets() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const idx = i * 3;
      const rx = seededRandom(i * 11 + 5);
      const ry = seededRandom(i * 11 + 13);
      const rz = seededRandom(i * 11 + 29);

      const theta = rx * Math.PI * 2;
      const phi = Math.acos(2 * ry - 1);
      const dist = 3.5 + Math.pow(rz, 0.72) * 16.5;

      this.starfieldTargets[idx] = Math.sin(phi) * Math.cos(theta) * dist * 1.35;
      this.starfieldTargets[idx + 1] = Math.cos(phi) * dist * 0.9;
      this.starfieldTargets[idx + 2] = Math.sin(phi) * Math.sin(theta) * dist * 1.0 - 2.0;
    }
  }

  private computeConstellationTargets() {
    const stars = this.activeConstellation.stars;
    const connections = this.activeConstellation.connections;
    const activeCount = Math.min(stars.length, MAX_ANCHOR_STARS);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const idx = i * 3;
      if (i < activeCount) {
        const star = stars[i];
        this.constellationTargets[idx] = star.position[0];
        this.constellationTargets[idx + 1] = star.position[1];
        this.constellationTargets[idx + 2] = star.position[2];
      } else if (i >= MAX_ANCHOR_STARS && i < CLUSTER_END && activeCount > 0) {
        const starIdx = (i - MAX_ANCHOR_STARS) % activeCount;
        const star = stars[starIdx];
        const r1 = seededRandom(i * 17 + 3);
        const r2 = seededRandom(i * 17 + 9);
        const r3 = seededRandom(i * 17 + 21);

        const angle = r1 * Math.PI * 2;
        const elev = (r2 - 0.5) * Math.PI;
        const spread = 0.06 + Math.pow(r3, 1.4) * 0.24;

        this.constellationTargets[idx] =
          star.position[0] + Math.cos(angle) * Math.cos(elev) * spread;
        this.constellationTargets[idx + 1] =
          star.position[1] + Math.sin(elev) * spread;
        this.constellationTargets[idx + 2] =
          star.position[2] + Math.sin(angle) * Math.cos(elev) * spread;
      } else {
        const r1 = seededRandom(i * 23 + 7);
        const r2 = seededRandom(i * 23 + 11);
        const r3 = seededRandom(i * 23 + 17);

        if (r1 < 0.28 && connections.length > 0) {
          const edgeIdx = Math.floor(r2 * connections.length);
          const conn = connections[edgeIdx];
          const a = stars[conn.from]?.position ?? [0, 0, 0];
          const b = stars[conn.to]?.position ?? [0, 0, 0];
          const t = seededRandom(i * 29 + 31);
          const jitterScale = 0.45 + r3 * 1.15;
          const jx = (seededRandom(i * 31 + 1) - 0.5) * jitterScale;
          const jy = (seededRandom(i * 31 + 2) - 0.5) * jitterScale;
          const jz = (seededRandom(i * 31 + 3) - 0.5) * jitterScale - 0.6;

          this.constellationTargets[idx] = THREE.MathUtils.lerp(a[0], b[0], t) + jx;
          this.constellationTargets[idx + 1] = THREE.MathUtils.lerp(a[1], b[1], t) + jy;
          this.constellationTargets[idx + 2] = THREE.MathUtils.lerp(a[2], b[2], t) + jz;
        } else {
          const angle = r2 * Math.PI * 2;
          const rad = 5.2 + Math.pow(r3, 0.8) * 12.5;
          const zDepth = -3.5 - seededRandom(i * 37 + 4) * 11.0;

          this.constellationTargets[idx] = Math.cos(angle) * rad * 1.25;
          this.constellationTargets[idx + 1] = Math.sin(angle) * rad * 0.85;
          this.constellationTargets[idx + 2] = zDepth;
        }
      }
    }
  }

  private updateConstellationLines() {
    const stars = this.activeConstellation.stars;
    const connections = this.activeConstellation.connections;
    const segCount = Math.min(connections.length, MAX_LINES);

    const posAttr = this.lineGeometry.attributes.position as THREE.BufferAttribute;
    const posAAttr = this.lineGeometry.attributes.aPosA as THREE.BufferAttribute;
    const posBAttr = this.lineGeometry.attributes.aPosB as THREE.BufferAttribute;
    const lineTAttr = this.lineGeometry.attributes.aLineT as THREE.BufferAttribute;
    const sideAttr = this.lineGeometry.attributes.aSide as THREE.BufferAttribute;
    const segNormAttr = this.lineGeometry.attributes.aSegNorm as THREE.BufferAttribute;

    const positions = posAttr.array as Float32Array;
    const posA = posAAttr.array as Float32Array;
    const posB = posBAttr.array as Float32Array;
    const lineT = lineTAttr.array as Float32Array;
    const side = sideAttr.array as Float32Array;
    const segNorm = segNormAttr.array as Float32Array;

    const denom = Math.max(segCount - 1, 1);

    for (let s = 0; s < segCount; s++) {
      const conn = connections[s];
      const a = stars[conn.from]?.position ?? [0, 0, 0];
      const b = stars[conn.to]?.position ?? [0, 0, 0];
      const norm = s / denom;

      // Quad vertices: 0=(A,-1), 1=(A,+1), 2=(B,+1), 3=(B,-1)
      const vBase = s * 4;
      const tVals = [0, 0, 1, 1];
      const sideVals = [-1, 1, 1, -1];

      for (let k = 0; k < 4; k++) {
        const vIdx = vBase + k;
        const cBase = vIdx * 3;
        const p = tVals[k] === 0 ? a : b;

        positions[cBase] = p[0];
        positions[cBase + 1] = p[1];
        positions[cBase + 2] = p[2];

        posA[cBase] = a[0];
        posA[cBase + 1] = a[1];
        posA[cBase + 2] = a[2];

        posB[cBase] = b[0];
        posB[cBase + 1] = b[1];
        posB[cBase + 2] = b[2];

        lineT[vIdx] = tVals[k];
        side[vIdx] = sideVals[k];
        segNorm[vIdx] = norm;
      }
    }

    posAttr.needsUpdate = true;
    posAAttr.needsUpdate = true;
    posBAttr.needsUpdate = true;
    lineTAttr.needsUpdate = true;
    sideAttr.needsUpdate = true;
    segNormAttr.needsUpdate = true;
    this.lineGeometry.setDrawRange(0, segCount * 6);
  }

  private applyTransitionSwirl(mode: 'expand' | 'gather') {
    const count = Math.min(this.config.density, MAX_PARTICLES);
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const px = this.currentPositions[idx];
      const py = this.currentPositions[idx + 1];
      const pz = this.currentPositions[idx + 2];

      if (mode === 'expand') {
        const len = Math.sqrt(px * px + py * py + pz * pz) + 0.01;
        const burst = 3.2 + this.particleSeeds[i] * 2.4;
        this.velocities[idx] += (px / len) * burst;
        this.velocities[idx + 1] += (py / len) * burst;
        this.velocities[idx + 2] += (pz / len) * burst;
      } else {
        this.velocities[idx] += -pz * 0.45 + (this.particleSeeds[i] - 0.5) * 0.35;
        this.velocities[idx + 2] += px * 0.45;
      }
    }
  }

  public setState(nextState: ParticleState) {
    if (this.state === nextState) return;
    this.state = nextState;

    this.applyTransitionSwirl(nextState === 'starfield' ? 'expand' : 'gather');

    if (nextState === 'constellation') {
      this.resetCameraRequested = true;
    }
  }

  public setConstellation(nextConstellation: ConstellationData) {
    const idChanged = nextConstellation.id !== this.activeConstellation.id;
    const coordsChanged =
      idChanged ||
      nextConstellation.stars.length !== this.activeConstellation.stars.length ||
      nextConstellation.stars.some((s, i) => {
        const prev = this.activeConstellation.stars[i];
        return (
          !prev ||
          prev.position[0] !== s.position[0] ||
          prev.position[1] !== s.position[1] ||
          prev.position[2] !== s.position[2]
        );
      });

    this.activeConstellation = nextConstellation;

    if (idChanged) {
      this.applyConstellationAttributes();
      // Reset line reveal cleanly so old lines fade out before new constellation forms
      this.lineReveal = 0;
      this.lineOpacity = 0;
      this.lastRevealedFlag = false;
      this.callbacks.onConstellationRevealed?.(false);

      if (this.state === 'constellation') {
        this.applyTransitionSwirl('gather');
        this.resetCameraRequested = true;
      }
    }

    if (coordsChanged) {
      this.computeConstellationTargets();
      this.updateConstellationLines();
    }
  }

  public setBrightestOverlayElement(el: HTMLElement | null) {
    this.brightestOverlayEl = el;
  }

  public getState(): ParticleState {
    return this.state;
  }

  public setHandParallax(nx: number | null, ny: number | null) {
    if (nx === null || ny === null) {
      this.targetHandParallax.set(0, 0);
    } else {
      this.targetHandParallax.set(
        THREE.MathUtils.clamp(nx, -1, 1),
        THREE.MathUtils.clamp(ny, -1, 1),
      );
    }
  }

  public updateConfig(nextConfig: StarExperienceConfig) {
    const densityChanged = nextConfig.density !== this.config.density;
    this.config = nextConfig;

    this.particleMaterial.uniforms.uPrimaryColor.value.set(nextConfig.primaryColor);
    this.particleMaterial.uniforms.uAccentColor.value.set(nextConfig.accentColor);
    this.particleMaterial.uniforms.uBaseSize.value = nextConfig.particleSize;
    this.lineMaterial.uniforms.uLineColor.value.set(nextConfig.lineColor);

    if (densityChanged) {
      this.computeSphereTargets();
      this.particleGeometry.setDrawRange(0, Math.min(nextConfig.density, MAX_PARTICLES));
    }
  }

  private handleResize() {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    const pixelRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pixelRatio);
    this.particleMaterial.uniforms.uPixelRatio.value = pixelRatio;
    this.lineMaterial.uniforms.uResolution.value.set(width, height);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;

    const rawDelta = Math.min(this.clock.getDelta(), 0.05);
    const speed = this.config.animationSpeed;
    const dt = rawDelta * speed;
    this.elapsed += dt;

    this.particleMaterial.uniforms.uTime.value = this.elapsed;

    // Smooth hand parallax
    this.handParallax.x = THREE.MathUtils.damp(this.handParallax.x, this.targetHandParallax.x, 4.5, rawDelta);
    this.handParallax.y = THREE.MathUtils.damp(this.handParallax.y, this.targetHandParallax.y, 4.5, rawDelta);

    // Group rotation choreography
    if (this.state === 'sphere') {
      this.cosmicGroup.rotation.y += dt * 0.11;
      this.cosmicGroup.rotation.x = THREE.MathUtils.damp(
        this.cosmicGroup.rotation.x,
        0.16 + this.handParallax.y * 0.18,
        3.0,
        rawDelta,
      );
      this.cosmicGroup.rotation.z = THREE.MathUtils.damp(
        this.cosmicGroup.rotation.z,
        -0.08 + this.handParallax.x * 0.12,
        3.0,
        rawDelta,
      );
    } else if (this.state === 'constellation') {
      const currentY = ((this.cosmicGroup.rotation.y % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      this.cosmicGroup.rotation.y = THREE.MathUtils.damp(
        currentY,
        this.handParallax.x * 0.2,
        3.6,
        rawDelta,
      );
      this.cosmicGroup.rotation.x = THREE.MathUtils.damp(
        this.cosmicGroup.rotation.x,
        this.handParallax.y * 0.15,
        3.6,
        rawDelta,
      );
      this.cosmicGroup.rotation.z = THREE.MathUtils.damp(this.cosmicGroup.rotation.z, 0, 3.6, rawDelta);
    } else {
      this.cosmicGroup.rotation.y += dt * 0.02;
      this.cosmicGroup.rotation.x = THREE.MathUtils.damp(
        this.cosmicGroup.rotation.x,
        this.handParallax.y * 0.22,
        2.5,
        rawDelta,
      );
      this.cosmicGroup.rotation.z = THREE.MathUtils.damp(
        this.cosmicGroup.rotation.z,
        this.handParallax.x * 0.14,
        2.5,
        rawDelta,
      );
    }

    // Smooth camera recentering when entering constellation unless user drags OrbitControls
    if (this.resetCameraRequested && !this.userDragging) {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, 0, 3.5, rawDelta);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 0.1, 3.5, rawDelta);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, 12.6, 3.5, rawDelta);
      if (this.camera.position.distanceTo(new THREE.Vector3(0, 0.1, 12.6)) < 0.05) {
        this.resetCameraRequested = false;
      }
    }

    const targets =
      this.state === 'sphere'
        ? this.sphereTargets
        : this.state === 'starfield'
          ? this.starfieldTargets
          : this.constellationTargets;

    const count = Math.min(this.config.density, MAX_PARTICLES);
    const stiffnessBase = this.state === 'starfield' ? 14.0 : 18.0;
    const damping = this.state === 'starfield' ? 5.2 : 6.4;

    const activeStarCount = Math.max(
      1,
      Math.min(this.activeConstellation.stars.length, MAX_ANCHOR_STARS),
    );
    let anchorErrorSum = 0;

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const seed = this.particleSeeds[i];

      let tx = targets[idx];
      let ty = targets[idx + 1];
      let tz = targets[idx + 2];

      if (this.state === 'starfield') {
        tx += Math.sin(this.elapsed * 0.35 + seed * 12.0) * 0.22;
        ty += Math.cos(this.elapsed * 0.28 + seed * 9.0) * 0.18;
      } else if (this.state === 'sphere' && i >= activeStarCount) {
        const breath = Math.sin(this.elapsed * 0.7 + seed * 10.0) * 0.04;
        tx *= 1 + breath * 0.25;
        ty *= 1 + breath * 0.25;
        tz *= 1 + breath * 0.25;
      }

      const px = this.currentPositions[idx];
      const py = this.currentPositions[idx + 1];
      const pz = this.currentPositions[idx + 2];

      const dx = tx - px;
      const dy = ty - py;
      const dz = tz - pz;

      if (i < activeStarCount) {
        anchorErrorSum += Math.sqrt(dx * dx + dy * dy + dz * dz);
      }

      const k =
        (i < activeStarCount ? stiffnessBase * 1.25 : stiffnessBase * (0.72 + seed * 0.56)) * speed;
      const d = damping * Math.sqrt(Math.max(speed, 0.35));

      const ax = dx * k - this.velocities[idx] * d;
      const ay = dy * k - this.velocities[idx + 1] * d;
      const az = dz * k - this.velocities[idx + 2] * d;

      const stepDt = Math.min(rawDelta, 0.04);
      this.velocities[idx] += ax * stepDt;
      this.velocities[idx + 1] += ay * stepDt;
      this.velocities[idx + 2] += az * stepDt;

      this.currentPositions[idx] = px + this.velocities[idx] * stepDt;
      this.currentPositions[idx + 1] = py + this.velocities[idx + 1] * stepDt;
      this.currentPositions[idx + 2] = pz + this.velocities[idx + 2] * stepDt;
    }

    (this.particleGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    const avgAnchorError = anchorErrorSum / activeStarCount;
    const starsArrived = this.state === 'constellation' && avgAnchorError < 0.34;

    this.constellationBoost = THREE.MathUtils.damp(
      this.constellationBoost,
      this.state === 'constellation' ? 1.0 : 0.0,
      this.state === 'constellation' ? 3.2 : 6.0,
      rawDelta,
    );
    this.particleMaterial.uniforms.uConstellationBoost.value = this.constellationBoost;

    if (this.state === 'constellation') {
      if (starsArrived) {
        this.lineOpacity = THREE.MathUtils.damp(this.lineOpacity, 1.0, 4.5, rawDelta);
        this.lineReveal = Math.min(1.0, this.lineReveal + rawDelta * 0.58 * Math.max(speed, 0.4));
      } else {
        this.lineOpacity = THREE.MathUtils.damp(this.lineOpacity, 0.0, 8.0, rawDelta);
      }
    } else {
      this.lineOpacity = THREE.MathUtils.damp(this.lineOpacity, 0.0, 9.0, rawDelta);
      if (this.lineOpacity < 0.02) {
        this.lineReveal = 0;
      }
    }

    this.lineMaterial.uniforms.uReveal.value = this.lineReveal;
    this.lineMaterial.uniforms.uOpacity.value = this.lineOpacity;

    const revealedNow = this.state === 'constellation' && starsArrived && this.lineReveal > 0.2;
    if (revealedNow !== this.lastRevealedFlag) {
      this.lastRevealedFlag = revealedNow;
      this.callbacks.onConstellationRevealed?.(revealedNow);
    }

    // Update brightest star circular highlight overlay in screen space
    if (this.brightestOverlayEl) {
      if (revealedNow) {
        const bBase = this.brightestStarIndex * 3;
        _projVec.set(
          this.currentPositions[bBase],
          this.currentPositions[bBase + 1],
          this.currentPositions[bBase + 2],
        );
        this.cosmicGroup.updateMatrixWorld();
        _projVec.applyMatrix4(this.cosmicGroup.matrixWorld);
        _projVec.project(this.camera);

        if (_projVec.z < 1.0) {
          const w = this.container.clientWidth || window.innerWidth;
          const h = this.container.clientHeight || window.innerHeight;
          const sx = (_projVec.x * 0.5 + 0.5) * w;
          const sy = (-_projVec.y * 0.5 + 0.5) * h;
          this.brightestOverlayEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
          this.brightestOverlayEl.style.opacity = '1';
        } else {
          this.brightestOverlayEl.style.opacity = '0';
        }
      } else {
        this.brightestOverlayEl.style.opacity = '0';
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.particleGeometry.dispose();
    this.particleMaterial.dispose();
    this.lineGeometry.dispose();
    this.lineMaterial.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
