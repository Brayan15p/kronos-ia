/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { Play, Square, Eye, EyeOff, RotateCcw, Cpu, Activity, ScanFace } from 'lucide-react';
import CameraFeed from './CameraFeed';
import TherbligPanel from './TherbligPanel';
import EmotionEngine from './EmotionEngine';
import PostureAnalyzer from './PostureAnalyzer';
import ExpertComparison from './ExpertComparison';
import VirtualObjectSim from './VirtualObjectSim';
import VisionReport from './VisionReport';
import CalibrationPanel from './CalibrationPanel';
import AutoCyclePanel from './AutoCyclePanel';
import ExpertReviewPanel from './ExpertReviewPanel';
import { isOperationRecognitionEnabled } from '@/lib/operationRecognition';
import { isBrowserOpsEnabled } from '@/lib/browserOps/flag';

const OperationRecognitionPanel = React.lazy(() => import('./OperationRecognitionPanel'));
const BrowserOperationsPanel = React.lazy(() => import('./BrowserOperationsPanel'));
import { isWorsePosture, type ExpertReview } from './expertReview';
import { toast } from 'sonner';
import { CycleDetector, handsCentroid, type CycleDetectorState, type DetectedCycle, type Point } from '@/lib/cycleDetector';
import { frameFeature, type Feature, type FeatureFrame } from '@/lib/stepRecognition';
import {
  VisionResults, VirtualObjectType, TherbligEvent, TherbligType,
  EmotionState, PostureScore, HeadPose, EyeState, VisionSession,
  SessionSnapshot, ExpertTemplate, ClassifierConfig, DEFAULT_CLASSIFIER_CONFIG,
} from './types';
import { classifyTherbligContextual, calculateRULA, analyzeEmotionEnhanced, THERBLIG_INFO, ema } from './utils';

/** Minutos de trayectoria que se guardan para reconocer los pasos (15 min). */
const FEATURE_WINDOW_MS = 15 * 60 * 1000;
const SNAPSHOT_INTERVAL = 5000;
const CONFIG_STORAGE_KEY = 'kronos_vision_config_v2';
// v1 guardaba el rigor RULA en la escala anterior (por defecto 1.1), que ya no significa lo mismo.
const LEGACY_CONFIG_KEY  = 'kronos_vision_config_v1';
const FACE_ANALYSIS_KEY  = 'kronos_vision_face_v1';

const VisionAIDashboard: React.FC = () => {
  const [isActive,      setIsActive]      = useState(false);
  const [showSkeleton,  setShowSkeleton]  = useState(true);
  const [virtualObject, setVirtualObject] = useState<VirtualObjectType>('none');
  const [fps,           setFps]           = useState(0);

  // Live state (displayed in UI panels)
  const [currentLeftT,  setCurrentLeftT]  = useState<TherbligType | null>(null);
  const [currentRightT, setCurrentRightT] = useState<TherbligType | null>(null);
  const [currentEmotion,setCurrentEmotion]= useState<EmotionState | null>(null);
  const [currentPosture,setCurrentPosture]= useState<PostureScore | null>(null);
  const [currentHead,   setCurrentHead]   = useState<HeadPose | null>(null);
  const [currentEyes,   setCurrentEyes]   = useState<EyeState | null>(null);
  const [hasHand,       setHasHand]       = useState(false);

  // Session history
  const [therbligHistory, setTherbligHistory] = useState<TherbligEvent[]>([]);
  const [emotionHistory,  setEmotionHistory]  = useState<EmotionState[]>([]);
  const [sessionSeconds,  setSessionSeconds]  = useState(0);
  const [expertTemplate,  setExpertTemplate]  = useState<ExpertTemplate | null>(null);
  const [session, setSession] = useState<VisionSession>({ startTime: Date.now(), endTime: null, snapshots: [], therbligs: [] });
  // Revisión del experto (RULA/REBA corregidos) y peor postura de la sesión para revisarla.
  const [expertReview,    setExpertReview]    = useState<ExpertReview | null>(null);
  const [criticalPosture, setCriticalPosture] = useState<PostureScore | null>(null);
  const criticalPostureRef = useRef<PostureScore | null>(null);

  // Adjustable classifier config (read inside handleResults via ref to avoid stale closures).
  // Se restaura desde localStorage para que la calibración persista entre sesiones.
  const [classifierConfig, setClassifierConfig] = useState<ClassifierConfig>(() => {
    try {
      const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (raw) return { ...DEFAULT_CLASSIFIER_CONFIG, ...JSON.parse(raw) };
      // Calibración antigua: se conservan los umbrales y el rigor RULA vuelve al método publicado.
      const legacy = localStorage.getItem(LEGACY_CONFIG_KEY);
      if (!legacy) return DEFAULT_CLASSIFIER_CONFIG;
      const { rulaStrictness: _old, ...rest } = JSON.parse(legacy) as Partial<ClassifierConfig>;
      return { ...DEFAULT_CLASSIFIER_CONFIG, ...rest };
    } catch {
      return DEFAULT_CLASSIFIER_CONFIG;
    }
  });
  const configRef = useRef<ClassifierConfig>(classifierConfig);

  // Análisis facial (atención/fatiga): el rostro es un dato biométrico, así que se puede
  // apagar cuando el operario no lo haya autorizado. La preferencia persiste entre sesiones.
  const [faceAnalysis, setFaceAnalysis] = useState<boolean>(() => {
    try {
      return localStorage.getItem(FACE_ANALYSIS_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const faceAnalysisRef = useRef(faceAnalysis);

  // Detección automática de ciclos: el detector vive en un ref (se alimenta en cada fotograma)
  // y solo su estado visible y los ciclos cerrados pasan a React.
  const cycleDetectorRef = useRef(new CycleDetector());
  const recentHandsRef   = useRef<Point[]>([]);
  const [cycleStatus,    setCycleStatus]    = useState<CycleDetectorState>('uncalibrated');
  const [detectedCycles, setDetectedCycles] = useState<DetectedCycle[]>([]);
  // Trayectoria de las muñecas de los últimos minutos: base para reconocer los pasos de cada ciclo.
  const featureFramesRef = useRef<FeatureFrame[]>([]);
  const lastFeatureRef   = useRef<Feature | null>(null);
  const getFrames = useCallback((from: number, to: number) =>
    featureFramesRef.current.filter(f => f.t >= from && f.t <= to), []);

  const handleCalibrateCycles = useCallback(() => {
    const recent = recentHandsRef.current;
    if (recent.length < 5) {
      toast.error('No veo las manos: colócalas frente a la cámara y vuelve a intentarlo.');
      return;
    }
    cycleDetectorRef.current.setHome(handsCentroid(recent)!);
    setCycleStatus('home');
    setDetectedCycles([]);
    toast.success('Posición inicial marcada. Ya se cuentan los ciclos.');
  }, []);

  const toggleFaceAnalysis = useCallback(() => {
    setFaceAnalysis(prev => {
      const next = !prev;
      faceAnalysisRef.current = next;
      try {
        localStorage.setItem(FACE_ANALYSIS_KEY, next ? 'on' : 'off');
      } catch {
        /* almacenamiento no disponible */
      }
      if (!next) {
        setCurrentEmotion(null); setCurrentHead(null); setCurrentEyes(null);
        setEmotionHistory([]);
        currentEmotRef.current = null;
      }
      return next;
    });
  }, []);

  // Refs for frame-level logic (no stale closures)
  const leftVelRef    = useRef({ x: 0, y: 0 });
  const rightVelRef   = useRef({ x: 0, y: 0 });
  const leftFrameRef  = useRef<{ type: TherbligType; count: number; firstSeen: number } | null>(null);
  const rightFrameRef = useRef<{ type: TherbligType; count: number; firstSeen: number } | null>(null);
  const lastLeftRef   = useRef<{ type: TherbligType; startTime: number } | null>(null);
  const lastRightRef  = useRef<{ type: TherbligType; startTime: number } | null>(null);

  const sessionStartRef   = useRef(Date.now());
  const lastSnapshotRef   = useRef(0);
  const therbligRef       = useRef<TherbligEvent[]>([]);
  const snapshotRef       = useRef<SessionSnapshot[]>([]);
  const currentTRef       = useRef<{ l: TherbligType | null; r: TherbligType | null }>({ l: null, r: null });
  const currentEmotRef    = useRef<EmotionState | null>(null);
  const currentPostureRef = useRef<PostureScore | null>(null);
  const currentEarRef     = useRef(0.3);
  // smoothed velocity refs
  const leftSmoothVel  = useRef(0);
  const rightSmoothVel = useRef(0);

  // Timer
  useEffect(() => {
    if (!isActive) return;
    const id = setInterval(() => setSessionSeconds(s => s + 1), 1000);
    return () => clearInterval(id);
  }, [isActive]);

  // Update classifier config + keep the ref in sync so the stable handleResults reads it live
  const handleConfigChange = useCallback((c: ClassifierConfig) => {
    configRef.current = c;
    setClassifierConfig(c);
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(c));
    } catch {
      /* almacenamiento no disponible */
    }
  }, []);

  const handleStart = () => {
    const now = Date.now();
    sessionStartRef.current = now;
    therbligRef.current = [];
    snapshotRef.current = [];
    setSession({ startTime: now, endTime: null, snapshots: [], therbligs: [] });
    setTherbligHistory([]);
    setSessionSeconds(0);
    criticalPostureRef.current = null;
    setCriticalPosture(null);
    setExpertReview(null);
    setIsActive(true);
  };

  const handleStop = () => {
    setIsActive(false);
    setSession({ startTime: sessionStartRef.current, endTime: Date.now(), snapshots: snapshotRef.current, therbligs: therbligRef.current });
  };

  const handleReset = () => {
    setCurrentLeftT(null); setCurrentRightT(null);
    setCurrentEmotion(null); setCurrentPosture(null);
    setCurrentHead(null); setCurrentEyes(null);
    setTherbligHistory([]); setEmotionHistory([]);
    setSessionSeconds(0);
    cycleDetectorRef.current.reset();
    setCycleStatus('uncalibrated'); setDetectedCycles([]);
    therbligRef.current = []; snapshotRef.current = [];
    featureFramesRef.current = []; lastFeatureRef.current = null;
    criticalPostureRef.current = null;
    setCriticalPosture(null);
    setExpertReview(null);
    setSession({ startTime: Date.now(), endTime: null, snapshots: [], therbligs: [] });
  };

  const handleResults = useCallback((results: VisionResults) => {
    const now = Date.now();
    const { leftHandLandmarks: lh, rightHandLandmarks: rh, faceLandmarks: face, poseLandmarks: pose } = results;

    setHasHand(!!(lh || rh));

    // ── Ciclos automáticos (muñeca = landmark 0 de cada mano) ──
    const hands = handsCentroid([lh?.[0], rh?.[0]]);
    if (hands) recentHandsRef.current = [...recentHandsRef.current.slice(-14), hands];
    const detector = cycleDetectorRef.current;
    const feature = frameFeature(lh?.[0], rh?.[0], pose?.[11], pose?.[12], lastFeatureRef.current);
    if (feature) {
      lastFeatureRef.current = feature;
      const buf = featureFramesRef.current;
      buf.push({ t: now, f: feature });
      while (buf.length && buf[0].t < now - FEATURE_WINDOW_MS) buf.shift();
    }
    const closed = detector.update(now, hands);
    if (closed) setDetectedCycles(p => [...p, closed]);
    setCycleStatus(prev => (prev === detector.status ? prev : detector.status));

    // ── Hand/Therblig processing ──
    function processHand(
      hand: typeof lh,
      other: typeof lh,
      velRef:   React.MutableRefObject<{ x: number; y: number }>,
      smoothRef:React.MutableRefObject<number>,
      frameRef: React.MutableRefObject<{ type: TherbligType; count: number; firstSeen: number } | null>,
      lastRef:  React.MutableRefObject<{ type: TherbligType; startTime: number } | null>,
      side: 'left' | 'right',
      setter:    (t: TherbligType | null) => void,
      refSetter: (t: TherbligType | null) => void,
    ) {
      if (!hand) {
        if (lastRef.current) {
          const evt: TherbligEvent = { type: lastRef.current.type, startTime: lastRef.current.startTime, duration: now - lastRef.current.startTime, hand: side };
          therbligRef.current = [...therbligRef.current.slice(-200), evt];
          setTherbligHistory(p => [...p.slice(-200), evt]);
          lastRef.current = null;
        }
        setter(null); refSetter(null); return;
      }

      const w = hand[0];
      const dx = w.x - velRef.current.x;
      const dy = w.y - velRef.current.y;
      const rawVel = Math.sqrt(dx * dx + dy * dy);
      smoothRef.current = ema(smoothRef.current, rawVel, 0.3); // EMA smoothing
      velRef.current = { x: w.x, y: w.y };

      const gesture       = side === 'left' ? (results.leftGesture  ?? null) : (results.rightGesture  ?? null);
      const gestureScore  = side === 'left' ? (results.leftGestureScore ?? 0) : (results.rightGestureScore ?? 0);
      const hasObj        = !!(side === 'left' ? results.leftObjectInHand : results.rightObjectInHand);
      const candidate = classifyTherbligContextual(hand, other, smoothRef.current, gesture, gestureScore, hasObj, configRef.current);

      if (!frameRef.current || frameRef.current.type !== candidate) {
        frameRef.current = { type: candidate, count: 1, firstSeen: now };
      } else {
        frameRef.current.count++;
      }

      // Decisión deliberada: el therblig candidato debe sostenerse tanto en
      // nº de frames como en tiempo real (decisionDelayMs) antes de confirmarse.
      const heldMs = now - frameRef.current.firstSeen;
      if (
        frameRef.current.count >= configRef.current.debounceFrames &&
        heldMs >= (configRef.current.decisionDelayMs ?? 0)
      ) {
        const stable = frameRef.current.type;
        if (!lastRef.current || lastRef.current.type !== stable) {
          if (lastRef.current) {
            const evt: TherbligEvent = { type: lastRef.current.type, startTime: lastRef.current.startTime, duration: now - lastRef.current.startTime, hand: side };
            therbligRef.current = [...therbligRef.current.slice(-200), evt];
            setTherbligHistory(p => [...p.slice(-200), evt]);
          }
          lastRef.current = { type: stable, startTime: now };
        }
        setter(stable); refSetter(stable);
      }
    }

    processHand(lh, rh, leftVelRef,  leftSmoothVel,  leftFrameRef,  lastLeftRef,  'left',  setCurrentLeftT,  t => { currentTRef.current.l = t; });
    processHand(rh, lh, rightVelRef, rightSmoothVel, rightFrameRef, lastRightRef, 'right', setCurrentRightT, t => { currentTRef.current.r = t; });

    // ── Face/emotion (blendshapes when available, landmark fallback) ──
    if (face && faceAnalysisRef.current) {
      const { emotion, head, eyes } = analyzeEmotionEnhanced(face, results.faceBlendshapes, configRef.current);
      setCurrentEmotion(emotion);
      setCurrentHead(head);
      setCurrentEyes(eyes);
      currentEmotRef.current  = emotion;
      currentEarRef.current   = eyes.avgEAR;
      setEmotionHistory(p => [...p.slice(-180), emotion]);
    }

    // ── Posture ──
    if (pose) {
      const ps = calculateRULA(pose, configRef.current.rulaStrictness);
      setCurrentPosture(ps);
      currentPostureRef.current = ps;
      if (isWorsePosture(ps, criticalPostureRef.current)) {
        criticalPostureRef.current = ps;
        setCriticalPosture(ps);
      }
    }

    // ── Snapshots ──
    if (now - lastSnapshotRef.current >= SNAPSHOT_INTERVAL) {
      lastSnapshotRef.current = now;
      snapshotRef.current = [...snapshotRef.current, {
        timestamp:    now,
        therblig:     currentTRef.current.r || currentTRef.current.l,
        emotion:      currentEmotRef.current?.level    || 'neutral',
        emotionScore: currentEmotRef.current?.score    || 50,
        rula:         currentPostureRef.current?.rula  || 1,
        ear:          currentEarRef.current,
        reba:           currentPostureRef.current?.reba?.score,
        ergoConfidence: currentPostureRef.current?.overallConfidence,
        view:           currentPostureRef.current?.view?.view,
      }];
    }
  }, []);

  // ── Derived values for HUD + panels ──
  const efficiencyPct = useMemo(() => {
    const recent = therbligHistory.slice(-80);
    if (!recent.length) return 0;
    const total = recent.reduce((s, e) => s + e.duration, 0) || 1;
    const eff   = recent.filter(e => THERBLIG_INFO[e.type]?.efficient).reduce((s, e) => s + e.duration, 0);
    return Math.round((eff / total) * 100);
  }, [therbligHistory]);

  const isDrowsy = !!(currentEyes?.isDrowsy);

  const displaySession: VisionSession = {
    ...session,
    therbligs: therbligHistory,
    snapshots: snapshotRef.current,
    expertReview,
  };

  return (
    <div className="space-y-4 animate-fade-in">
      {/* ── Header ── */}
      <div className="glass-card p-3 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'rgba(34,211,238,0.12)', border: '1px solid rgba(34,211,238,0.2)' }}>
            <Activity className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h2 className="font-display font-bold text-foreground text-base leading-none">Vision AI</h2>
            <p className="text-xs text-muted-foreground">Análisis ergonómico en tiempo real · ModelX0 (máx. rendimiento)</p>
          </div>
        </div>

        <div className="flex items-center gap-2 ml-auto flex-wrap">
          {isActive && fps > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/30 border border-white/10 text-xs font-mono">
              <Cpu className="w-3 h-3 text-primary" />
              <span className="text-primary">{fps}</span>
              <span className="text-muted-foreground">fps</span>
            </div>
          )}
          {isDrowsy && isActive && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full animate-pulse" style={{ background: 'rgba(244,63,94,0.15)', border: '1px solid rgba(244,63,94,0.4)' }}>
              <span className="text-xs font-bold text-red-400">⚠️ SOMNOLENCIA</span>
            </div>
          )}
          <button
            onClick={toggleFaceAnalysis}
            className="btn-secondary-glass flex items-center gap-1.5 text-xs"
            title="El análisis facial usa datos biométricos: actívalo con autorización del operario (Ley 1581 de 2012)."
            aria-pressed={faceAnalysis}
          >
            <ScanFace className="w-3.5 h-3.5" />
            {faceAnalysis ? 'Rostro: activo' : 'Rostro: apagado'}
          </button>
          <button onClick={() => setShowSkeleton(s => !s)} className="btn-secondary-glass flex items-center gap-1.5 text-xs">
            {showSkeleton ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {showSkeleton ? 'Ocultar' : 'Skeleton'}
          </button>
          <button onClick={handleReset} className="btn-secondary-glass flex items-center gap-1.5 text-xs">
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          {!isActive ? (
            <button onClick={handleStart} className="btn-primary-glass flex items-center gap-2">
              <Play className="w-4 h-4" /> Iniciar sesión
            </button>
          ) : (
            <button onClick={handleStop} className="btn-danger-glass flex items-center gap-2">
              <Square className="w-4 h-4" /> Detener
            </button>
          )}
        </div>
      </div>

      {/* ── Main grid ── */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">

        {/* Video + Therbligs (2/3 width) */}
        <div className="xl:col-span-2 space-y-4">
          <CameraFeed
            isActive={isActive}
            onResults={handleResults}
            showSkeleton={showSkeleton}
            virtualObject={virtualObject}
            onFps={setFps}
            liveData={{
              emotionLevel:    currentEmotion?.level    ?? null,
              emotionScore:    currentEmotion?.score    ?? 0,
              posture:         currentPosture,
              therbligL:       currentLeftT,
              therbligR:       currentRightT,
              efficiencyPct,
              isDrowsy,
              therbligHistory,
            }}
          />
          <TherbligPanel
            currentLeft={currentLeftT}
            currentRight={currentRightT}
            history={therbligHistory}
            sessionSeconds={sessionSeconds}
          />
        </div>

        {/* Right panels (1/3 width) */}
        <div className="space-y-4">
          {faceAnalysis ? (
            <EmotionEngine current={currentEmotion} history={emotionHistory} />
          ) : (
            <div className="glass-card p-4 text-xs text-muted-foreground">
              Análisis facial apagado. La postura, los therbligs y los tiempos siguen midiéndose.
            </div>
          )}
          <PostureAnalyzer posture={currentPosture} head={currentHead} eyes={currentEyes} />
          <AutoCyclePanel
            status={cycleStatus}
            cycles={detectedCycles}
            isActive={isActive}
            onCalibrate={handleCalibrateCycles}
            onClear={() => setDetectedCycles([])}
            getFrames={getFrames}
          />
          <CalibrationPanel config={classifierConfig} onChange={handleConfigChange} />
          <VirtualObjectSim selected={virtualObject} onChange={setVirtualObject} hasHand={hasHand} />
        </div>
      </div>

      {/* ── Bottom row ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ExpertComparison
          currentHistory={therbligHistory}
          onSaveTemplate={setExpertTemplate}
          template={expertTemplate}
        />
        <VisionReport session={displaySession} operatorName="Operario" />
      </div>

      {/* ── Revisión del experto (corrección manual de RULA/REBA) ── */}
      <ExpertReviewPanel
        posture={currentPosture}
        criticalPosture={criticalPosture}
        review={expertReview}
        onSave={setExpertReview}
        onClear={() => setExpertReview(null)}
      />

      {/* ── Operaciones en el navegador (beta, detrás de bandera: ?ops=1) ── */}
      {isBrowserOpsEnabled() && (
        <React.Suspense fallback={null}>
          <BrowserOperationsPanel />
        </React.Suspense>
      )}

      {/* ── Reconocimiento de operaciones (experimental, detrás de bandera) ── */}
      {isOperationRecognitionEnabled() && (
        <React.Suspense fallback={null}>
          <OperationRecognitionPanel />
        </React.Suspense>
      )}
    </div>
  );
};

export default VisionAIDashboard;
