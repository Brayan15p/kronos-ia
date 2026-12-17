/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// «Entrenar aquí»: entrena en el navegador un modelo propio con los videos revisados, lo mide en
// videos que no vio y solo lo activa si supera a la versión activa (o a la referencia).
import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Cpu, History, Loader2, Play, ShieldCheck, TrendingUp, XCircle } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { REF_FPS, recognizeWithTeacher, type Teaching } from "@/lib/visionAuto";
import { addOwnModel, getActiveVersion, getFeatures, listOwnModels, setActiveVersion, trainable, type LabVideo } from "@/lib/visionLibrary";
import {
  MODEL_KIND, annotatedIndex, buildDataset, evaluate, labelsFromSegments, predictLabels, recognizeWithModel, shouldPromote, train,
  type EpochLog, type Metrics, type OwnModel, type TrainVideo,
} from "@/lib/visionTrainer";
import { LabCard as Card } from "./LabCard";

const num = (v: number, d = 1) => v.toLocaleString("es-CO", { minimumFractionDigits: d, maximumFractionDigits: d });
const MIN_VIDEOS = 2;

type Outcome = { model: OwnModel; promoted: boolean };
type Props = { videos: LabVideo[]; teaching: Teaching | null; onActivated: () => void };

const MetricBar: React.FC<{ label: string; m?: Metrics; highlight?: boolean }> = ({ label, m, highlight }) => (
  <div className={`rounded-lg p-3 border ${highlight ? "border-primary/50 bg-primary/[0.07]" : "border-white/[0.08] bg-white/[0.03]"}`}>
    <p className="text-[11px] text-muted-foreground">{label}</p>
    {m ? (
      <>
        <p className="text-xl font-display font-bold tabular-nums">F1@50 {num(m.f1_50)}</p>
        <p className="text-[11px] text-muted-foreground">Exactitud {num(m.accuracy)} % · {m.frames} cuadros</p>
      </>
    ) : <p className="text-sm text-muted-foreground mt-1">—</p>}
  </div>
);

const TrainHere: React.FC<Props> = ({ videos, teaching, onActivated }) => {
  const [models, setModels] = useState<OwnModel[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [curve, setCurve] = useState<EpochLog[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = () => Promise.all([listOwnModels(), getActiveVersion()]).then(([m, a]) => { setModels(m); setActive(a ?? null); }).catch(() => undefined);
  useEffect(() => { void reload(); }, []);

  // Orden estable: el video maestro y los más antiguos entrenan; los más recientes validan.
  const ready = useMemo(() => {
    const list = trainable(videos, teaching);
    return [...list].sort((a, b) => (a.id === teaching?.videoId ? -1 : b.id === teaching?.videoId ? 1 : a.addedAt.localeCompare(b.addedAt)));
  }, [videos, teaching]);
  const pendingReview = videos.filter((v) => v.recognition?.segments.some((s) => s.needsReview)).length;
  const activeModel = models.find((m) => m.version === active);

  const run = async () => {
    if (!teaching || ready.length < MIN_VIDEOS) return;
    setRunning(true); setError(null); setOutcome(null); setCurve([]);
    try {
      const feats = await Promise.all(ready.map((v) => getFeatures(v.id)));
      const items: TrainVideo[] = ready.flatMap((v, i) => (feats[i] ? [{ id: v.id, samples: feats[i]!.samples, segments: v.recognition!.segments }] : []));
      if (items.length < MIN_VIDEOS) throw new Error("Faltan los vectores de algún video: espera a que termine su análisis.");
      const stepCount = teaching.stepNames.length;
      const ds = buildDataset(items, stepCount);
      // Validación: el último tercio de los videos (al menos uno), nunca el video maestro.
      const nVal = Math.max(1, Math.round(items.length / 3));
      const split = { train: items.map((_, i) => i).slice(0, items.length - nVal), val: items.map((_, i) => i).slice(items.length - nVal) };
      const framesOf = (vi: number) => ds.X.filter((_, i) => ds.video[i] === vi);

      // Línea base en los MISMOS videos de validación: referencia y versión activa.
      const teacherF = await getFeatures(teaching.videoId);
      const refPredict = (vi: number) => {
        const v = items[vi];
        const segs = teacherF ? recognizeWithTeacher(teacherF.samples, teaching, v.samples).segments : [];
        return labelsFromSegments(v.samples, annotatedIndex(v), segs, stepCount);
      };
      const reference = teacherF ? evaluate(refPredict, ds, split.val) : undefined;
      const prev = activeModel && activeModel.stepNames.join("\u0000") === teaching.stepNames.join("\u0000") ? activeModel : undefined;
      const previous = prev ? evaluate((vi) => {
        const v = items[vi];
        return labelsFromSegments(v.samples, annotatedIndex(v), recognizeWithModel(prev, v.samples, 1 / REF_FPS), stepCount);
      }, ds, split.val) : undefined;

      const { weights, bestEpoch } = await train(ds, split, { seed: (models[0]?.version ?? 0) + 1 }, async (e) => {
        setCurve((c) => [...c, e]);
        await new Promise((r) => setTimeout(r, 0)); // deja respirar a la interfaz y dibuja la curva
      });
      const metrics = evaluate((vi) => predictLabels(weights, framesOf(vi)), ds, split.val);
      const version = (models[0]?.version ?? 0) + 1;
      const model: OwnModel = {
        kind: MODEL_KIND, version, at: new Date().toISOString(), stepNames: teaching.stepNames, weights,
        trainVideos: split.train.map((i) => items[i].id), valVideos: split.val.map((i) => items[i].id),
        metrics, baseline: { reference, previous }, bestEpoch,
      };
      const promoted = shouldPromote(metrics, previous, reference);
      await addOwnModel(model);
      if (promoted) { await setActiveVersion(version); onActivated(); }
      setOutcome({ model, promoted });
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <Card title="Entrenar aquí, en tu navegador" subtitle="Con tus videos revisados · en segundos · sin cuentas externas" icon={<Cpu className="w-4 h-4 text-primary" />}>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className={`rounded-lg p-3 border ${ready.length >= MIN_VIDEOS ? "border-emerald-500/30 bg-emerald-500/[0.05]" : "border-white/[0.08]"}`}>
          <p className="text-[11px] text-muted-foreground">Videos listos para entrenar</p>
          <p className="text-xl font-display font-bold">{ready.length}</p>
          <p className="text-[11px] text-muted-foreground">Solo cuentan los que tienen todo confirmado{pendingReview ? ` · ${pendingReview} con tramos por revisar` : ""}</p>
        </div>
        <div className="rounded-lg p-3 border border-white/[0.08]">
          <p className="text-[11px] text-muted-foreground">Cómo se valida</p>
          <p className="text-[11px] mt-1">Un tercio de los videos (los más recientes) se guarda aparte: el modelo se mide en videos que <b>no vio</b> al entrenar.</p>
        </div>
        <div className="rounded-lg p-3 border border-white/[0.08]">
          <p className="text-[11px] text-muted-foreground">Modelo activo</p>
          <p className="text-xl font-display font-bold">{activeModel ? `v${activeModel.version}` : "Referencia"}</p>
          <p className="text-[11px] text-muted-foreground">{activeModel ? `F1@50 ${num(activeModel.metrics.f1_50)} en validación` : "Aún no hay modelo propio"}</p>
        </div>
      </div>

      {!teaching ? (
        <p className="text-xs text-muted-foreground">Primero enseña los pasos en «Enseñar y revisar».</p>
      ) : ready.length < MIN_VIDEOS ? (
        <p className="text-xs text-muted-foreground">Necesitas al menos {MIN_VIDEOS} videos con todo confirmado (uno para entrenar y otro para validar). Revisa los tramos dudosos en «Enseñar y revisar».</p>
      ) : (
        <button onClick={() => void run()} disabled={running} className="btn-primary-glass text-sm flex items-center gap-2">
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {running ? `Entrenando… época ${curve.length}` : `Entrenar con ${ready.length} videos`}
        </button>
      )}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}

      {curve.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-3">
            <p className="text-xs font-semibold mb-2">Error por época (más bajo es mejor)</p>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={curve} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid strokeOpacity={0.1} />
                  <XAxis dataKey="epoch" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => Number(v).toFixed(2)} />
                  <Tooltip contentStyle={{ background: "rgba(10,14,20,0.95)", border: "1px solid rgba(255,255,255,0.1)", fontSize: 11 }} formatter={(v: number) => v.toFixed(3)} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Line type="monotone" dataKey="trainLoss" name="Entrenamiento" stroke="#22d3ee" dot={false} strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="valLoss" name="Validación" stroke="#f472b6" dot={false} strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-3">
            <p className="text-xs font-semibold mb-2">Exactitud en videos no vistos (%)</p>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={curve} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid strokeOpacity={0.1} />
                  <XAxis dataKey="epoch" tick={{ fontSize: 10 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                  <Tooltip contentStyle={{ background: "rgba(10,14,20,0.95)", border: "1px solid rgba(255,255,255,0.1)", fontSize: 11 }} formatter={(v: number) => `${v.toFixed(1)} %`} />
                  <Line type="monotone" dataKey="valAccuracy" name="Validación" stroke="#fbbf24" dot={false} strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {outcome && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <MetricBar label="Referencia (sin entrenar)" m={outcome.model.baseline.reference} />
            <MetricBar label={outcome.model.baseline.previous ? "Versión activa anterior" : "Versión anterior"} m={outcome.model.baseline.previous} />
            <MetricBar label={`Nueva · v${outcome.model.version}`} m={outcome.model.metrics} highlight />
          </div>
          <p className={`text-xs flex items-center gap-1.5 ${outcome.promoted ? "text-emerald-400" : "text-amber-400"}`}>
            {outcome.promoted ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
            {outcome.promoted
              ? `v${outcome.model.version} es mejor en los mismos videos de validación: ahora es el modelo activo y ya reconoció de nuevo tus videos automáticos.`
              : `v${outcome.model.version} no mejoró: se guarda en el historial, pero sigue activo ${activeModel && activeModel.version !== outcome.model.version ? `v${activeModel.version}` : "el modelo anterior"}. Revisa más videos y vuelve a entrenar.`}
          </p>
          <p className="text-[11px] text-muted-foreground">
            Mejor época: {outcome.model.bestEpoch} (parada temprana con la validación). Validado en {outcome.model.valVideos.length} video(s) no visto(s).
            Con pocos videos las cifras varían bastante: tómalas como tendencia, no como garantía.
          </p>
        </div>
      )}

      {models.length > 0 && (
        <div>
          <p className="text-xs font-semibold mb-1 flex items-center gap-1.5"><History className="w-3.5 h-3.5" /> Historial de versiones</p>
          <table className="w-full text-xs">
            <thead className="text-muted-foreground">
              <tr className="text-left"><th className="py-1">Versión</th><th>Fecha</th><th className="text-right">Videos (entr./valid.)</th><th className="text-right">F1@50</th><th className="text-right">Exactitud</th><th /></tr>
            </thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.version} className="border-t border-white/[0.06]">
                  <td className="py-1.5 font-mono">v{m.version}</td>
                  <td>{new Date(m.at).toLocaleString("es-CO")}</td>
                  <td className="text-right">{m.trainVideos.length} / {m.valVideos.length}</td>
                  <td className="text-right font-mono">{num(m.metrics.f1_50)}</td>
                  <td className="text-right font-mono">{num(m.metrics.accuracy)} %</td>
                  <td className="text-right">
                    {m.version === active
                      ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 inline-flex items-center gap-1"><ShieldCheck className="w-3 h-3" />Activo</span>
                      : <span className="text-[10px] text-muted-foreground inline-flex items-center gap-1"><TrendingUp className="w-3 h-3" />Guardado</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};

export default TrainHere;
