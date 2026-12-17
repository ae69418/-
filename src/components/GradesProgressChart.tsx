import { useMemo, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import type { Grade } from '../types/madrasati.ts';
import { formatArabicDate } from './UiPrimitives.tsx';

const LINE_PALETTE = ['#2563eb', '#10b981', '#7c3aed', '#f59e0b', '#e11d48', '#0d9488'];

export function GradesProgressChart({ grades }: { grades: Grade[] }) {
  const subjects = useMemo(
    () => Array.from(new Set(grades.map((g) => g.subject))).sort(),
    [grades],
  );
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [activePointId, setActivePointId] = useState<string | null>(null);

  const sortedGrades = useMemo(
    () => [...grades].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)),
    [grades],
  );

  const filtered = useMemo(
    () =>
      selectedSubject === 'all'
        ? sortedGrades
        : sortedGrades.filter((g) => g.subject === selectedSubject),
    [sortedGrades, selectedSubject],
  );

  if (grades.length === 0) {
    return null;
  }

  const width = 560;
  const height = 210;
  const padLeft = 24;
  const padRight = 38;
  const padTop = 18;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const seriesSubjects =
    selectedSubject === 'all' ? subjects : subjects.filter((s) => s === selectedSubject);

  const uniqueDates = Array.from(new Set(filtered.map((g) => g.date))).sort();
  const dateIndexMap = new Map(uniqueDates.map((d, idx) => [d, idx]));

  const xForDate = (date: string, fallbackIndex: number, total: number) => {
    if (selectedSubject !== 'all') {
      if (total <= 1) return padLeft + innerW / 2;
      return padLeft + (fallbackIndex / (total - 1)) * innerW;
    }
    const idx = dateIndexMap.get(date) ?? 0;
    if (uniqueDates.length <= 1) return padLeft + innerW / 2;
    return padLeft + (idx / (uniqueDates.length - 1)) * innerW;
  };

  const yForPct = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    return padTop + innerH - (clamped / 100) * innerH;
  };

  const activeGrade =
    filtered.find((g) => g.id === activePointId) || filtered[filtered.length - 1];

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              تطور الدرجات خلال العام
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              اضغط على أي نقطة لعرض تفاصيل التقييم
            </p>
          </div>
        </div>

        <select
          value={selectedSubject}
          onChange={(e) => {
            setSelectedSubject(e.target.value);
            setActivePointId(null);
          }}
          aria-label="تصفية الرسم البياني حسب المادة"
          className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100"
        >
          <option value="all">كل المواد</option>
          {subjects.map((sub) => (
            <option key={sub} value={sub}>
              {sub}
            </option>
          ))}
        </select>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label="رسم بياني خطي لتطور درجات الطالب"
        >
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = yForPct(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                  strokeWidth="1"
                />
                <text
                  x={width - padRight + 8}
                  y={y + 4}
                  fontSize="10"
                  fill="currentColor"
                  className="text-slate-400 dark:text-slate-500 font-mono"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          {seriesSubjects.map((sub) => {
            const subIdx = subjects.indexOf(sub);
            const color = LINE_PALETTE[subIdx % LINE_PALETTE.length];
            const pts = filtered
              .filter((g) => g.subject === sub)
              .map((g, i, arr) => {
                const pct = Math.round((g.score / g.maxScore) * 100);
                return {
                  grade: g,
                  pct,
                  x: xForDate(g.date, i, arr.length),
                  y: yForPct(pct),
                };
              });
            if (pts.length === 0) return null;

            const pathD = pts
              .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
              .join(' ');

            const areaD =
              selectedSubject !== 'all' && pts.length > 1
                ? `${pathD} L ${pts[pts.length - 1].x.toFixed(1)} ${yForPct(0).toFixed(1)} L ${pts[0].x.toFixed(1)} ${yForPct(0).toFixed(1)} Z`
                : null;

            return (
              <g key={sub}>
                {areaD && <path d={areaD} fill={color} fillOpacity="0.10" />}
                {pts.length > 1 && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke={color}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {pts.map((p) => {
                  const isActive = activeGrade?.id === p.grade.id;
                  return (
                    <g
                      key={p.grade.id}
                      className="cursor-pointer"
                      onClick={() => setActivePointId(p.grade.id)}
                    >
                      <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={isActive ? '6.5' : '4.5'}
                        fill={isActive ? color : '#ffffff'}
                        stroke={color}
                        strokeWidth="2.5"
                      />
                    </g>
                  );
                })}
              </g>
            );
          })}

          {uniqueDates.length > 0 && (
            <>
              <text
                x={padLeft}
                y={height - 10}
                fontSize="10"
                fill="currentColor"
                className="text-slate-400 dark:text-slate-500"
              >
                {formatArabicDate(uniqueDates[0])}
              </text>
              {uniqueDates.length > 1 && (
                <text
                  x={width - padRight}
                  y={height - 10}
                  textAnchor="end"
                  fontSize="10"
                  fill="currentColor"
                  className="text-slate-400 dark:text-slate-500"
                >
                  {formatArabicDate(uniqueDates[uniqueDates.length - 1])}
                </text>
              )}
            </>
          )}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs">
        {seriesSubjects.map((sub) => {
          const color = LINE_PALETTE[subjects.indexOf(sub) % LINE_PALETTE.length];
          return (
            <button
              key={sub}
              type="button"
              onClick={() => setSelectedSubject(selectedSubject === sub ? 'all' : sub)}
              className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white"
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: color }}
              />
              <span>{sub}</span>
            </button>
          );
        })}
      </div>

      {activeGrade && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-bold text-slate-900 dark:text-slate-100">
              {activeGrade.subject}
            </span>
            <span className="text-slate-500 dark:text-slate-400 mx-1.5">·</span>
            <span className="text-slate-600 dark:text-slate-300">{activeGrade.examType}</span>
            <span className="text-slate-400 mx-1.5">·</span>
            <span className="text-slate-500">{formatArabicDate(activeGrade.date)}</span>
          </div>
          <span className="font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
            {activeGrade.score} / {activeGrade.maxScore} (
            {Math.round((activeGrade.score / activeGrade.maxScore) * 100)}%)
          </span>
        </div>
      )}
    </div>
  );
}
