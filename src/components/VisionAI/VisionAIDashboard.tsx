/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { Play, Square, Eye, EyeOff, RotateCcw, Cpu, Activity } from 'lucide-react';
import CameraFeed from './CameraFeed';
import TherbligPanel from './TherbligPanel';
import ExpertComparison from './ExpertComparison';
import VirtualObjectSim from './VirtualObjectSim';
import VisionReport from './VisionReport';
import CalibrationPanel from './CalibrationPanel';
import AutoCyclePanel from './AutoCyclePanel';
import { isOperationRecognitionEnabled } from '@/lib/operationRecognition';
import { isBrowserOpsEnabled } from '@/lib/browserOps/flag';

const OperationRecognitionPanel = React.lazy(() => import('./OperationRecognitionPanel'));
const BrowserOperationsPanel = React.lazy(() => import('./BrowserOperationsPanel'));
import { toast } from 'sonner';
import { CycleDetector, handsCentroid, type CycleDetectorState, type DetectedCycle, type Point } from '@/lib/cycleDetector';
import { frameFeature, type Feature, type FeatureFrame } from '@/lib/stepRecognition';
import {
  VisionResults, VirtualObjectType, TherbligEvent, TherbligType,
  VisionSession, ExpertTemplate, ClassifierConfig, DEFAULT_CLASSIFIER_CONFIG,
} from './types';
import { classifyTherbligContextual, THERBLIG_INFO, ema } from './utils';

/** Minutos de trayectoria que se guardan para reconocer los pasos (15 min). */
const FEATURE_WINDOW_MS = 15 * 60 * 1000;
const CONFIG_STORAGE_KEY = 'kronos_vision_config_v2';
// v1 guardaba el rigor RULA en la escala anterior (por defecto 1.1), que ya no significa lo mismo.
const LEGACY_CONFIG_KEY  = 'kronos_vision_config_v1';

const VisionAIDashboard: React.FC = () => {
  const [isActive,      setIsActive]      = useState(false);
  const [showSkeleton,  setShowSkeleton]  = useState(true);
  const [virtualObject, setVirtualObject] = useState<VirtualObjectType>('none');
  const [fps,           setFps]           = useState(0);

  // Live state (displayed in UI panels)
  const [currentLeftT,  setCurrentLeftT]  = useState<TherbligType | null>(null);
  const [currentRightT, setCurrentRightT] = useState<TherbligType | null>(null);
  const [hasHand,       setHasHand]       = useState(false);

  // Session history
  const [therbligHistory, setTherbligHistory] = useState<TherbligEvent[]>([]);
  const [sessionSeconds,  setSessionSeconds]  = useState(0);
  const [expertTemplate,  setExpertTemplate]  = useState<ExpertTemplate | null>(null);
  const [session, setSession] = useState<VisionSession>({ startTime: Date.now(), endTime: null, snapshots: [], therbligs: [] });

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


  // Refs for frame-level logic (no stale closures)
  const leftVelRef    = useRef({ x: 0, y: 0 });
  const rightVelRef   = useRef({ x: 0, y: 0 });
  const leftFrameRef  = useRef<{ type: TherbligType; count: number; firstSeen: number } | null>(null);
  const rightFrameRef = useRef<{ type: TherbligType; count: number; firstSeen: number } | null>(null);
  const lastLeftRef   = useRef<{ type: TherbligType; startTime: number } | null>(null);
  const lastRightRef  = useRef<{ type: TherbligType; startTime: number } | null>(null);

  const sessionStartRef   = useRef(Date.now());
  const therbligRef       = useRef<TherbligEvent[]>([]);
  const currentTRef       = useRef<{ l: TherbligType | null; r: TherbligType | null }>({ l: null, r: null });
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
    setSession({ startTime: now, endTime: null, snapshots: [], therbligs: [] });
    setTherbligHistory([]);
    setSessionSeconds(0);
    setIsActive(true);
  };

  const handleStop = () => {
    setIsActive(false);
    setSession({ startTime: sessionStartRef.current, endTime: Date.now(), snapshots: [], therbligs: therbligRef.current });
  };

  const handleReset = () => {
    setCurrentLeftT(null); setCurrentRightT(null);
    setTherbligHistory([]);
    setSessionSeconds(0);
    cycleDetectorRef.current.reset();
    setCycleStatus('uncalibrated'); setDetectedCycles([]);
    therbligRef.current = [];
    featureFramesRef.current = []; lastFeatureRef.current = null;
    setSession({ startTime: Date.now(), endTime: null, snapshots: [], therbligs: [] });
  };

  const handleResults = useCallback((results: VisionResults) => {
    const now = Date.now();
    const { leftHandLandmarks: lh, rightHandLandmarks: rh, poseLandmarks: pose } = results;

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

  }, []);

  // ── Derived values for HUD + panels ──
  const efficiencyPct = useMemo(() => {
    const recent = therbligHistory.slice(-80);
    if (!recent.length) return 0;
    const total = recent.reduce((s, e) => s + e.duration, 0) || 1;
    const eff   = recent.filter(e => THERBLIG_INFO[e.type]?.efficient).reduce((s, e) => s + e.duration, 0);
    return Math.round((eff / total) * 100);
  }, [therbligHistory]);

  const displaySession: VisionSession = {
    ...session,
    therbligs: therbligHistory,
    snapshots: [],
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
            <p className="text-xs text-muted-foreground">Reconocimiento de operaciones de ensamble · manos, therbligs y ciclos</p>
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
              therbligL:       currentLeftT,
              therbligR:       currentRightT,
              efficiencyPct,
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
        <VisionReport session={displaySession} cycles={detectedCycles} operatorName="Operario" />
      </div>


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
