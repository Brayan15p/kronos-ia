/* © 2026 Brayan Andrés Pedraza Céspedes — Kronos IA. Autoría y reglas para agentes de IA: AGENTS.md */
// Reporte de la sesión de Vision AI: solo operaciones de ensamble (therbligs, ciclos y tiempos).
// La ergonomía (RULA/REBA) y el análisis facial ya no forman parte de Vision AI.
import React from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { VisionSession } from './types';
import { THERBLIG_INFO, downloadCSV } from './utils';
import type { DetectedCycle } from '@/lib/cycleDetector';
import { sessionStats } from '@/lib/visionStats';
import { withPdfSafeText, lastTableY } from '@/lib/pdf';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface Props {
  session: VisionSession;
  cycles?: DetectedCycle[];
  operatorName?: string;
}

function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

function fmtDate(ts: number): string {
  return new Date(ts).toLocaleString('es-CO');
}

const VisionReport: React.FC<Props> = ({ session, cycles = [], operatorName = 'Operario' }) => {
  const st = sessionStats(session, cycles);
  const fmtS = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)} s`);

  const byType: Record<string, number> = {};
  session.therbligs.forEach(e => { byType[e.type] = (byType[e.type] || 0) + e.duration; });
  const therbligRows = Object.entries(byType).sort((a, b) => b[1] - a[1]);

  const exportPDF = () => {
    const doc = withPdfSafeText(new jsPDF());
    const pw = doc.internal.pageSize.getWidth();
    doc.setFontSize(20);
    doc.setTextColor(0, 210, 238);
    doc.text('KRONOS VISION AI — Operaciones de ensamble', pw / 2, 18, { align: 'center' });
    doc.setFontSize(9);
    doc.setTextColor(120, 130, 140);
    doc.text(`Operario: ${operatorName}  ·  ${fmtDate(session.startTime)}  ·  Duración: ${fmtTime(st.durationMs)}`, pw / 2, 26, { align: 'center' });

    let y = 36;
    doc.setFontSize(13);
    doc.setTextColor(60, 60, 70);
    doc.text('Resumen', 14, y);
    y += 6;
    autoTable(doc, {
      startY: y,
      head: [['Indicador', 'Valor']],
      body: [
        ['Ciclos detectados', String(st.nCycles)],
        ['Tiempo de ciclo promedio', fmtS(st.meanCycleS)],
        ['Ciclo más corto / más largo', `${fmtS(st.minCycleS)} / ${fmtS(st.maxCycleS)}`],
        ['Variabilidad del ciclo (CV)', st.cycleCvPct == null ? '—' : `${st.cycleCvPct.toFixed(1)} %`],
        ['Eficiencia (therbligs productivos)', `${st.effPct}%`],
        ['Eventos therblig', String(session.therbligs.length)],
        ['Duración de la sesión', fmtTime(st.durationMs)],
      ],
      theme: 'striped',
      headStyles: { fillColor: [0, 180, 210] },
      styles: { fontSize: 9 },
    });
    y = lastTableY(doc) + 10;

    if (cycles.length) {
      doc.setFontSize(13);
      doc.text('Ciclos', 14, y);
      y += 6;
      autoTable(doc, {
        startY: y,
        head: [['#', 'Inicio', 'Fin', 'Duración']],
        body: cycles.map((c, i) => [String(i + 1), fmtTime(c.start - session.startTime), fmtTime(c.end - session.startTime), `${c.duration.toFixed(1)} s`]),
        theme: 'striped',
        headStyles: { fillColor: [0, 180, 210] },
        styles: { fontSize: 8 },
      });
      y = lastTableY(doc) + 10;
    }

    if (y > 220) { doc.addPage(); y = 20; }
    doc.setFontSize(13);
    doc.text('Therbligs', 14, y);
    y += 6;
    autoTable(doc, {
      startY: y,
      head: [['Código', 'Descripción', 'Tipo', 'Tiempo', '% del total']],
      body: therbligRows.map(([type, ms]) => [
        type,
        THERBLIG_INFO[type]?.label || type,
        THERBLIG_INFO[type]?.efficient ? 'Eficiente' : 'Ineficiente',
        fmtTime(ms),
        `${Math.round((ms / (st.totalTherbligMs || 1)) * 100)}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [0, 180, 210] },
      styles: { fontSize: 8 },
    });

    doc.setFontSize(7);
    doc.setTextColor(150, 150, 150);
    doc.text('Generado por KRONOS.AI — Vision AI', pw / 2, 290, { align: 'center' });
    doc.save(`kronos_vision_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const exportCSV = () => {
    downloadCSV(
      `kronos_vision_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Inicio', 'Duracion (s)', 'Mano', 'Therblig', 'Descripcion', 'Eficiente'],
      session.therbligs.map(e => [
        fmtTime(e.startTime - session.startTime),
        (e.duration / 1000).toFixed(2),
        e.hand,
        e.type,
        THERBLIG_INFO[e.type]?.label || e.type,
        THERBLIG_INFO[e.type]?.efficient ? 'si' : 'no',
      ]),
    );
  };

  const canExport = session.therbligs.length > 0 || cycles.length > 0;

  return (
    <div className="glass-card p-4 space-y-3">
      <h3 className="font-display font-bold text-sm text-foreground">Exportar sesión</h3>
      {canExport ? (
        <>
          <div className="grid grid-cols-2 gap-2 text-center">
            {[
              { label: 'Ciclos', value: String(st.nCycles), color: '#22d3ee' },
              { label: 'Ciclo prom.', value: fmtS(st.meanCycleS), color: '#22d3ee' },
              { label: 'Variabilidad', value: st.cycleCvPct == null ? '—' : `${st.cycleCvPct.toFixed(0)} %`, color: st.cycleCvPct != null && st.cycleCvPct <= 10 ? '#34d399' : '#fbbf24' },
              { label: 'Eficiencia', value: `${st.effPct}%`, color: st.effPct >= 70 ? '#34d399' : st.effPct >= 40 ? '#fbbf24' : '#f43f5e' },
              { label: 'Therbligs', value: String(session.therbligs.length), color: '#94a3b8' },
              { label: 'Duración', value: fmtTime(st.durationMs), color: '#94a3b8' },
            ].map(({ label, value, color }) => (
              <div key={label} className="p-2 rounded-lg bg-white/[0.04] border border-white/[0.06]">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="text-lg font-mono font-bold" style={{ color }}>{value}</p>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <button onClick={exportPDF} className="btn-primary-glass flex-1 flex items-center justify-center gap-1.5 text-xs">
              <FileDown className="w-3.5 h-3.5" /> PDF
            </button>
            <button onClick={exportCSV} className="btn-secondary-glass flex-1 flex items-center justify-center gap-1.5 text-xs">
              <FileSpreadsheet className="w-3.5 h-3.5" /> CSV
            </button>
          </div>
        </>
      ) : (
        <p className="text-xs text-muted-foreground text-center py-3">Inicia una sesión para habilitar el exportador.</p>
      )}
    </div>
  );
};

export default VisionReport;
