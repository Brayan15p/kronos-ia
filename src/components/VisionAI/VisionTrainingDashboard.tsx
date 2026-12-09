/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Vision AI: entrenamiento de un modelo que reconoce cómo se arma correctamente cada mueble
// (IKEA ASM). Se prueba con la cámara, un video propio o el video de prueba; sin tiempos, sin
// emociones ni postura: solo el modelo, sus datos y sus resultados (tasa, error, exactitud y metas).
import React, { useMemo, useRef, useState } from "react";
import { Brain, Upload, CheckCircle2, XCircle, MinusCircle, Database, Cpu, LineChart as LineIcon, Rocket, AlertTriangle, Trash2 } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  BASELINE, ENCODERS, FURNITURE, HEADS, RESULTS_STORAGE_KEY, TARGETS, parseResults, passes,
  type Experiment, type ResultsFile,
} from "@/lib/visionTraining";
import VisionTestPanel from "./VisionTestPanel";

const pct = (v: number | null | undefined, d = 1) => (v == null ? "—" : v.toFixed(d));

function loadStored(): ResultsFile | null {
  try {
    const t = localStorage.getItem(RESULTS_STORAGE_KEY);
    return t ? parseResults(t) : null;
  } catch {
    return null;
  }
}

const Card: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode; right?: React.ReactNode }> = ({ title, icon, children, right }) => (
  <section className="glass-card p-4 space-y-3">
    <div className="flex items-center gap-2">
      {icon}
      <h3 className="font-display font-bold text-sm text-foreground">{title}</h3>
      {right && <div className="ml-auto">{right}</div>}
    </div>
    {children}
  </section>
);

const Curve: React.FC<{ title: string; data: object[]; lines: { key: string; name: string; color: string }[]; log?: boolean }> = ({ title, data, lines, log }) => (
  <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-3">
    <p className="text-xs font-semibold text-foreground mb-2">{title}</p>
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid strokeOpacity={0.1} />
          <XAxis dataKey="epoch" tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} scale={log ? "log" : "auto"} domain={log ? ["auto", "auto"] : undefined}
            tickFormatter={v => (log ? Number(v).toExponential(0) : String(Math.round(Number(v) * 100) / 100))} />
          <Tooltip contentStyle={{ background: "rgba(10,14,20,0.95)", border: "1px solid rgba(255,255,255,0.1)", fontSize: 11 }} />
          <Legend wrapperStyle={{ fontSize: 10 }} />
          {lines.map(l => <Line key={l.key} type="monotone" dataKey={l.key} name={l.name} stroke={l.color} dot={false} strokeWidth={2} connectNulls />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  </div>
);

const VisionTrainingDashboard: React.FC = () => {
  const [results, setResults] = useState<ResultsFile | null>(loadStored);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const ran = useMemo(() => results?.experiments.filter(e => e.status === "ejecutado") ?? [], [results]);
  const current: Experiment | undefined = ran.find(e => e.id === sel) ?? ran[0];
  const curve = useMemo(() => (current?.history ?? []).map(h => ({
    epoch: h.epoch, lr: h.lr, "Error entrenamiento": h.loss, "Error validación": h.val_loss ?? null,
    "Exactitud entrenamiento": h.train_acc != null ? h.train_acc * 100 : null, "Exactitud validación": h.val_acc * 100,
    "F1@50 validación": h["val_f1@50"] ?? null, "Edit validación": h.val_edit ?? null,
  })), [current]);

  const onFile = async (f: File | null) => {
    if (!f) return;
    setError(null);
    try {
      const text = await f.text();
      const parsed = parseResults(text);
      setResults(parsed);
      setSel(null);
      try { localStorage.setItem(RESULTS_STORAGE_KEY, text); } catch { /* sin espacio: queda solo en esta sesión */ }
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const clear = () => { setResults(null); setSel(null); try { localStorage.removeItem(RESULTS_STORAGE_KEY); } catch { /* nada */ } };

  const bestCommercial = BASELINE.find(b => b.encoder === "hands_dino")!;
  const bestOverall = BASELINE.reduce((a, b) => (b.f1_50 > a.f1_50 ? b : a));

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="glass-card p-4 flex flex-wrap items-center gap-3">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: "rgba(34,211,238,0.12)", border: "1px solid rgba(34,211,238,0.2)" }}>
          <Brain className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h2 className="font-display font-bold text-foreground text-base leading-none">Vision AI · Entrenamiento de ensamble</h2>
          <p className="text-xs text-muted-foreground mt-1">
            Un modelo que aprende, con los videos de IKEA ASM, cómo se arma correctamente cada mueble: qué operación ocurre y en qué orden.
          </p>
        </div>
      </div>

      <VisionTestPanel />

      <Card title="Qué vamos a entrenar" icon={<Database className="w-4 h-4 text-primary" />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
          {FURNITURE.map(f => (
            <div key={f.id} className={`rounded-lg p-3 border ${f.disponible ? "bg-white/[0.04] border-white/[0.08]" : "bg-amber-500/5 border-amber-500/30"}`}>
              <p className="text-sm font-semibold text-foreground">{f.nombre}</p>
              {f.disponible ? (
                <ul className="text-[11px] text-muted-foreground mt-1 space-y-0.5">
                  <li>{f.train + f.test} ensambles · {f.train} entren. / {f.test} test</li>
                  <li>{f.acciones} acciones anotadas</li>
                  <li>{f.gbDev3.toLocaleString("es-CO")} GB (cámara dev3)</li>
                </ul>
              ) : (
                <p className="text-[11px] text-amber-500 mt-1 flex gap-1"><AlertTriangle className="w-3.5 h-3.5 shrink-0" />No disponible</p>
              )}
              {f.nota && <p className="text-[11px] mt-2 text-muted-foreground italic">{f.nota}</p>}
            </div>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">
          Corridas preparadas: <code>piloto</code> (mesa auxiliar, 20 videos) · <code>lack_side_table_dev3_completo</code> (mesa auxiliar completa) ·{" "}
          <code>todos_los_muebles_dev3</code> (los 4 muebles, ~112 videos). Datos CC BY-NC 4.0: solo investigación.
        </p>
      </Card>

      <Card title="Modelos" icon={<Cpu className="w-4 h-4 text-primary" />}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <p className="text-xs font-semibold mb-1">1 · Encoder (ve el video, congelado)</p>
            <table className="w-full text-xs">
              <tbody>
                {ENCODERS.map(m => (
                  <tr key={m.id} className="border-t border-white/[0.06]">
                    <td className="py-1.5 font-medium">{m.nombre}</td>
                    <td className="py-1.5 text-muted-foreground">{m.tipo}</td>
                    <td className="py-1.5 text-right"><span className={m.comercial ? "text-emerald-400" : "text-amber-400"}>{m.licencia}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <p className="text-xs font-semibold mb-1">2 · Cabeza temporal (aprende las operaciones)</p>
            <table className="w-full text-xs">
              <tbody>
                {HEADS.map(m => (
                  <tr key={m.id} className="border-t border-white/[0.06]">
                    <td className="py-1.5 font-medium">{m.nombre}</td>
                    <td className="py-1.5 text-muted-foreground">{m.tipo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[11px] text-muted-foreground mt-2">
              Optimizador Adam, tasa de aprendizaje inicial 0,001 que baja a la mitad cuando la validación se estanca; parada temprana con la validación.
            </p>
          </div>
        </div>
      </Card>

      <Card title="Resultados verificados — piloto mesa auxiliar (test oficial, 6 videos)" icon={<CheckCircle2 className="w-4 h-4 text-primary" />}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-muted-foreground">
              <tr className="text-left">
                <th className="py-1.5">Experimento</th><th>Semillas</th><th className="text-right">Exactitud</th>
                <th className="text-right">F1 macro</th><th className="text-right">F1@25</th><th className="text-right">F1@50</th><th className="text-right">Edit</th>
              </tr>
            </thead>
            <tbody>
              {BASELINE.map(b => (
                <tr key={b.experimento} className={`border-t border-white/[0.06] ${b === bestCommercial ? "bg-emerald-500/5" : ""}`}>
                  <td className="py-1.5 font-medium">{b.experimento}</td>
                  <td>{b.semillas}</td>
                  <td className="text-right font-mono">{pct(b.exactitud)} %</td>
                  <td className="text-right font-mono">{pct(b.f1macro)}</td>
                  <td className="text-right font-mono">{pct(b.f1_25)}</td>
                  <td className="text-right font-mono">{pct(b.f1_50)}{b.f1_50_sd != null && <span className="text-muted-foreground"> ±{b.f1_50_sd}</span>}</td>
                  <td className="text-right font-mono">{pct(b.edit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Mejor cadena con licencia comercial: <b>{bestCommercial.experimento}</b> (F1@50 {bestCommercial.f1_50}). Mejor F1@50 de todas: {bestOverall.experimento} ({bestOverall.f1_50}, licencia no comercial).
          Solo 11 videos de entrenamiento y 6 de test: el siguiente paso es la mesa completa y los 4 muebles. Fuente: docs/AI_EXPERIMENTS.md (corridas del 2026-12-04).
        </p>
      </Card>

      <Card
        title="Entrenamiento: tasa de aprendizaje, error y exactitud"
        icon={<LineIcon className="w-4 h-4 text-primary" />}
        right={
          <div className="flex gap-2">
            {results && (
              <button onClick={clear} className="btn-secondary-glass text-xs flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Quitar</button>
            )}
            <button onClick={() => fileRef.current?.click()} className="btn-primary-glass text-xs flex items-center gap-1">
              <Upload className="w-3.5 h-3.5" /> Cargar resultados
            </button>
            <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" aria-label="Archivo de resultados del entrenamiento"
              onChange={e => { void onFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          </div>
        }
      >
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        {!results ? (
          <p className="text-xs text-muted-foreground">
            Aún no hay corridas cargadas. Al terminar el notebook de Kaggle o Colab, descarga <code>runs/kronos_vision_resultados.json</code> de tu
            dataset de Hugging Face y cárgalo aquí: verás por época la tasa de aprendizaje, el error de entrenamiento y validación, la exactitud y las metas.
          </p>
        ) : ran.length === 0 ? (
          <p className="text-xs text-muted-foreground">El archivo de la corrida «{results.run}» no tiene experimentos ejecutados todavía.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">Corrida <b className="text-foreground">{results.run}</b> · {new Date(results.generated_at).toLocaleString("es-CO")}</span>
              <select aria-label="Experimento" value={current?.id} onChange={e => setSel(e.target.value)}
                className="ml-auto bg-black/30 border border-white/10 rounded px-2 py-1 text-xs">
                {ran.map(e => <option key={e.id} value={e.id}>{e.id}</option>)}
              </select>
            </div>
            {current && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-center">
                  {[
                    ["Épocas", String(current.epochs_run ?? "—")],
                    ["Mejor época", String(current.best_epoch ?? "—")],
                    ["Tasa inicial", current.lr_initial != null ? current.lr_initial.toExponential(1) : "—"],
                    ["Tasa final", current.lr_final != null ? current.lr_final.toExponential(1) : "—"],
                    ["Videos (entr./test)", current.n_videos ? `${current.n_videos.train ?? "—"} / ${current.n_videos.test ?? "—"}` : "—"],
                    ["Tiempo", current.train_seconds != null ? `${Math.round(current.train_seconds)} s` : "—"],
                  ].map(([k, v]) => (
                    <div key={k} className="p-2 rounded-lg bg-white/[0.04] border border-white/[0.06]">
                      <p className="text-[11px] text-muted-foreground">{k}</p>
                      <p className="text-sm font-mono font-bold">{v}</p>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <Curve title="Error (pérdida) por época" data={curve} lines={[
                    { key: "Error entrenamiento", name: "Entrenamiento", color: "#22d3ee" },
                    { key: "Error validación", name: "Validación", color: "#f472b6" }]} />
                  <Curve title="Exactitud por época (%)" data={curve} lines={[
                    { key: "Exactitud entrenamiento", name: "Entrenamiento", color: "#22d3ee" },
                    { key: "Exactitud validación", name: "Validación", color: "#f472b6" }]} />
                  <Curve title="Tasa de aprendizaje" data={curve} log lines={[{ key: "lr", name: "Tasa", color: "#a3e635" }]} />
                  <Curve title="Calidad de la segmentación en validación" data={curve} lines={[
                    { key: "F1@50 validación", name: "F1@50", color: "#fbbf24" },
                    { key: "Edit validación", name: "Edit (orden)", color: "#818cf8" }]} />
                </div>
                <div>
                  <p className="text-xs font-semibold mb-1">Test y metas de éxito</p>
                  <table className="w-full text-xs">
                    <tbody>
                      {TARGETS.map(t => {
                        const v = current.test?.[t.metric] ?? null;
                        const ok = passes(v, t);
                        return (
                          <tr key={t.metric} className="border-t border-white/[0.06]">
                            <td className="py-1.5 w-6">
                              {ok === true ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : ok === false ? <XCircle className="w-4 h-4 text-red-400" /> : <MinusCircle className="w-4 h-4 text-muted-foreground" />}
                            </td>
                            <td className="py-1.5 font-mono">{t.metric}</td>
                            <td className="py-1.5 font-mono text-right">{v == null ? "—" : v.toFixed(2)}</td>
                            <td className="py-1.5 text-muted-foreground pl-3">
                              meta {t.op === "between" ? `${(t.threshold as number[])[0]}–${(t.threshold as number[])[1]}` : `${t.op} ${t.threshold}`} · {t.why}
                            </td>
                          </tr>
                        );
                      })}
                      {(["accuracy", "f1@25", "cohen_kappa"] as const).map(k => (
                        <tr key={k} className="border-t border-white/[0.06]">
                          <td />
                          <td className="py-1.5 font-mono">{k}</td>
                          <td className="py-1.5 font-mono text-right">{current.test?.[k] == null ? "—" : (current.test[k] as number).toFixed(k === "f1@25" ? 1 : 3)}</td>
                          <td />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </Card>

      <Card title="Cómo entrenar (GPU gratis, no en tu computador)" icon={<Rocket className="w-4 h-4 text-primary" />}>
        <ol className="text-xs text-muted-foreground list-decimal pl-5 space-y-1">
          <li>Kaggle: verifica la cuenta con el teléfono, abre <code>ai/notebooks/kaggle_training.ipynb</code>, activa GPU T4 e Internet.</li>
          <li>Crea el secreto <code>HF_TOKEN</code> (token de Hugging Face con permiso Write) y pon tu usuario en la primera celda.</li>
          <li>Elige <code>RUN</code> (piloto → mesa completa → los 4 muebles) y ejecuta <i>Run all</i>. Si se corta, vuelve a ejecutarlo: retoma donde quedó.</li>
          <li>Descarga <code>runs/kronos_vision_resultados.json</code> de tu Hugging Face y cárgalo arriba.</li>
        </ol>
      </Card>
    </div>
  );
};

export default VisionTrainingDashboard;
