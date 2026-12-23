import { useMemo } from 'react'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AlertTriangle, CheckCircle2, Info, Users } from 'lucide-react'
import type { DashboardData, SimulatorPrediction, TempBinKey } from '../types/dashboard'

export interface SimulatorState {
  branch: string
  hour: number
  tempBin: TempBinKey
  isWeekend: boolean
  isHoliday: boolean
  capacityPerStaff: number
  scheduledStaff: number
}

interface SimulatorViewProps {
  data: DashboardData
  state: SimulatorState
  onChange: (next: SimulatorState) => void
}

export function SimulatorView({ data, state, onChange }: SimulatorViewProps) {
  const scenarioKey = `${state.branch}|${state.hour}|${state.tempBin}|${state.isWeekend ? 1 : 0}|${state.isHoliday ? 1 : 0}`
  const prediction: SimulatorPrediction = data.simulator.grid[scenarioKey] ?? {
    rf: 0,
    rf_p10: 0,
    rf_p90: 0,
    nn: 0,
    lr: 0,
    dt: 0,
    obs_mean: null,
    obs_n: 0,
  }

  const tempProfile = data.simulator.temp_bins.find((t) => t.key === state.tempBin) ?? data.simulator.temp_bins[1]
  const branchProfile = data.branches.find((b) => b.name === state.branch) ?? data.branches[0]

  const totalCapacity = state.scheduledStaff * state.capacityPerStaff
  const recommendedStaff = Math.max(1, Math.ceil(prediction.rf / state.capacityPerStaff))
  const peakSafeStaff = Math.max(1, Math.ceil(prediction.rf_p90 / state.capacityPerStaff))
  const utilizationPct = totalCapacity > 0 ? (prediction.rf / totalCapacity) * 100 : 0
  const isPeakHour = (state.hour >= 9 && state.hour <= 11) || (state.hour >= 16 && state.hour <= 19)

  const riskStatus =
    utilizationPct > 100
      ? {
          label: 'Overflow Risk',
          tone: 'border-red-200 bg-red-50/70 text-red-900',
          badge: 'bg-red-100 text-red-800',
          icon: AlertTriangle,
          detail: `Predicted demand exceeds shift capacity by ${(prediction.rf - totalCapacity).toFixed(1)} rentals/hr. Add at least ${Math.max(1, recommendedStaff - state.scheduledStaff)} staff member(s).`,
        }
      : utilizationPct >= 80
        ? {
            label: 'High Utilization',
            tone: 'border-amber-200 bg-amber-50/70 text-amber-950',
            badge: 'bg-amber-100 text-amber-800',
            icon: Info,
            detail: `Operating near threshold (${utilizationPct.toFixed(0)}% load). Upper 90th-percentile tree estimate is ${prediction.rf_p90.toFixed(1)}/hr (${peakSafeStaff} staff for P90 buffer).`,
          }
        : {
            label: 'Balanced Capacity',
            tone: 'border-emerald-200 bg-emerald-50/70 text-emerald-950',
            badge: 'bg-emerald-100 text-emerald-800',
            icon: CheckCircle2,
            detail: `Comfortable staffing margin (${(totalCapacity - prediction.rf).toFixed(1)} rentals/hr spare capacity at ${utilizationPct.toFixed(0)}% load).`,
          }

  const RiskIcon = riskStatus.icon

  // Full 15-hour shift forecast curve for the currently configured branch + weather + calendar
  const dayCurve = useMemo(() => {
    return data.simulator.hours.map((h) => {
      const k = `${state.branch}|${h}|${state.tempBin}|${state.isWeekend ? 1 : 0}|${state.isHoliday ? 1 : 0}`
      const p = data.simulator.grid[k]
      return {
        hour: h,
        label: `${String(h).padStart(2, '0')}:00`,
        rf: p?.rf ?? 0,
        band: [p?.rf_p10 ?? 0, p?.rf_p90 ?? 0] as [number, number],
        nn: p?.nn ?? 0,
        lr: p?.lr ?? 0,
        obs_mean: p?.obs_mean ?? null,
        isSelected: h === state.hour,
      }
    })
  }, [data, state.branch, state.tempBin, state.isWeekend, state.isHoliday, state.hour])

  const maxDayRf = Math.max(...dayCurve.map((d) => d.rf))
  const overflowHoursCount = dayCurve.filter((d) => d.rf > totalCapacity).length

  // Compute transparent scenario drivers relative to network baseline
  const baseline = data.overview.all_branches.mean_rentals
  const branchDelta = branchProfile.mean_rentals - baseline
  const topDrivers = useMemo(() => {
    const neutralKey = `${state.branch}|14|Warm|0|0`
    const neutralRf = data.simulator.grid[neutralKey]?.rf ?? branchProfile.mean_rentals
    const hourOnlyKey = `${state.branch}|${state.hour}|Warm|0|0`
    const hourEffect = (data.simulator.grid[hourOnlyKey]?.rf ?? neutralRf) - neutralRf
    const tempOnlyKey = `${state.branch}|${state.hour}|${state.tempBin}|0|0`
    const tempEffect = (data.simulator.grid[tempOnlyKey]?.rf ?? neutralRf) - (data.simulator.grid[hourOnlyKey]?.rf ?? neutralRf)
    const wkndKey = `${state.branch}|${state.hour}|${state.tempBin}|${state.isWeekend ? 1 : 0}|0`
    const wkndEffect = (data.simulator.grid[wkndKey]?.rf ?? neutralRf) - (data.simulator.grid[tempOnlyKey]?.rf ?? neutralRf)
    const holEffect = prediction.rf - (data.simulator.grid[wkndKey]?.rf ?? neutralRf)

    return [
      {
        label: `Branch baseline (${state.branch})`,
        value: branchDelta,
        note: `Avg ${branchProfile.mean_rentals.toFixed(1)} vs network ${baseline.toFixed(1)}/hr`,
      },
      {
        label: `Hour & Peak Window (${String(state.hour).padStart(2, '0')}:00)`,
        value: hourEffect,
        note: isPeakHour ? 'Inside 09–11 / 16–19 peak window' : 'Off-peak operating hour',
      },
      {
        label: `Temperature Bin (${tempProfile.label})`,
        value: tempEffect,
        note: `Typical ${tempProfile.typical_temp_c}°C (${tempProfile.typical_season})`,
      },
      {
        label: state.isWeekend ? 'Saudi Weekend (Fri–Sat)' : 'Workday (Sun–Thu)',
        value: wkndEffect,
        note: state.isWeekend ? 'Friday/Saturday traffic dip' : 'Standard weekday baseline',
      },
      {
        label: state.isHoliday ? 'Public Holiday (Yes)' : 'Non-Holiday',
        value: holEffect,
        note: state.isHoliday ? 'Holiday attendance reduction' : 'Regular non-holiday schedule',
      },
    ]
  }, [data, state, branchProfile, baseline, branchDelta, isPeakHour, tempProfile, prediction.rf])

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Control Column */}
      <aside className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            Shift Scenario Controls
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Powered directly by the trained Random Forest model (R² = 0.9137) across 900 pre-evaluated operating scenarios.
          </p>
        </div>

        {/* Branch */}
        <div>
          <label htmlFor="sim-branch" className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
            Library Branch
          </label>
          <select
            id="sim-branch"
            value={state.branch}
            onChange={(e) => onChange({ ...state, branch: e.target.value })}
            className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-100"
          >
            {data.simulator.branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        {/* Operating Hour */}
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="sim-hour" className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Operating Hour
            </label>
            <div className="flex items-center gap-2">
              <span className="font-mono-tabular text-sm font-semibold text-[#1E3A8A]">
                {String(state.hour).padStart(2, '0')}:00
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                  isPeakHour ? 'bg-blue-50 text-[#1E3A8A]' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {isPeakHour ? 'Peak' : 'Off-Peak'}
              </span>
            </div>
          </div>
          <input
            id="sim-hour"
            type="range"
            min={8}
            max={22}
            step={1}
            value={state.hour}
            onChange={(e) => onChange({ ...state, hour: Number(e.target.value) })}
            className="editorial-range mt-2.5 w-full"
          />
          <div className="mt-1 flex justify-between text-[11px] text-slate-400 tabular-nums">
            <span>08:00</span>
            <span>11:00</span>
            <span>15:00</span>
            <span>19:00</span>
            <span>22:00</span>
          </div>
        </div>

        {/* Temperature Bin */}
        <div>
          <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
            Temperature Regime
          </span>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5">
            {data.simulator.temp_bins.map((tb) => {
              const active = tb.key === state.tempBin
              return (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => onChange({ ...state, tempBin: tb.key })}
                  className={`rounded-md border px-2 py-2 text-center text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div>{tb.key}</div>
                  <div className={`mt-0.5 text-[10px] tabular-nums ${active ? 'text-blue-200' : 'text-slate-400'}`}>
                    {tb.typical_temp_c}°C
                  </div>
                </button>
              )
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
            Median weather profile: {tempProfile.typical_temp_c}°C · {tempProfile.typical_humidity}% humidity · {tempProfile.typical_season}
          </p>
        </div>

        {/* Calendar Toggles */}
        <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-slate-200 p-2.5 hover:bg-slate-50">
            <input
              type="checkbox"
              checked={state.isWeekend}
              onChange={(e) => onChange({ ...state, isWeekend: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#2563EB]"
            />
            <div>
              <div className="text-xs font-semibold text-slate-800">Saudi Weekend</div>
              <div className="text-[11px] text-slate-500">Fri–Sat schedule</div>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-slate-200 p-2.5 hover:bg-slate-50">
            <input
              type="checkbox"
              checked={state.isHoliday}
              onChange={(e) => onChange({ ...state, isHoliday: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#2563EB]"
            />
            <div>
              <div className="text-xs font-semibold text-slate-800">Public Holiday</div>
              <div className="text-[11px] text-slate-500">Holiday = Yes</div>
            </div>
          </label>
        </div>

        {/* Staffing Capacity Controls */}
        <div className="space-y-4 border-t border-slate-100 pt-4">
          <div>
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="sim-cap" className="font-semibold uppercase tracking-wider text-slate-500">
                Staff Throughput
              </label>
              <span className="tabular-nums font-semibold text-slate-900">
                {state.capacityPerStaff} rentals / staff / hr
              </span>
            </div>
            <input
              id="sim-cap"
              type="range"
              min={10}
              max={35}
              step={1}
              value={state.capacityPerStaff}
              onChange={(e) => onChange({ ...state, capacityPerStaff: Number(e.target.value) })}
              className="editorial-range mt-2 w-full"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="sim-staff" className="font-semibold uppercase tracking-wider text-slate-500">
                Scheduled Staff on Shift
              </label>
              <span className="tabular-nums font-semibold text-slate-900">
                {state.scheduledStaff} staff ({totalCapacity} cap/hr)
              </span>
            </div>
            <input
              id="sim-staff"
              type="range"
              min={1}
              max={8}
              step={1}
              value={state.scheduledStaff}
              onChange={(e) => onChange({ ...state, scheduledStaff: Number(e.target.value) })}
              className="editorial-range mt-2 w-full"
            />
          </div>
        </div>
      </aside>

      {/* Right Forecast & Diagnostics Column */}
      <div className="space-y-6 lg:col-span-8">
        {/* Primary Prediction & Overflow Status */}
        <section className={`rounded-lg border p-6 ${riskStatus.tone}`}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${riskStatus.badge}`}>
                  <RiskIcon className="h-3.5 w-3.5" />
                  {riskStatus.label}
                </span>
                <span className="text-xs font-medium opacity-75">
                  {state.branch} · {String(state.hour).padStart(2, '0')}:00
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="tabular-nums text-4xl font-bold tracking-tight">
                  {prediction.rf.toFixed(1)}
                </span>
                <span className="text-sm font-medium opacity-80">predicted rentals / hr</span>
                <span className="tabular-nums text-xs opacity-75">
                  (100-tree P10–P90: {prediction.rf_p10.toFixed(0)}–{prediction.rf_p90.toFixed(0)})
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed opacity-90">{riskStatus.detail}</p>
            </div>

            <div className="grid shrink-0 grid-cols-2 gap-3 rounded-md border border-black/10 bg-white/85 p-3.5 text-slate-900">
              <div>
                <div className="text-[11px] font-medium text-slate-500">Recommended</div>
                <div className="mt-0.5 flex items-center gap-1 tabular-nums text-lg font-bold text-[#1E3A8A]">
                  <Users className="h-4 w-4" />
                  {recommendedStaff} staff
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">Load / Util.</div>
                <div className="mt-0.5 tabular-nums text-lg font-bold text-slate-900">
                  {utilizationPct.toFixed(0)}%
                </div>
              </div>
              <div className="col-span-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500 tabular-nums">
                {prediction.obs_mean !== null
                  ? `Historical slice avg: ${prediction.obs_mean.toFixed(1)}/hr (n = ${prediction.obs_n} exact hours)`
                  : 'No exact historical slice match for this rare combination'}
              </div>
            </div>
          </div>
        </section>

        {/* Full-Day Forecast vs Capacity Curve */}
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h3 className="text-base font-semibold tracking-tight text-slate-900">
                Full-Day Forecast vs. Shift Capacity ({state.branch})
              </h3>
              <p className="text-xs text-slate-500 tabular-nums">
                Peak day demand: {maxDayRf.toFixed(1)}/hr · {overflowHoursCount} of 15 hours exceed current {totalCapacity}/hr shift capacity
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-4 rounded-sm bg-[#1E3A8A]" /> RF Forecast
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-red-500" /> Shift Capacity
              </span>
            </div>
          </div>

          <div className="mt-4 h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={dayCurve} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={{ stroke: '#CBD5E1' }} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={false}
                  width={38}
                  domain={[0, Math.ceil((Math.max(maxDayRf, totalCapacity) * 1.12) / 10) * 10]}
                />
                <ReferenceLine
                  y={totalCapacity}
                  stroke="#DC2626"
                  strokeDasharray="5 4"
                  strokeWidth={1.75}
                  label={{ value: `Cap: ${totalCapacity}/hr`, position: 'insideTopRight', fill: '#DC2626', fontSize: 11 }}
                />
                <ReferenceLine
                  x={`${String(state.hour).padStart(2, '0')}:00`}
                  stroke="#2563EB"
                  strokeDasharray="2 2"
                  strokeWidth={1.5}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null
                    const d = payload[0].payload as (typeof dayCurve)[number]
                    return (
                      <div className="rounded-md border border-slate-200 bg-white px-3 py-2 shadow-sm text-xs tabular-nums">
                        <div className="font-semibold text-slate-900">{d.label}</div>
                        <div className="mt-1 space-y-0.5 text-slate-600">
                          <div>Random Forest: <strong className="text-[#1E3A8A]">{d.rf.toFixed(1)}/hr</strong> (P10–P90: {d.band[0].toFixed(0)}–{d.band[1].toFixed(0)})</div>
                          <div>Keras NN: {d.nn.toFixed(1)}/hr · Linear Reg: {d.lr.toFixed(1)}/hr</div>
                          {d.obs_mean !== null && <div>Observed avg: {d.obs_mean.toFixed(1)}/hr</div>}
                        </div>
                      </div>
                    )
                  }}
                />
                <Area type="monotone" dataKey="band" fill="#BFDBFE" fillOpacity={0.35} stroke="none" isAnimationActive={false} />
                <Line
                  type="monotone"
                  dataKey="rf"
                  stroke="#1E3A8A"
                  strokeWidth={2.25}
                  dot={{ r: 3, fill: '#2563EB', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Cross-Model Consensus & Feature Drivers */}
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold tracking-tight text-slate-900">
              Cross-Model Scenario Consensus
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Predictions from all 4 trained models on the exact standardized feature vector.
            </p>
            <div className="mt-4 space-y-2.5">
              {[
                { label: 'Random Forest (Primary)', val: prediction.rf, r2: 'R² 0.9137', primary: true },
                { label: 'Neural Network (Keras)', val: prediction.nn, r2: `R² ${data.models.metrics.find((m) => m.key === 'nn')?.r2.toFixed(4)}`, primary: false },
                { label: 'Linear Regression', val: prediction.lr, r2: 'R² 0.8627', primary: false },
                { label: 'Decision Tree', val: prediction.dt, r2: 'R² 0.8442', primary: false },
              ].map((m) => (
                <div
                  key={m.label}
                  className={`flex items-center justify-between rounded-md border px-3 py-2 text-xs ${
                    m.primary ? 'border-blue-200 bg-blue-50/50' : 'border-slate-100 bg-slate-50/40'
                  }`}
                >
                  <div>
                    <div className="font-medium text-slate-900">{m.label}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">{m.r2}</div>
                  </div>
                  <div className="tabular-nums text-base font-semibold text-[#1E3A8A]">
                    {m.val.toFixed(1)} <span className="text-[11px] font-normal text-slate-500">/hr</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold tracking-tight text-slate-900">
              Active Scenario Feature Drivers
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Incremental Random Forest effect of each active shift setting.
            </p>
            <div className="mt-4 space-y-2.5">
              {topDrivers.map((d) => {
                const isPos = d.value >= 0.1
                const isNeg = d.value <= -0.1
                return (
                  <div key={d.label} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                    <div>
                      <div className="text-xs font-medium text-slate-800">{d.label}</div>
                      <div className="text-[11px] text-slate-500">{d.note}</div>
                    </div>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 font-mono-tabular text-xs font-semibold ${
                        isPos
                          ? 'bg-blue-50 text-[#1E3A8A]'
                          : isNeg
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-slate-50 text-slate-400'
                      }`}
                    >
                      {d.value > 0 ? '+' : ''}
                      {d.value.toFixed(1)}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
