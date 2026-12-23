import { useMemo, useState } from 'react'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { BranchSummary, DashboardData } from '../types/dashboard'

interface OverviewViewProps {
  data: DashboardData
  selectedBranch: string
  onSelectBranch: (branch: string) => void
}

function getHeatColor(value: number | null, minVal: number, maxVal: number): { bg: string; text: string } {
  if (value === null) return { bg: '#F8FAFC', text: '#94A3B8' }
  const ratio = maxVal > minVal ? Math.max(0, Math.min(1, (value - minVal) / (maxVal - minVal))) : 0.5
  if (ratio < 0.18) return { bg: '#F1F5F9', text: '#334155' }
  if (ratio < 0.36) return { bg: '#DBEAFE', text: '#1E3A8A' }
  if (ratio < 0.56) return { bg: '#93C5FD', text: '#1E3A8A' }
  if (ratio < 0.78) return { bg: '#2563EB', text: '#FFFFFF' }
  return { bg: '#1E3A8A', text: '#FFFFFF' }
}

export function OverviewView({ data, selectedBranch, onSelectBranch }: OverviewViewProps) {
  const [distMode, setDistMode] = useState<'season' | 'temp'>('season')
  const [hoveredCell, setHoveredCell] = useState<{ day: string; hour: number; mean: number | null; count: number } | null>(null)

  const branchOptions = useMemo(
    () => [data.overview.all_branches, ...data.branches],
    [data]
  )

  const activeSummary: BranchSummary = useMemo(() => {
    if (selectedBranch === 'All Branches') return data.overview.all_branches
    return data.branches.find((b) => b.name === selectedBranch) ?? data.overview.all_branches
  }, [data, selectedBranch])

  const { heatMin, heatMax } = useMemo(() => {
    const vals: number[] = []
    for (const row of activeSummary.heatmap) {
      for (const cell of row.cells) {
        if (cell.mean !== null) vals.push(cell.mean)
      }
    }
    return {
      heatMin: vals.length ? Math.min(...vals) : 0,
      heatMax: vals.length ? Math.max(...vals) : 100,
    }
  }, [activeSummary])

  const hourlyChartData = useMemo(
    () =>
      activeSummary.hourly.map((h) => ({
        ...h,
        iqrRange: [h.p25, h.p75] as [number, number],
      })),
    [activeSummary]
  )

  const peakLiftPct =
    activeSummary.off_peak_avg > 0
      ? ((activeSummary.peak_window_avg - activeSummary.off_peak_avg) / activeSummary.off_peak_avg) * 100
      : 0

  const holidayDropPct =
    data.overview.non_holiday_avg > 0
      ? ((data.overview.holiday_avg - data.overview.non_holiday_avg) / data.overview.non_holiday_avg) * 100
      : 0

  const maxBranchMean = Math.max(...data.branches.map((b) => b.mean_rentals))
  const distRows =
    distMode === 'season'
      ? activeSummary.seasons.filter((s) => s.season !== 'Unknown')
      : activeSummary.temperature_bins

  const maxDistMean = Math.max(...distRows.map((d) => d.mean), 1)

  return (
    <div className="space-y-6">
      {/* Branch selector pills */}
      <section aria-label="Branch filter" className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Branch Scope
        </span>
        {branchOptions.map((b) => {
          const isActive = b.name === activeSummary.name
          return (
            <button
              key={b.name}
              type="button"
              onClick={() => onSelectBranch(b.name)}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <span>{b.name}</span>
              <span
                className={`tabular-nums text-xs ${
                  isActive ? 'text-blue-200' : 'text-slate-400'
                }`}
              >
                {b.mean_rentals.toFixed(1)}/hr
              </span>
            </button>
          )
        })}
      </section>

      {/* Editorial KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Mean Hourly Demand
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="tabular-nums text-3xl font-semibold tracking-tight text-slate-900">
              {activeSummary.mean_rentals.toFixed(1)}
            </span>
            <span className="text-sm text-slate-500">rentals / hr</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            Median {activeSummary.median_rentals.toFixed(0)} · σ = {activeSummary.std_rentals.toFixed(1)} · range {activeSummary.min_rentals}–{activeSummary.max_rentals}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Peak Window Intensity
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="tabular-nums text-3xl font-semibold tracking-tight text-[#1E3A8A]">
              {activeSummary.peak_window_avg.toFixed(1)}
            </span>
            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-[#1E3A8A] tabular-nums">
              +{peakLiftPct.toFixed(0)}% vs off-peak
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            Busiest hour {activeSummary.peak_hour_label} ({activeSummary.peak_hour_avg.toFixed(1)}/hr) · Off-peak {activeSummary.off_peak_avg.toFixed(1)}/hr
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Observed Rental Volume
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="tabular-nums text-3xl font-semibold tracking-tight text-slate-900">
              {activeSummary.total_rentals.toLocaleString()}
            </span>
            <span className="text-sm text-slate-500">books</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            Across {activeSummary.hours_count.toLocaleString()} open-library operating hours
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Holiday & Weekend Effect
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="tabular-nums text-3xl font-semibold tracking-tight text-slate-900">
              {holidayDropPct.toFixed(1)}%
            </span>
            <span className="text-sm text-slate-500">on holidays</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums">
            Holiday {data.overview.holiday_avg.toFixed(1)} vs {data.overview.non_holiday_avg.toFixed(1)} · Fri–Sat {data.overview.weekend_avg.toFixed(1)}/hr
          </div>
        </div>
      </section>

      {/* Main Bimodal Hourly Curve */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">
              Bimodal Hourly Demand Profile — {activeSummary.name}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Mean rentals per operating hour (08:00–22:00) with interquartile range (P25–P75) and shaded peak windows.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#1E3A8A]" />
              Mean rentals/hr
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm bg-[#DBEAFE] border border-[#93C5FD]" />
              IQR (P25–P75)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm bg-blue-50 border border-dashed border-blue-300" />
              Peak windows (09–11, 16–19)
            </span>
          </div>
        </div>

        <div className="mt-5 h-[310px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={hourlyChartData} margin={{ top: 12, right: 16, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <ReferenceArea x1="09:00" x2="11:00" fill="#EFF6FF" fillOpacity={0.9} stroke="#BFDBFE" strokeDasharray="3 3" />
              <ReferenceArea x1="16:00" x2="19:00" fill="#EFF6FF" fillOpacity={0.9} stroke="#BFDBFE" strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: '#475569' }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 12, fill: '#475569' }}
                axisLine={false}
                tickLine={false}
                width={40}
                domain={[0, 'auto']}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const pt = payload[0].payload as BranchSummary['hourly'][number]
                  return (
                    <div className="rounded-md border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm text-xs">
                      <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-1.5">
                        <span className="font-semibold text-slate-900 tabular-nums">{pt.label}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 font-medium ${
                            pt.is_peak ? 'bg-blue-50 text-[#1E3A8A]' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {pt.is_peak ? 'Peak Window' : 'Off-Peak'}
                        </span>
                      </div>
                      <div className="mt-1.5 space-y-1 tabular-nums text-slate-700">
                        <div className="flex justify-between gap-6">
                          <span className="text-slate-500">Mean demand:</span>
                          <span className="font-semibold text-[#1E3A8A]">{pt.mean.toFixed(1)} rentals/hr</span>
                        </div>
                        <div className="flex justify-between gap-6">
                          <span className="text-slate-500">Median (IQR):</span>
                          <span>
                            {pt.median.toFixed(0)} ({pt.p25.toFixed(0)}–{pt.p75.toFixed(0)})
                          </span>
                        </div>
                        <div className="flex justify-between gap-6">
                          <span className="text-slate-500">Sample size:</span>
                          <span>{pt.count} hours</span>
                        </div>
                      </div>
                    </div>
                  )
                }}
              />
              <Area
                type="monotone"
                dataKey="iqrRange"
                fill="#BFDBFE"
                fillOpacity={0.35}
                stroke="none"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="mean"
                stroke="#1E3A8A"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: '#2563EB', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                activeDot={{ r: 5.5, fill: '#1E3A8A', stroke: '#FFFFFF', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Day x Hour Staffing Heatmap */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">
              Day-of-Week × Operating Hour Staffing Matrix (Saudi Week)
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Average hourly rentals across Sunday–Thursday workdays and Friday–Saturday Saudi weekend.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>Low ({heatMin.toFixed(0)})</span>
            <div className="flex overflow-hidden rounded border border-slate-200">
              {['#F1F5F9', '#DBEAFE', '#93C5FD', '#2563EB', '#1E3A8A'].map((hex) => (
                <span key={hex} className="h-3 w-5" style={{ backgroundColor: hex }} />
              ))}
            </div>
            <span>High ({heatMax.toFixed(0)})</span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] border-separate border-spacing-1 text-center text-xs">
            <thead>
              <tr>
                <th className="w-24 text-left font-semibold text-slate-500 pb-1">Day</th>
                {data.simulator.hours.map((h) => {
                  const isPeak = (h >= 9 && h <= 11) || (h >= 16 && h <= 19)
                  return (
                    <th
                      key={h}
                      className={`pb-1 font-medium tabular-nums ${
                        isPeak ? 'text-[#1E3A8A] font-semibold' : 'text-slate-400'
                      }`}
                    >
                      {String(h).padStart(2, '0')}
                    </th>
                  )
                })}
                <th className="w-16 text-right font-semibold text-slate-500 pb-1 pr-1">Avg</th>
              </tr>
            </thead>
            <tbody>
              {activeSummary.heatmap.map((row) => (
                <tr key={row.day}>
                  <td className="text-left font-medium text-slate-700 pr-2 py-0.5">
                    <div className="flex items-center gap-1.5">
                      <span>{row.short_day}</span>
                      {row.is_weekend && (
                        <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Wknd
                        </span>
                      )}
                    </div>
                  </td>
                  {row.cells.map((cell) => {
                    const { bg, text } = getHeatColor(cell.mean, heatMin, heatMax)
                    return (
                      <td
                        key={`${row.day}-${cell.hour}`}
                        onMouseEnter={() =>
                          setHoveredCell({ day: row.day, hour: cell.hour, mean: cell.mean, count: cell.count })
                        }
                        onMouseLeave={() => setHoveredCell(null)}
                        className="cursor-default rounded py-2 font-medium tabular-nums transition-transform hover:scale-[1.04]"
                        style={{ backgroundColor: bg, color: text }}
                        title={`${row.day} ${String(cell.hour).padStart(2, '0')}:00 — ${cell.mean ?? 'N/A'} avg (${cell.count} hrs)`}
                      >
                        {cell.mean !== null ? Math.round(cell.mean) : '—'}
                      </td>
                    )
                  })}
                  <td className="text-right font-semibold text-slate-700 tabular-nums pr-1">
                    {row.mean.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs text-slate-500">
          {hoveredCell ? (
            <span className="tabular-nums text-slate-700">
              <strong className="text-slate-900">
                {hoveredCell.day} · {String(hoveredCell.hour).padStart(2, '0')}:00
              </strong>{' '}
              — {hoveredCell.mean !== null ? `${hoveredCell.mean.toFixed(1)} avg rentals/hr` : 'No records'} ({hoveredCell.count} observed hours)
            </span>
          ) : (
            <span>Hover any cell to inspect exact Day × Hour averages and observed hour counts. Peak columns are highlighted in navy.</span>
          )}
          <span className="hidden sm:inline tabular-nums">Branch: {activeSummary.name}</span>
        </div>
      </section>

      {/* Bottom 2-column row: Season/Temp Distributions + Branch/Membership Breakdown */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold tracking-tight text-slate-900">
                Climate & Seasonal Demand
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Temperature correlates negatively with demand (r = −0.27); cooler periods drive higher foot traffic.
              </p>
            </div>
            <div className="inline-flex shrink-0 rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDistMode('season')}
                className={`whitespace-nowrap rounded px-2.5 py-1 font-medium transition-colors ${
                  distMode === 'season' ? 'bg-white text-[#1E3A8A] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Season
              </button>
              <button
                type="button"
                onClick={() => setDistMode('temp')}
                className={`whitespace-nowrap rounded px-2.5 py-1 font-medium transition-colors ${
                  distMode === 'temp' ? 'bg-white text-[#1E3A8A] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Temp Bin
              </button>
            </div>
          </div>

          <div className="mt-5 space-y-3.5">
            {distRows.map((item) => {
              const label = 'season' in item ? item.season : item.label
              const pct = (item.mean / maxDistMean) * 100
              return (
                <div key={label} className="space-y-1">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-medium text-slate-800">{label}</span>
                    <span className="tabular-nums text-slate-600">
                      <strong className="text-slate-900">{item.mean.toFixed(1)}</strong>/hr{' '}
                      <span className="text-slate-400">
                        (med {item.median.toFixed(0)} · IQR {item.p25.toFixed(0)}–{item.p75.toFixed(0)} · n={item.count})
                      </span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-[#2563EB]"
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-baseline justify-between">
            <div>
              <h3 className="text-base font-semibold tracking-tight text-slate-900">
                Branch Volume Ranking & Membership Mix
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Click any branch row to filter the entire Overview tab.
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {data.branches.map((b) => {
              const isSelected = b.name === activeSummary.name
              const pct = (b.mean_rentals / maxBranchMean) * 100
              return (
                <button
                  key={b.name}
                  type="button"
                  onClick={() => onSelectBranch(isSelected ? 'All Branches' : b.name)}
                  className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
                    isSelected
                      ? 'border-[#2563EB] bg-blue-50/50'
                      : 'border-slate-100 hover:border-slate-200 hover:bg-slate-50/80'
                  }`}
                >
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-medium text-slate-900">{b.name}</span>
                    <span className="tabular-nums text-slate-600">
                      <strong className="text-[#1E3A8A]">{b.mean_rentals.toFixed(1)}</strong>/hr ·{' '}
                      {b.total_rentals.toLocaleString()} total
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${isSelected ? 'bg-[#1E3A8A]' : 'bg-[#60A5FA]'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              )
            })}
          </div>

          <div className="mt-4 border-t border-slate-100 pt-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Dominant Membership Mix ({activeSummary.name})
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {activeSummary.membership
                .filter((m) => m.type !== 'Unknown')
                .map((m) => (
                  <div key={m.type} className="rounded border border-slate-100 bg-slate-50/70 px-2.5 py-2">
                    <div className="text-[11px] text-slate-500">{m.type}</div>
                    <div className="mt-0.5 tabular-nums text-sm font-semibold text-slate-900">
                      {m.mean.toFixed(1)}/hr
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
