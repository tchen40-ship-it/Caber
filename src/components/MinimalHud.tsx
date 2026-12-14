import React, { useEffect, useState } from 'react';
import {
  Camera,
  CameraOff,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CONSTELLATION_ORDER,
  DEFAULT_CONFIG,
  DEFAULT_CONSTELLATIONS,
  SPECTRAL_LEGEND_ITEMS,
  cloneConstellations,
} from '../data/constellations';
import {
  ConstellationData,
  ConstellationId,
  GestureName,
  HandTrackingState,
  ParticleState,
  StarExperienceConfig,
} from '../types/stars';

interface MinimalHudProps {
  particleState: ParticleState;
  onSelectState: (state: ParticleState) => void;
  activeConstellationId: ConstellationId;
  onSelectConstellation: (id: ConstellationId) => void;
  constellations: Record<ConstellationId, ConstellationData>;
  onChangeConstellations: (next: Record<ConstellationId, ConstellationData>) => void;
  constellationRevealed: boolean;
  config: StarExperienceConfig;
  onChangeConfig: (next: StarExperienceConfig) => void;
  trackingState: HandTrackingState;
  onToggleCamera: () => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  overlayCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  brightestOverlayRef: React.RefObject<HTMLDivElement | null>;
  audioMuted: boolean;
  audioVolume: number;
  onToggleAudioMute: () => void;
  onChangeAudioVolume: (volume: number) => void;
}

function formatGestureLabel(
  gesture: GestureName,
  handDetected: boolean,
  constellationName: string,
): string {
  if (!handDetected) return 'Show hand to camera';
  switch (gesture) {
    case 'Open_Palm':
      return 'Open Palm · Starfield';
    case 'Closed_Fist':
      return `Closed Fist · ${constellationName}`;
    case 'Thumb_Up':
      return 'Thumbs Up · Switch';
    default:
      return 'Hand detected';
  }
}

export const MinimalHud: React.FC<MinimalHudProps> = ({
  particleState,
  onSelectState,
  activeConstellationId,
  onSelectConstellation,
  constellations,
  onChangeConstellations,
  constellationRevealed,
  config,
  onChangeConfig,
  trackingState,
  onToggleCamera,
  videoRef,
  overlayCanvasRef,
  brightestOverlayRef,
  audioMuted,
  audioVolume,
  onToggleAudioMute,
  onChangeAudioVolume,
}) => {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);

  const activeConstellation = constellations[activeConstellationId];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setCustomizeOpen(false);
        setHudHidden((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const updateStarCoord = (starIndex: number, axis: 0 | 1 | 2, rawValue: string) => {
    const parsed = parseFloat(rawValue);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.max(-10, Math.min(10, parsed));

    const nextStars = activeConstellation.stars.map((star, idx) => {
      if (idx !== starIndex) return star;
      const nextPos: [number, number, number] = [...star.position];
      nextPos[axis] = clamped;
      return { ...star, position: nextPos };
    });

    onChangeConstellations({
      ...constellations,
      [activeConstellationId]: {
        ...activeConstellation,
        stars: nextStars,
      },
    });
  };

  const resetDefaults = () => {
    onChangeConfig({ ...DEFAULT_CONFIG });
    onChangeConstellations(cloneConstellations(DEFAULT_CONSTELLATIONS));
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-5 sm:p-7">
      {/* Top Row: Minimal Title & Top-Right Audio Controls */}
      <header className="flex items-start justify-between gap-4">
        <div
          className={`transition-opacity duration-500 ${
            hudHidden ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <h1 className="font-celestial text-xl sm:text-2xl font-medium tracking-[0.06em] text-white/90">
            Connecting the Stars
          </h1>
          <p className="mt-0.5 text-xs text-white/45">
            Drag to orbit · Scroll to zoom
          </p>
        </div>

        <div
          className={`pointer-events-auto flex items-center gap-2 transition-opacity duration-500 ${
            hudHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={audioMuted ? 0 : audioVolume}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              if (audioMuted && val > 0) {
                onToggleAudioMute();
              }
              onChangeAudioVolume(val);
            }}
            aria-label="Audio volume"
            className="star-slider w-14 sm:w-20 cursor-pointer"
          />
          <button
            type="button"
            data-audio-toggle
            onClick={onToggleAudioMute}
            aria-label={audioMuted ? 'Turn sound on' : 'Turn sound off'}
            title={audioMuted ? 'Turn sound on' : 'Turn sound off'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-white/65 hover:text-white transition-colors cursor-pointer"
          >
            {audioMuted || audioVolume === 0 ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {/* Brightest Star Circular Outline & Name Label */}
      <div
        ref={brightestOverlayRef}
        aria-hidden={!constellationRevealed}
        style={{ opacity: 0 }}
        className="pointer-events-none fixed left-0 top-0 z-10 transition-opacity duration-300"
      >
        <div className="relative -translate-x-1/2 -translate-y-1/2">
          <span className="block h-8 w-8 rounded-full border border-white/75" />
          <span className="absolute left-full top-1/2 ml-2 -translate-y-1/2 whitespace-nowrap text-[11px] font-medium tracking-[0.06em] text-white/90">
            {activeConstellation.astronomicalInfo.brightestStarName}
          </span>
        </div>
      </div>

      {/* Constellation Name, Area & Brightest Star Reveal */}
      <div
        aria-live="polite"
        className={`pointer-events-none fixed inset-x-0 top-12 sm:top-14 flex flex-col items-center px-6 text-center transition-all duration-700 ease-out ${
          particleState === 'constellation' && constellationRevealed
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 -translate-y-2'
        }`}
      >
        <h2 className="font-celestial text-3xl sm:text-5xl font-medium tracking-[0.34em] text-[#F7E8C8] pl-[0.34em]">
          {activeConstellation.displayName}
        </h2>
        <p className="font-tabular mt-1.5 text-xs tracking-[0.12em] text-white/65">
          Area: {activeConstellation.astronomicalInfo.areaSqDeg.toFixed(2)} sq. deg.
          <span className="mx-2 text-white/30" aria-hidden="true">·</span>
          Brightest Star: {activeConstellation.astronomicalInfo.brightestStarName} (
          {activeConstellation.astronomicalInfo.brightestStarMagnitude.toFixed(2)} mag)
        </p>
      </div>

      {/* Bottom Area: Customization Panel, Constellation Selector & Dock */}
      <div className="relative flex flex-col items-center">
        {/* Camera Error Notice */}
        {trackingState.error && !hudHidden && (
          <div className="pointer-events-auto mb-3 rounded-lg border border-white/12 bg-[#0b0b0f]/95 px-3.5 py-2 text-xs text-amber-200/90">
            {trackingState.error}
          </div>
        )}

        {/* Expandable Customization Drawer */}
        {customizeOpen && !hudHidden && (
          <section
            aria-label="Particle and constellation customization"
            className="pointer-events-auto mb-3 w-full max-w-[680px] max-h-[54vh] overflow-y-auto rounded-xl border border-white/12 bg-[#08080c]/95 p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-sm font-medium text-white/90">
                Customize Cosmos
              </h3>
              <button
                type="button"
                onClick={resetDefaults}
                className="inline-flex items-center gap-1.5 text-xs text-white/55 hover:text-[#F5C469] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Defaults
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
              {/* Colors */}
              <div className="space-y-3">
                <span className="block text-xs font-medium text-white/60">
                  Starlight &amp; Line Colors
                </span>
                <div className="grid grid-cols-3 gap-2.5">
                  <label className="flex flex-col gap-1.5 text-xs text-white/70">
                    <span>Primary</span>
                    <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/70 px-2 py-1.5">
                      <input
                        type="color"
                        value={config.primaryColor}
                        onChange={(e) =>
                          onChangeConfig({ ...config, primaryColor: e.target.value })
                        }
                        className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                        aria-label="Primary star color"
                      />
                      <span className="font-tabular text-[11px] text-white/60 uppercase">
                        {config.primaryColor}
                      </span>
                    </div>
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs text-white/70">
                    <span>Golden</span>
                    <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/70 px-2 py-1.5">
                      <input
                        type="color"
                        value={config.accentColor}
                        onChange={(e) =>
                          onChangeConfig({ ...config, accentColor: e.target.value })
                        }
                        className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                        aria-label="Warm golden star color"
                      />
                      <span className="font-tabular text-[11px] text-white/60 uppercase">
                        {config.accentColor}
                      </span>
                    </div>
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs text-white/70">
                    <span>Lines</span>
                    <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/70 px-2 py-1.5">
                      <input
                        type="color"
                        value={config.lineColor}
                        onChange={(e) =>
                          onChangeConfig({ ...config, lineColor: e.target.value })
                        }
                        className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                        aria-label="Constellation line color"
                      />
                      <span className="font-tabular text-[11px] text-white/60 uppercase">
                        {config.lineColor}
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              {/* Sliders: Size, Density, Animation Speed */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="star-size-slider" className="text-white/70">
                    Particle Size
                  </label>
                  <span className="font-tabular text-white/55">
                    {config.particleSize.toFixed(2)}x
                  </span>
                </div>
                <input
                  id="star-size-slider"
                  type="range"
                  min={0.5}
                  max={2.4}
                  step={0.05}
                  value={config.particleSize}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      particleSize: parseFloat(e.target.value),
                    })
                  }
                  className="star-slider w-full"
                />

                <div className="flex items-center justify-between text-xs pt-1">
                  <label htmlFor="star-density-slider" className="text-white/70">
                    Star Density
                  </label>
                  <span className="font-tabular text-white/55">
                    {config.density.toLocaleString()}
                  </span>
                </div>
                <input
                  id="star-density-slider"
                  type="range"
                  min={1200}
                  max={8000}
                  step={200}
                  value={config.density}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      density: parseInt(e.target.value, 10),
                    })
                  }
                  className="star-slider w-full"
                />

                <div className="flex items-center justify-between text-xs pt-1">
                  <label htmlFor="anim-speed-slider" className="text-white/70">
                    Animation Speed
                  </label>
                  <span className="font-tabular text-white/55">
                    {config.animationSpeed.toFixed(2)}x
                  </span>
                </div>
                <input
                  id="anim-speed-slider"
                  type="range"
                  min={0.25}
                  max={2.4}
                  step={0.05}
                  value={config.animationSpeed}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      animationSpeed: parseFloat(e.target.value),
                    })
                  }
                  className="star-slider w-full"
                />
              </div>
            </div>

            {/* Active Constellation Coordinates Editor */}
            <div className="mt-5 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-medium text-white/60">
                  {activeConstellation.name} Star Coordinates (X, Y, Z)
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {activeConstellation.stars.map((star, idx) => (
                  <div
                    key={star.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-black/60 px-2.5 py-1.5"
                  >
                    <span className="text-xs text-white/80 truncate min-w-[78px]">
                      {star.name}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {([0, 1, 2] as const).map((axis) => (
                        <input
                          key={axis}
                          type="number"
                          step={0.1}
                          min={-10}
                          max={10}
                          value={star.position[axis]}
                          onChange={(e) => updateStarCoord(idx, axis, e.target.value)}
                          aria-label={`${star.name} ${['X', 'Y', 'Z'][axis]} coordinate`}
                          className="font-tabular w-13 rounded border border-white/10 bg-[#0d0d12] px-1.5 py-0.5 text-right text-[11px] text-white/85 focus:border-[#F5C469] focus:outline-none"
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Discreet Gesture Legend when Hand Tracking is Active */}
        {trackingState.isActive && !hudHidden && (
          <div className="mb-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-white/55">
            <span>Open Palm · Scatter</span>
            <span aria-hidden="true">·</span>
            <span>Closed Fist · Gather</span>
            <span aria-hidden="true">·</span>
            <span>Thumbs Up · Switch Constellations</span>
          </div>
        )}

        {/* Six Selectable Constellations Strip */}
        {!hudHidden && (
          <nav
            aria-label="Select constellation"
            className="pointer-events-auto mb-2 flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-white/10 bg-[#08080c]/88 px-1.5 py-1"
          >
            {CONSTELLATION_ORDER.map((id) => {
              const item = constellations[id];
              const isSelected =
                activeConstellationId === id && particleState === 'constellation';
              const isPrimed =
                activeConstellationId === id && particleState !== 'constellation';

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectConstellation(id)}
                  className={`rounded-md px-2.5 py-1 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-[#F5C469]/20 text-[#F7DFAA] font-medium'
                      : isPrimed
                        ? 'text-white/85 underline decoration-[#F5C469]/50 underline-offset-4'
                        : 'text-white/55 hover:text-white/90'
                  }`}
                >
                  {item.name}
                </button>
              );
            })}
          </nav>
        )}

        {/* Unified Bottom Dock */}
        {!hudHidden ? (
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-xl border border-white/12 bg-[#09090d]/92 px-2.5 py-2 shadow-2xl">
            {/* Mouse Fallback Mode Switcher */}
            <div
              role="group"
              aria-label="Particle formation state"
              className="flex items-center gap-1 rounded-lg bg-black/60 p-1"
            >
              {(
                [
                  { id: 'sphere', label: 'Sphere' },
                  { id: 'starfield', label: 'Starfield' },
                  { id: 'constellation', label: activeConstellation.name },
                ] as const
              ).map((item) => {
                const active = particleState === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectState(item.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#F5C469] text-black'
                        : 'text-white/70 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="h-5 w-px bg-white/10 hidden sm:block" aria-hidden="true" />

            {/* Webcam Hand Tracking Toggle */}
            <button
              type="button"
              onClick={onToggleCamera}
              disabled={trackingState.isLoading}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                trackingState.isActive
                  ? 'border-[#F5C469]/50 bg-[#F5C469]/12 text-[#F7DFAA]'
                  : 'border-white/10 bg-black/50 text-white/75 hover:border-white/25 hover:text-white'
              } disabled:opacity-50`}
            >
              {trackingState.isActive ? (
                <>
                  <CameraOff className="h-3.5 w-3.5" />
                  Stop Camera
                </>
              ) : (
                <>
                  <Camera className="h-3.5 w-3.5" />
                  {trackingState.isLoading ? 'Starting...' : 'Hand Tracking'}
                </>
              )}
            </button>

            {/* Customize Toggle */}
            <button
              type="button"
              onClick={() => setCustomizeOpen((prev) => !prev)}
              aria-expanded={customizeOpen}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                customizeOpen
                  ? 'border-white/30 bg-white/12 text-white'
                  : 'border-white/10 bg-black/50 text-white/75 hover:border-white/25 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Customize
            </button>

            {/* Collapse HUD */}
            <button
              type="button"
              onClick={() => {
                setCustomizeOpen(false);
                setHudHidden(true);
              }}
              aria-label="Hide controls"
              title="Hide controls (H)"
              className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-black/50 p-1.5 text-white/60 hover:border-white/25 hover:text-white transition-colors cursor-pointer"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setHudHidden(false)}
            aria-label="Show controls"
            title="Show controls (H)"
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#09090d]/85 px-3 py-1.5 text-xs text-white/65 hover:text-white transition-colors cursor-pointer"
          >
            <ChevronUp className="h-3.5 w-3.5" />
            Controls
          </button>
        )}
      </div>

      {/* Bottom-Left Legend: Apparent Magnitude & Stellar Color (only when constellation formed) */}
      <aside
        aria-label="Apparent magnitude and stellar color legend"
        aria-hidden={!(particleState === 'constellation' && constellationRevealed && !hudHidden)}
        className={`pointer-events-none fixed bottom-[9.5rem] left-5 sm:bottom-[7.75rem] sm:left-7 lg:bottom-7 lg:left-7 z-10 flex flex-col gap-5 text-[11px] leading-tight text-white/60 transition-opacity duration-500 ${
          particleState === 'constellation' && constellationRevealed && !hudHidden
            ? 'opacity-100'
            : 'opacity-0'
        }`}
      >
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] tracking-[0.06em] text-white/45">
            Apparent Magnitude
          </span>
          <div className="flex flex-col gap-1.5">
            <span className="inline-flex items-center gap-2">
              <span className="inline-flex w-3 items-center justify-center" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-white/90" />
              </span>
              <span>Bright</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="inline-flex w-3 items-center justify-center" aria-hidden="true">
                <span className="h-1.5 w-1.5 rounded-full bg-white/80" />
              </span>
              <span>Med</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="inline-flex w-3 items-center justify-center" aria-hidden="true">
                <span className="h-1 w-1 rounded-full bg-white/70" />
              </span>
              <span>Faint</span>
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] tracking-[0.06em] text-white/45">
            Stellar Color
          </span>
          <div className="flex flex-col gap-1.5">
            {SPECTRAL_LEGEND_ITEMS.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-2">
                <span className="inline-flex w-3 items-center justify-center" aria-hidden="true">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                </span>
                <span>{item.label}</span>
              </span>
            ))}
          </div>
        </div>
      </aside>

      {/* Discreet Corner Webcam + Hand Landmark Preview (Always mounted for stable videoRef) */}
      <div
        className={`fixed top-16 right-4 sm:top-auto sm:bottom-5 sm:right-5 overflow-hidden rounded-lg border border-white/15 bg-black shadow-2xl transition-opacity duration-300 ${
          trackingState.isActive
            ? 'pointer-events-auto h-[117px] w-[156px] opacity-100'
            : 'pointer-events-none h-0 w-0 opacity-0 border-0'
        }`}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          className="h-full w-full -scale-x-100 object-cover opacity-70"
        />
        <canvas
          ref={overlayCanvasRef}
          width={156}
          height={117}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        {trackingState.isActive && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-2 py-1 text-[10px] text-white/85 truncate">
            {formatGestureLabel(
              trackingState.rawGesture,
              trackingState.handDetected,
              activeConstellation.name,
            )}
          </div>
        )}
      </div>
    </div>
  );
};
