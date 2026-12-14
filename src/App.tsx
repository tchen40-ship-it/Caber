import { useCallback, useEffect, useRef, useState } from 'react';
import { SpaceAudioEngine } from './audio/SpaceAudioEngine';
import {
  CONSTELLATION_ORDER,
  DEFAULT_CONFIG,
  DEFAULT_CONSTELLATIONS,
  cloneConstellations,
} from './data/constellations';
import { MinimalHud } from './components/MinimalHud';
import { useHandGestures } from './hooks/useHandGestures';
import { StarExperience } from './three/StarExperience';
import {
  ConstellationData,
  ConstellationId,
  ParticleState,
  StarExperienceConfig,
} from './types/stars';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const experienceRef = useRef<StarExperience | null>(null);
  const brightestOverlayRef = useRef<HTMLDivElement | null>(null);
  const audioEngineRef = useRef<SpaceAudioEngine | null>(null);
  const prevRevealedRef = useRef(false);

  const [particleState, setParticleState] = useState<ParticleState>('sphere');
  const particleStateRef = useRef<ParticleState>('sphere');
  particleStateRef.current = particleState;
  const [activeConstellationId, setActiveConstellationId] =
    useState<ConstellationId>('orion');
  const [constellations, setConstellations] = useState<
    Record<ConstellationId, ConstellationData>
  >(() => cloneConstellations(DEFAULT_CONSTELLATIONS));
  const [constellationRevealed, setConstellationRevealed] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [config, setConfig] = useState<StarExperienceConfig>(() => ({
    ...DEFAULT_CONFIG,
  }));

  const [audioMuted, setAudioMuted] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.55);
  const audioVolumeRef = useRef(0.55);
  audioVolumeRef.current = audioVolume;

  const handleToggleAudioMute = useCallback(() => {
    const engine = audioEngineRef.current;
    if (audioVolumeRef.current === 0) {
      const restored = 0.55;
      setAudioVolume(restored);
      setAudioMuted(false);
      if (engine) {
        engine.setVolume(restored);
        engine.setMuted(false);
        if (!engine.isUnlocked()) {
          void engine.unlockAndStart();
        }
      }
      return;
    }

    setAudioMuted((prev) => {
      const next = !prev;
      if (engine) {
        engine.setMuted(next);
        if (!engine.isUnlocked()) {
          void engine.unlockAndStart();
        }
      }
      return next;
    });
  }, []);

  const handleChangeAudioVolume = useCallback((nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setAudioVolume(clamped);
    const engine = audioEngineRef.current;
    if (engine) {
      engine.setVolume(clamped);
      if (!engine.isUnlocked() && clamped > 0) {
        void engine.unlockAndStart();
      }
    }
  }, []);

  const handleSelectState = useCallback((nextState: ParticleState) => {
    const prevState = particleStateRef.current;
    setParticleState(nextState);
    if (nextState !== 'constellation') {
      prevRevealedRef.current = false;
      setConstellationRevealed(false);
    }
    experienceRef.current?.setState(nextState);

    if (prevState !== nextState) {
      if (nextState === 'starfield') {
        audioEngineRef.current?.playScatter();
      } else if (nextState === 'constellation') {
        audioEngineRef.current?.playGather();
      } else if (nextState === 'sphere') {
        audioEngineRef.current?.playTransition();
      }
    }
  }, []);

  const handleSelectConstellation = useCallback((id: ConstellationId) => {
    const prevState = particleStateRef.current;
    setActiveConstellationId(id);
    prevRevealedRef.current = false;
    setConstellationRevealed(false);
    setParticleState('constellation');
    experienceRef.current?.setState('constellation');

    if (prevState === 'constellation') {
      audioEngineRef.current?.playTransition();
    } else {
      audioEngineRef.current?.playGather();
    }
  }, []);

  // Thumbs up switches from Sphere/Starfield into active constellation,
  // then cycles smoothly through all 6 constellations before returning to Sphere.
  const handleThumbUp = useCallback(() => {
    audioEngineRef.current?.playTransition();

    if (particleState !== 'constellation') {
      prevRevealedRef.current = false;
      setConstellationRevealed(false);
      setParticleState('constellation');
      experienceRef.current?.setState('constellation');
      return;
    }

    const currentIdx = CONSTELLATION_ORDER.indexOf(activeConstellationId);
    if (currentIdx === CONSTELLATION_ORDER.length - 1) {
      setActiveConstellationId(CONSTELLATION_ORDER[0]);
      prevRevealedRef.current = false;
      setConstellationRevealed(false);
      setParticleState('sphere');
      experienceRef.current?.setState('sphere');
    } else {
      const nextId = CONSTELLATION_ORDER[currentIdx + 1];
      setActiveConstellationId(nextId);
      prevRevealedRef.current = false;
      setConstellationRevealed(false);
    }
  }, [activeConstellationId, particleState]);

  const handleHandMove = useCallback((nx: number | null, ny: number | null) => {
    experienceRef.current?.setHandParallax(nx, ny);
  }, []);

  const { videoRef, overlayCanvasRef, trackingState, toggleCamera } =
    useHandGestures({
      currentState: particleState,
      onTriggerState: handleSelectState,
      onThumbUp: handleThumbUp,
      onHandMove: handleHandMove,
    });

  // Initialize ambient space audio engine & start after the user's first click
  useEffect(() => {
    const engine = new SpaceAudioEngine(audioVolume, audioMuted);
    audioEngineRef.current = engine;

    const handleFirstClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-audio-toggle]')) {
        window.removeEventListener('click', handleFirstClick, true);
        return;
      }
      void engine.unlockAndStart();
      window.removeEventListener('click', handleFirstClick, true);
    };

    window.addEventListener('click', handleFirstClick, true);

    return () => {
      window.removeEventListener('click', handleFirstClick, true);
      engine.dispose();
      audioEngineRef.current = null;
    };
    // Mount once; mute & volume updates sync via dedicated handlers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initialize Three.js WebGL experience once inside dedicated ref container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const experience = new StarExperience(
      mount,
      config,
      constellations[activeConstellationId],
      {
        onConstellationRevealed: (revealed) => {
          if (revealed && !prevRevealedRef.current) {
            audioEngineRef.current?.playConstellationReveal();
          }
          prevRevealedRef.current = revealed;
          setConstellationRevealed(revealed);
        },
        onContextLost: (lost) => setContextLost(lost),
      },
    );
    experienceRef.current = experience;
    experience.setBrightestOverlayElement(brightestOverlayRef.current);

    return () => {
      experience.setBrightestOverlayElement(null);
      experience.dispose();
      experienceRef.current = null;
    };
    // Mount once; config & constellation updates flow through dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push customization updates cleanly without tearing down WebGL
  useEffect(() => {
    experienceRef.current?.updateConfig(config);
  }, [config]);

  // Push active constellation pattern & coordinate edits smoothly
  useEffect(() => {
    experienceRef.current?.setConstellation(constellations[activeConstellationId]);
  }, [activeConstellationId, constellations]);

  // Keyboard accessibility & quick switching fallback
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (e.key === '1') handleSelectState('sphere');
      else if (e.key === '2') handleSelectState('starfield');
      else if (e.key === '3') handleSelectState('constellation');
      else if (e.key === 'ArrowRight') {
        const idx = CONSTELLATION_ORDER.indexOf(activeConstellationId);
        handleSelectConstellation(
          CONSTELLATION_ORDER[(idx + 1) % CONSTELLATION_ORDER.length],
        );
      } else if (e.key === 'ArrowLeft') {
        const idx = CONSTELLATION_ORDER.indexOf(activeConstellationId);
        handleSelectConstellation(
          CONSTELLATION_ORDER[
            (idx - 1 + CONSTELLATION_ORDER.length) % CONSTELLATION_ORDER.length
          ],
        );
      } else if (e.code === 'Space') {
        e.preventDefault();
        handleThumbUp();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeConstellationId,
    handleSelectConstellation,
    handleSelectState,
    handleThumbUp,
  ]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-black">
      {/* Dedicated Three.js Canvas Mount */}
      <div
        ref={canvasMountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Interactive 3D star particle canvas"
      />

      {contextLost && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/95 text-center p-6">
          <p className="text-sm text-white/75">
            Graphics context interrupted. Restoring starfield...
          </p>
        </div>
      )}

      {/* Minimal Floating HUD */}
      <MinimalHud
        particleState={particleState}
        onSelectState={handleSelectState}
        activeConstellationId={activeConstellationId}
        onSelectConstellation={handleSelectConstellation}
        constellations={constellations}
        onChangeConstellations={setConstellations}
        constellationRevealed={constellationRevealed}
        config={config}
        onChangeConfig={setConfig}
        trackingState={trackingState}
        onToggleCamera={toggleCamera}
        videoRef={videoRef}
        overlayCanvasRef={overlayCanvasRef}
        brightestOverlayRef={brightestOverlayRef}
        audioMuted={audioMuted}
        audioVolume={audioVolume}
        onToggleAudioMute={handleToggleAudioMute}
        onChangeAudioVolume={handleChangeAudioVolume}
      />
    </main>
  );
}
