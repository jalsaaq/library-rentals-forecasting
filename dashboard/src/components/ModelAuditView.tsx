import { useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts'
import type { DashboardData, ModelKey, TestPredictionRecord } from '../types/dashboard'

interface ModelAuditViewProps {
  data: DashboardData
  selectedModel: ModelKey
  onSelectModel: (model: ModelKey) => void
  auditBranch: string
  onSelectAuditBranch: (branch: string) => void
}

export function ModelAuditView({
  data,
  selectedModel,
  onSelectModel,
  auditBranch,
  onSelectAuditBranch,
}: ModelAuditViewProps) {
  const [importanceModel, setImportanceModel] = useState<'rf' | 'dt'>('rf')

  const activeMetric =
    data.models.metrics.find((m) => m.key === selectedModel) ?? data.models.metrics[0]

  const filteredRecords = useMemo(() => {
    const all = data.models.test_predictions
    if (auditBranch === 'All Branches') return all
    return all.filter((r) => r.branch === auditBranch)
  }, [data, auditBranch])

  const scatterPoints = useMemo(
    () =>
      filteredRecords.map((r) => {
        const predicted = r[selectedModel]
        const residual = Number((r.actual - predicted).toFixed(1))
        return {
          ...r,
          predicted,
          residual,
          absError: Math.abs(residual),
        }
      }),
    [filteredRecords, selectedModel]
  )

  const maxAxisVal = useMemo(() => {
    let m = 100
    for (const p of scatterPoints) {
      if (p.actual > m) m = p.actual
      if (p.predicted > m) m = p.predicted
    }
    return Math.ceil(m / 10) * 10
  }, [scatterPoints])

  const residualHistogram = useMemo(() => {
    const binSize = 4
    const minEdge = -28
    const maxEdge = 28
    const bins: Array<{ range: string; center: number; count: number; isCenter: boolean }> = []
    for (let edge = minEdge; edge < maxEdge; edge += binSize) {
      bins.push({
        range: `${edge > 0 ? '+' : ''}${edge} to ${edge + binSize > 0 ? '+' : ''}${edge + binSize}`,
        center: edge + binSize / 2,
        count: 0,
        isCenter: edge >= -4 && edge + binSize <= 4,
      })
    }
    for (const pt of scatterPoints) {
      const clamped = Math.max(minEdge, Math.min(maxEdge - 0.01, pt.residual))
      const idx = Math.floor((clamped - minEdge) / binSize)
      if (bins[idx]) bins[idx].count += 1
    }
    return bins
  }, [scatterPoints])

  const topErrors = useMemo(() => {
    return [...scatterPoints]
      .sort((a, b) => b.absError - a.absError)
      .slice(0, 12)
  }, [scatterPoints])

  const importanceData = data.models.feature_importances[importanceModel].slice(0, 10)

  const sliceStats = useMemo(() => {
    if (!scatterPoints.length) return { mae: 0, rmse: 0, bias: 0 }
    const n = scatterPoints.length
    const mae = scatterPoints.reduce((s, p) => s + p.absError, 0) / n
    const rmse = Math.sqrt(scatterPoints.reduce((s, p) => s + p.residual * p.residual, 0) / n)
    const bias = scatterPoints.reduce((s, p) => s + (p.predicted - p.actual), 0) / n
    return { mae, rmse, bias }
  }, [scatterPoints])

  return (
    <div className="space-y-6">
      {/* Side-by-Side 4-Model Benchmark Table */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">
              Held-Out Test Benchmark (n = {data.meta.test_rows.toLocaleString()} hours · 20% Split)
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Click any model row to inspect its Actual-vs-Predicted scatter, residual distribution, and highest-error timestamps.
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            39 standardized features · seed = 42
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 pr-4">Model</th>
                <th className="py-2.5 pr-4">Configuration</th>
                <th className="py-2.5 px-3 text-right">R²</th>
                <th className="py-2.5 px-3 text-right">MAE</th>
                <th className="py-2.5 px-3 text-right">RMSE</th>
                <th className="py-2.5 px-3 text-right">MedAE</th>
                <th className="py-2.5 pl-3 text-right">P90 |Err|</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.models.metrics.map((m) => {
                const isSelected = m.key === selectedModel
                const isBest = m.key === 'rf'
                return (
                  <tr
                    key={m.key}
                    onClick={() => onSelectModel(m.key)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 pr-4 font-medium text-slate-900">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            isSelected ? 'bg-[#1E3A8A]' : 'bg-slate-300'
                          }`}
                        />
                        <span>{m.name}</span>
                        {isBest && (
                          <span className="rounded bg-[#1E3A8A] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                            Best
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-500">{m.config}</td>
                    <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#1E3A8A]">
                      {m.r2.toFixed(4)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular text-slate-800">
                      {m.mae.toFixed(4)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular text-slate-800">
                      {m.rmse.toFixed(4)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular text-slate-600">
                      {m.medae.toFixed(2)}
                    </td>
                    <td className="py-3 pl-3 text-right font-mono-tabular text-slate-600">
                      {m.p90_abs_err.toFixed(1)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500 tabular-nums">
          Note: Random Forest (0.9137), Linear Regression (0.8627), and Decision Tree (0.8442) reproduce the notebook bit-for-bit; Keras NN reflects minor CPU Adam/oneDNN variance between runs (0.8709 in exported artifact vs. 0.8819 in notebook).
        </p>
      </section>

      {/* Filter Bar for Scatter & Residual Audit */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Inspect Model
          </span>
          {data.models.metrics.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => onSelectModel(m.key)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                m.key === selectedModel
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {m.short_name}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="audit-branch" className="font-semibold uppercase tracking-wider text-slate-500">
            Branch Slice
          </label>
          <select
            id="audit-branch"
            value={auditBranch}
            onChange={(e) => onSelectAuditBranch(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#2563EB] focus:outline-none"
          >
            <option value="All Branches">All Branches ({data.meta.test_rows})</option>
            {data.branches.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Scatter + Residual Histogram Row */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-baseline justify-between">
            <div>
              <h3 className="text-base font-semibold tracking-tight text-slate-900">
                Actual vs. Predicted — {activeMetric.short_name}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                Slice n = {scatterPoints.length} · MAE {sliceStats.mae.toFixed(2)} · RMSE {sliceStats.rmse.toFixed(2)} · dashed line = y = x
              </p>
            </div>
          </div>

          <div className="mt-4 h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 16, left: 0, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  type="number"
                  dataKey="actual"
                  name="Actual"
                  domain={[0, maxAxisVal]}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  label={{ value: 'Actual Rentals', position: 'insideBottom', offset: -10, fontSize: 11, fill: '#64748B' }}
                />
                <YAxis
                  type="number"
                  dataKey="predicted"
                  name="Predicted"
                  domain={[0, maxAxisVal]}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  width={42}
                  label={{ value: 'Predicted', angle: -90, position: 'insideLeft', offset: 10, fontSize: 11, fill: '#64748B' }}
                />
                <ZAxis range={[20, 20]} />
                <ReferenceLine
                  segment={[
                    { x: 0, y: 0 },
                    { x: maxAxisVal, y: maxAxisVal },
                  ]}
                  stroke="#DC2626"
                  strokeDasharray="5 4"
                  strokeWidth={1.5}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: '#94A3B8' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null
                    const pt = payload[0].payload as TestPredictionRecord & { predicted: number; residual: number }
                    return (
                      <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm tabular-nums">
                        <div className="font-semibold text-slate-900">
                          {pt.date} · {String(pt.hour).padStart(2, '0')}:00
                        </div>
                        <div className="text-slate-500">{pt.branch} · {pt.season} ({pt.temp_c}°C)</div>
                        <div className="mt-1.5 space-y-0.5 text-slate-700">
                          <div>Actual: <strong>{pt.actual}</strong> · Predicted: <strong className="text-[#1E3A8A]">{pt.predicted.toFixed(1)}</strong></div>
                          <div>Residual (Actual − Pred): <strong>{pt.residual > 0 ? '+' : ''}{pt.residual.toFixed(1)}</strong></div>
                        </div>
                      </div>
                    )
                  }}
                />
                <Scatter data={scatterPoints} fill="#2563EB" fillOpacity={0.38} isAnimationActive={false} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex items-baseline justify-between">
            <div>
              <h3 className="text-base font-semibold tracking-tight text-slate-900">
                Residual Distribution (Actual − Predicted)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                Mean bias {sliceStats.bias >= 0 ? '+' : ''}{sliceStats.bias.toFixed(2)} rentals/hr · centered near 0 indicates calibrated errors
              </p>
            </div>
          </div>

          <div className="mt-4 h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={residualHistogram} margin={{ top: 10, right: 12, left: 0, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="center"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v}`}
                  label={{ value: 'Residual Bin Center (rentals)', position: 'insideBottom', offset: -10, fontSize: 11, fill: '#64748B' }}
                />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} width={38} axisLine={false} tickLine={false} />
                <ReferenceLine x={0} stroke="#0F172A" strokeDasharray="3 3" />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null
                    const b = payload[0].payload as (typeof residualHistogram)[number]
                    return (
                      <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm tabular-nums">
                        <div className="font-semibold text-slate-900">Residual {b.range}</div>
                        <div className="mt-0.5 text-slate-600">{b.count} test hours</div>
                      </div>
                    )
                  }}
                />
                <Bar dataKey="count" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                  {residualHistogram.map((entry) => (
                    <Cell key={entry.range} fill={entry.isCenter ? '#1E3A8A' : '#60A5FA'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Feature Importance + Split Explanation */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold tracking-tight text-slate-900">
                Top 10 Predictive Features
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Impurity-based feature importance across all 39 engineered predictors.
              </p>
            </div>
            <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setImportanceModel('rf')}
                className={`rounded px-2.5 py-1 font-medium ${
                  importanceModel === 'rf' ? 'bg-white text-[#1E3A8A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Random Forest
              </button>
              <button
                type="button"
                onClick={() => setImportanceModel('dt')}
                className={`rounded px-2.5 py-1 font-medium ${
                  importanceModel === 'dt' ? 'bg-white text-[#1E3A8A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Decision Tree
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-2.5">
            {importanceData.map((item, idx) => {
              const pct = (item.importance / (importanceData[0]?.importance || 1)) * 100
              return (
                <div key={item.raw} className="space-y-1">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      <span className="mr-1.5 font-mono-tabular text-slate-400">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      {item.feature}
                    </span>
                    <span className="font-mono-tabular font-semibold text-[#1E3A8A]">
                      {(item.importance * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(3, pct)}%`,
                        backgroundColor: idx < 3 ? '#1E3A8A' : '#3B82F6',
                      }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 lg:col-span-5">
          <div>
            <span className="inline-block rounded bg-blue-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#1E3A8A]">
              Interpretability Note
            </span>
            <h3 className="mt-2 text-base font-semibold tracking-tight text-slate-900">
              Why <code className="font-mono text-sm">Corniche Kiosk</code> &amp; <code className="font-mono text-sm">Is_Peak_Hour</code> Dominate Splits
            </h3>
            <div className="mt-3 space-y-3 text-sm leading-relaxed text-slate-600">
              <p>
                A common misreading of tree feature importance is assuming the #1 branch indicator represents the <em>busiest</em> location. In reality, <strong className="text-slate-900">Corniche Kiosk</strong> is the lowest-volume branch (<span className="tabular-nums font-medium text-slate-900">27.2 avg/hr</span>) compared to <strong className="text-slate-900">Downtown Central</strong> (<span className="tabular-nums font-medium text-slate-900">63.0/hr</span>) and <strong className="text-slate-900">University Branch</strong> (<span className="tabular-nums font-medium text-slate-900">58.6/hr</span>).
              </p>
              <p>
                Because Corniche Kiosk sits far below the network mean (<span className="tabular-nums">47.2/hr</span>) with tight variance (<span className="tabular-nums">σ = 10.4</span>), a single binary split on <code className="rounded bg-slate-100 px-1 py-0.5 text-xs text-slate-800">Library_Branch_Corniche Kiosk</code> achieves the largest MSE reduction across all 100 trees (<strong>21.6%</strong> importance).
              </p>
              <p>
                Immediately behind it, <code className="rounded bg-slate-100 px-1 py-0.5 text-xs text-slate-800">Is_Peak_Hour</code> (<strong>20.6%</strong>) separates the bimodal 09:00–11:00 and 16:00–19:00 surges from off-peak troughs, and <code className="rounded bg-slate-100 px-1 py-0.5 text-xs text-slate-800">Temperature_C</code> (<strong>15.5%</strong>) captures Jeddah’s steep summer demand drop.
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 tabular-nums">
            <div className="font-semibold text-slate-800">Top 3 Combined Share (Random Forest)</div>
            <div className="mt-1">
              Branch Corniche Kiosk (21.6%) + Peak Hour (20.6%) + Temperature (15.5%) ={' '}
              <strong className="text-[#1E3A8A]">57.7%</strong> of total variance explained across all 39 features.
            </div>
          </div>
        </div>
      </section>

      {/* Highest-Residual Edge Hours Audit Table */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-slate-900">
              Highest-Residual Edge Hours — {activeMetric.short_name}
            </h3>
            <p className="text-xs text-slate-500">
              Top 12 test-set timestamps with the largest absolute prediction errors ({auditBranch}).
            </p>
          </div>
          <span className="text-xs text-slate-400 tabular-nums">Sorted by |Actual − Predicted|</span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Date &amp; Hour</th>
                <th className="py-2 pr-3">Branch</th>
                <th className="py-2 pr-3">Context</th>
                <th className="py-2 pr-3">Membership</th>
                <th className="py-2 px-2 text-right">Actual</th>
                <th className="py-2 px-2 text-right">Predicted</th>
                <th className="py-2 pl-2 text-right">Residual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {topErrors.map((row) => (
                <tr key={`${row.id}-${row.date}-${row.hour}`} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pr-3 font-mono-tabular font-medium text-slate-900">
                    {row.date} {String(row.hour).padStart(2, '0')}:00
                  </td>
                  <td className="py-2.5 pr-3 text-slate-800">{row.branch}</td>
                  <td className="py-2.5 pr-3 text-slate-600 tabular-nums">
                    {row.season} · {row.temp_c}°C
                    {row.holiday === 'Yes' ? ' · Holiday' : ''}
                    {row.is_weekend === 1 ? ' · Wknd' : ''}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600">{row.membership}</td>
                  <td className="py-2.5 px-2 text-right font-mono-tabular font-semibold text-slate-900">
                    {row.actual}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono-tabular text-[#1E3A8A]">
                    {row.predicted.toFixed(1)}
                  </td>
                  <td className="py-2.5 pl-2 text-right font-mono-tabular">
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 font-semibold ${
                        row.residual > 0
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-blue-50 text-[#1E3A8A]'
                      }`}
                    >
                      {row.residual > 0 ? '+' : ''}
                      {row.residual.toFixed(1)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
