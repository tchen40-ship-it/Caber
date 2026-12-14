import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FilesetResolver,
  GestureRecognizer,
  NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import { GestureName, HandTrackingState, ParticleState } from '../types/stars';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

const DWELL_FRAMES_REQUIRED = 6;
const TRIGGER_COOLDOWN_MS = 1050;
const THUMB_RELEASE_FRAMES = 4;

interface UseHandGesturesOptions {
  currentState: ParticleState;
  onTriggerState: (nextState: ParticleState) => void;
  onThumbUp: () => void;
  onHandMove?: (nx: number | null, ny: number | null) => void;
}

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Geometric sanity fallback from 21 hand landmarks when canned score is borderline.
 */
function classifyGeometricGesture(landmarks: NormalizedLandmark[]): GestureName {
  if (landmarks.length < 21) return 'None';

  const wrist = landmarks[0];
  const palmScale = dist2D(wrist, landmarks[9]) || 0.1;

  // Check if index, middle, ring, pinky are extended vs curled
  const fingerTips = [8, 12, 16, 20];
  const fingerPips = [6, 10, 14, 18];

  let extendedCount = 0;
  let curledCount = 0;

  for (let i = 0; i < 4; i++) {
    const tipDist = dist2D(wrist, landmarks[fingerTips[i]]);
    const pipDist = dist2D(wrist, landmarks[fingerPips[i]]);
    if (tipDist > pipDist * 1.15 && tipDist > palmScale * 1.35) {
      extendedCount++;
    } else if (tipDist < pipDist * 1.05 || tipDist < palmScale * 1.15) {
      curledCount++;
    }
  }

  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const thumbMcp = landmarks[2];
  const indexMcp = landmarks[5];

  const thumbExtended =
    dist2D(thumbTip, indexMcp) > palmScale * 0.65 &&
    dist2D(wrist, thumbTip) > dist2D(wrist, thumbIp);
  const thumbPointingUp =
    thumbTip.y < thumbIp.y - 0.03 &&
    thumbTip.y < thumbMcp.y - 0.05 &&
    thumbTip.y < indexMcp.y - 0.04;

  if (extendedCount === 4 && thumbExtended) {
    return 'Open_Palm';
  }
  if (curledCount === 4 && thumbPointingUp && thumbExtended) {
    return 'Thumb_Up';
  }
  if (curledCount === 4 && !thumbPointingUp) {
    return 'Closed_Fist';
  }

  return 'None';
}

export function useHandGestures({
  currentState,
  onTriggerState,
  onThumbUp,
  onHandMove,
}: UseHandGesturesOptions) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const recognizerRef = useRef<GestureRecognizer | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const activeRef = useRef(false);

  // Refs for latest callbacks/state inside rAF loop
  const currentStateRef = useRef<ParticleState>(currentState);
  currentStateRef.current = currentState;
  const onTriggerRef = useRef(onTriggerState);
  onTriggerRef.current = onTriggerState;
  const onThumbUpRef = useRef(onThumbUp);
  onThumbUpRef.current = onThumbUp;
  const onHandMoveRef = useRef(onHandMove);
  onHandMoveRef.current = onHandMove;

  // Debounce & latch state
  const candidateGestureRef = useRef<GestureName>('None');
  const candidateCountRef = useRef<number>(0);
  const lastTriggerTimeRef = useRef<number>(0);
  const thumbUpLatchedRef = useRef<boolean>(false);
  const thumbReleaseCounterRef = useRef<number>(0);
  const lastVideoTimeRef = useRef<number>(-1);

  const [trackingState, setTrackingState] = useState<HandTrackingState>({
    isActive: false,
    isLoading: false,
    error: null,
    handDetected: false,
    rawGesture: 'None',
    confirmedGesture: 'None',
    confidence: 0,
    palmPosition: null,
  });

  const stopCamera = useCallback(() => {
    activeRef.current = false;
    cancelAnimationFrame(rafRef.current);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    candidateGestureRef.current = 'None';
    candidateCountRef.current = 0;
    thumbUpLatchedRef.current = false;
    onHandMoveRef.current?.(null, null);

    setTrackingState((prev) => ({
      ...prev,
      isActive: false,
      isLoading: false,
      handDetected: false,
      rawGesture: 'None',
      confirmedGesture: 'None',
      confidence: 0,
      palmPosition: null,
    }));
  }, []);

  const drawLandmarksOverlay = useCallback(
    (landmarks: NormalizedLandmark[] | null, gesture: GestureName) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!landmarks || landmarks.length === 0) return;

      const w = canvas.width;
      const h = canvas.height;
      const isHighlighted = gesture !== 'None';

      ctx.save();
      // Mirror horizontally to match mirrored webcam feed
      ctx.translate(w, 0);
      ctx.scale(-1, 1);

      ctx.strokeStyle = isHighlighted ? 'rgba(245, 196, 105, 0.85)' : 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1.5;

      for (const conn of GestureRecognizer.HAND_CONNECTIONS) {
        const start = landmarks[conn.start];
        const end = landmarks[conn.end];
        if (!start || !end) continue;
        ctx.beginPath();
        ctx.moveTo(start.x * w, start.y * h);
        ctx.lineTo(end.x * w, end.y * h);
        ctx.stroke();
      }

      ctx.fillStyle = isHighlighted ? '#F5C469' : '#FFFFFF';
      for (let i = 0; i < landmarks.length; i++) {
        const pt = landmarks[i];
        ctx.beginPath();
        ctx.arc(pt.x * w, pt.y * h, i === 9 ? 3.2 : 2.0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    },
    [],
  );

  const processFrame = useCallback(() => {
    if (!activeRef.current) return;

    const video = videoRef.current;
    const recognizer = recognizerRef.current;

    if (video && recognizer && video.readyState >= 2) {
      if (video.currentTime !== lastVideoTimeRef.current) {
        lastVideoTimeRef.current = video.currentTime;
        const now = performance.now();

        try {
          const result = recognizer.recognizeForVideo(video, now);
          const landmarks = result.landmarks?.[0] ?? null;
          const topCategory = result.gestures?.[0]?.[0];

          let detectedGesture: GestureName = 'None';
          let confidence = 0;

          if (landmarks) {
            if (
              topCategory &&
              topCategory.score >= 0.56 &&
              (topCategory.categoryName === 'Open_Palm' ||
                topCategory.categoryName === 'Closed_Fist' ||
                topCategory.categoryName === 'Thumb_Up')
            ) {
              detectedGesture = topCategory.categoryName as GestureName;
              confidence = topCategory.score;
            } else {
              const geometric = classifyGeometricGesture(landmarks);
              if (geometric !== 'None') {
                detectedGesture = geometric;
                confidence = 0.72;
              }
            }

            // Palm center landmark 9 for gentle 3D parallax (mirrored X)
            const palm = landmarks[9];
            const nx = (0.5 - palm.x) * 2;
            const ny = (palm.y - 0.5) * 2;
            onHandMoveRef.current?.(nx, ny);
            drawLandmarksOverlay(landmarks, detectedGesture);
          } else {
            onHandMoveRef.current?.(null, null);
            drawLandmarksOverlay(null, 'None');
          }

          // Edge-latch release for Thumb_Up so holding thumbs-up never flips repeatedly
          if (detectedGesture !== 'Thumb_Up') {
            thumbReleaseCounterRef.current += 1;
            if (thumbReleaseCounterRef.current >= THUMB_RELEASE_FRAMES) {
              thumbUpLatchedRef.current = false;
            }
          } else {
            thumbReleaseCounterRef.current = 0;
          }

          // Temporal dwell filter
          if (detectedGesture === candidateGestureRef.current && detectedGesture !== 'None') {
            candidateCountRef.current += 1;
          } else {
            candidateGestureRef.current = detectedGesture;
            candidateCountRef.current = detectedGesture === 'None' ? 0 : 1;
          }

          let confirmedGesture: GestureName = 'None';
          if (
            candidateGestureRef.current !== 'None' &&
            candidateCountRef.current >= DWELL_FRAMES_REQUIRED
          ) {
            confirmedGesture = candidateGestureRef.current;

            const elapsedSinceTrigger = now - lastTriggerTimeRef.current;
            if (elapsedSinceTrigger >= TRIGGER_COOLDOWN_MS) {
              const current = currentStateRef.current;

              if (confirmedGesture === 'Open_Palm' && current !== 'starfield') {
                lastTriggerTimeRef.current = now;
                onTriggerRef.current('starfield');
              } else if (confirmedGesture === 'Closed_Fist' && current !== 'constellation') {
                lastTriggerTimeRef.current = now;
                onTriggerRef.current('constellation');
              } else if (confirmedGesture === 'Thumb_Up' && !thumbUpLatchedRef.current) {
                thumbUpLatchedRef.current = true;
                lastTriggerTimeRef.current = now;
                onThumbUpRef.current();
              }
            }
          }

          setTrackingState((prev) => ({
            ...prev,
            handDetected: Boolean(landmarks),
            rawGesture: detectedGesture,
            confirmedGesture,
            confidence,
            palmPosition: landmarks ? { x: landmarks[9].x, y: landmarks[9].y } : null,
          }));
        } catch {
          // Skip transient frame inference errors
        }
      }
    }

    rafRef.current = requestAnimationFrame(processFrame);
  }, [drawLandmarksOverlay]);

  const startCamera = useCallback(async () => {
    if (activeRef.current) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      setTrackingState((prev) => ({
        ...prev,
        error: 'Camera access is not supported in this browser.',
      }));
      return;
    }

    setTrackingState((prev) => ({
      ...prev,
      isLoading: true,
      error: null,
    }));

    try {
      // Request webcam stream first
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      // Initialize MediaPipe GestureRecognizer once
      if (!recognizerRef.current) {
        let vision: { wasmLoaderPath: string; wasmBinaryPath: string };
        try {
          const [jsRes, wasmRes] = await Promise.all([
            fetch('/mediapipe/wasm/vision_wasm_internal.js', { credentials: 'same-origin' }),
            fetch('/mediapipe/wasm/vision_wasm_internal.wasm', { credentials: 'same-origin' }),
          ]);
          if (!jsRes.ok || !wasmRes.ok) {
            throw new Error('Local MediaPipe WASM unavailable');
          }
          const jsText = await jsRes.text();
          if (jsText.trimStart().startsWith('<')) {
            throw new Error('Received HTML instead of WASM loader script');
          }
          const wasmBuf = await wasmRes.arrayBuffer();
          vision = {
            wasmLoaderPath: URL.createObjectURL(new Blob([jsText], { type: 'text/javascript' })),
            wasmBinaryPath: URL.createObjectURL(new Blob([wasmBuf], { type: 'application/wasm' })),
          };
        } catch {
          vision = await FilesetResolver.forVisionTasks(
            'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm',
          );
        }

        try {
          recognizerRef.current = await GestureRecognizer.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: MODEL_URL,
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.55,
          });
        } catch {
          // Fallback to CPU delegate if GPU delegate is unavailable
          recognizerRef.current = await GestureRecognizer.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: MODEL_URL,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.55,
            minTrackingConfidence: 0.55,
          });
        }
      }

      activeRef.current = true;
      lastVideoTimeRef.current = -1;
      setTrackingState((prev) => ({
        ...prev,
        isActive: true,
        isLoading: false,
        error: null,
      }));
      rafRef.current = requestAnimationFrame(processFrame);
    } catch (err) {
      stopCamera();
      const message =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Camera permission denied. Use mouse controls below.'
          : 'Unable to start webcam hand tracking. Use mouse controls below.';
      setTrackingState((prev) => ({
        ...prev,
        isActive: false,
        isLoading: false,
        error: message,
      }));
    }
  }, [processFrame, stopCamera]);

  const toggleCamera = useCallback(() => {
    if (activeRef.current || trackingState.isActive) {
      stopCamera();
    } else {
      void startCamera();
    }
  }, [startCamera, stopCamera, trackingState.isActive]);

  useEffect(() => {
    return () => {
      stopCamera();
      recognizerRef.current?.close();
      recognizerRef.current = null;
    };
  }, [stopCamera]);

  return {
    videoRef,
    overlayCanvasRef,
    trackingState,
    startCamera,
    stopCamera,
    toggleCamera,
  };
}
