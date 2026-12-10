/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Corridas de entrenamiento (Kaggle o Colab): el usuario carga el JSON de resultados y ve por época
// la tasa de aprendizaje, el error, la exactitud y si el test cumple las metas.
import React, { useMemo, useRef, useState } from "react";
import { CheckCircle2, XCircle, MinusCircle, LineChart as LineIcon, Upload, Trash2 } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { RESULTS_STORAGE_KEY, TARGETS, parseResults, passes, type Experiment, type ResultsFile } from "@/lib/visionTraining";
import { LabCard as Card } from "./LabCard";

function loadStored(): ResultsFile | null {
  try {
    const t = localStorage.getItem(RESULTS_STORAGE_KEY);
    return t ? parseResults(t) : null;
  } catch {
    return null;
  }
}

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

const TrainingRunsCard: React.FC = () => {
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

  return (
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
  );
};

export default TrainingRunsCard;
