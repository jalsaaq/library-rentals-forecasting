import { useEffect, useState } from 'react'
import { BarChart3, Download, SlidersHorizontal, TrendingUp } from 'lucide-react'
import { OverviewView } from './components/OverviewView'
import { SimulatorView, type SimulatorState } from './components/SimulatorView'
import { ModelAuditView } from './components/ModelAuditView'
import type { DashboardData, ModelKey } from './types/dashboard'
import { exportAsCsv, exportAsJson, slugify } from './utils/exportSlice'

type ActiveTab = 'overview' | 'simulator' | 'audit'

export default function App() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview')

  // Shared view states so Header 1-click export always exports the currently filtered slice
  const [selectedBranch, setSelectedBranch] = useState<string>('All Branches')
  const [selectedModel, setSelectedModel] = useState<ModelKey>('rf')
  const [auditBranch, setAuditBranch] = useState<string>('All Branches')
  const [simState, setSimState] = useState<SimulatorState>({
    branch: 'Downtown Central',
    hour: 18,
    tempBin: 'Warm',
    isWeekend: false,
    isHoliday: false,
    capacityPerStaff: 22,
    scheduledStaff: 4,
  })

  useEffect(() => {
    fetch('./data/library_dashboard.json')
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load dashboard artifact (HTTP ${res.status})`)
        return res.json() as Promise<DashboardData>
      })
      .then((json) => setData(json))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Unable to load dashboard data'))
  }, [])

  const handleExport = (format: 'csv' | 'json') => {
    if (!data) return

    if (activeTab === 'overview') {
      const slice =
        selectedBranch === 'All Branches'
          ? data.overview.all_branches
          : data.branches.find((b) => b.name === selectedBranch) ?? data.overview.all_branches
      const slug = slugify(slice.name)
      if (format === 'json') {
        exportAsJson(
          { exported_view: 'overview', provenance: data.meta, branch_summary: slice },
          `jeddah-library-overview-${slug}.json`
        )
      } else {
        exportAsCsv(
          slice.hourly.map((h) => ({
            branch: slice.name,
            hour: h.label,
            is_peak_window: h.is_peak ? 'Yes' : 'No',
            mean_rentals: h.mean,
            median_rentals: h.median,
            p25_rentals: h.p25,
            p75_rentals: h.p75,
            observed_hours: h.count,
          })),
          `jeddah-library-overview-${slug}.csv`
        )
      }
      return
    }

    if (activeTab === 'simulator') {
      const slug = slugify(`${simState.branch}-${simState.tempBin}`)
      const rows = data.simulator.hours.map((h) => {
        const key = `${simState.branch}|${h}|${simState.tempBin}|${simState.isWeekend ? 1 : 0}|${simState.isHoliday ? 1 : 0}`
        const p = data.simulator.grid[key]
        const cap = simState.scheduledStaff * simState.capacityPerStaff
        return {
          branch: simState.branch,
          hour: `${String(h).padStart(2, '0')}:00`,
          temp_bin: simState.tempBin,
          saudi_weekend: simState.isWeekend ? 'Yes' : 'No',
          holiday: simState.isHoliday ? 'Yes' : 'No',
          rf_predicted: p?.rf ?? 0,
          rf_p10: p?.rf_p10 ?? 0,
          rf_p90: p?.rf_p90 ?? 0,
          nn_predicted: p?.nn ?? 0,
          lr_predicted: p?.lr ?? 0,
          dt_predicted: p?.dt ?? 0,
          scheduled_staff: simState.scheduledStaff,
          shift_capacity: cap,
          recommended_staff: Math.max(1, Math.ceil((p?.rf ?? 0) / simState.capacityPerStaff)),
          observed_mean: p?.obs_mean ?? '',
          observed_n: p?.obs_n ?? 0,
        }
      })
      if (format === 'json') {
        exportAsJson(
          { exported_view: 'shift_simulator', settings: simState, hourly_forecast: rows },
          `jeddah-library-simulator-${slug}.json`
        )
      } else {
        exportAsCsv(rows, `jeddah-library-simulator-${slug}.csv`)
      }
      return
    }

    // Model & Residual Audit
    const records =
      auditBranch === 'All Branches'
        ? data.models.test_predictions
        : data.models.test_predictions.filter((r) => r.branch === auditBranch)
    const slug = slugify(`${selectedModel}-${auditBranch}`)
    const rows = records.map((r) => ({
      date: r.date,
      hour: `${String(r.hour).padStart(2, '0')}:00`,
      branch: r.branch,
      season: r.season,
      temp_c: r.temp_c,
      temp_bin: r.temp_bin,
      day_of_week: r.day_of_week,
      holiday: r.holiday,
      membership: r.membership,
      actual_rentals: r.actual,
      predicted_rentals: r[selectedModel],
      residual: Number((r.actual - r[selectedModel]).toFixed(1)),
    }))
    if (format === 'json') {
      exportAsJson(
        {
          exported_view: 'model_audit',
          model: selectedModel,
          branch_filter: auditBranch,
          metrics: data.models.metrics.find((m) => m.key === selectedModel),
          records: rows,
        },
        `jeddah-library-audit-${slug}.json`
      )
    } else {
      exportAsCsv(rows, `jeddah-library-audit-${slug}.csv`)
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Editorial Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-block h-2 w-2 rounded-full bg-[#2563EB]" />
                <span className="text-[11px] font-semibold uppercase tracking-widest text-[#1E3A8A]">
                  Jeddah Public Libraries · Demand Operations
                </span>
              </div>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                Library Rentals Operations &amp; Forecasting Console
              </h1>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {data
                  ? `${data.meta.pipeline_counts.clean_rows.toLocaleString()} cleaned open-library hours · ${data.meta.branches_count} Jeddah branches · ${data.meta.date_min.slice(0, 4)}–${data.meta.date_max.slice(0, 4)} · SDA / MCIT / KAU AI & ML Program`
                  : 'Loading verified dataset provenance...'}
              </p>
            </div>

            {/* 1-click Export Filtered Slice */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!data}
                onClick={() => handleExport('csv')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50"
                title="Export the active view and filters as CSV"
              >
                <Download className="h-3.5 w-3.5 text-[#1E3A8A]" />
                Export Slice (CSV)
              </button>
              <button
                type="button"
                disabled={!data}
                onClick={() => handleExport('json')}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#1E3A8A] bg-[#1E3A8A] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-50"
                title="Export the active view and filters as JSON"
              >
                <Download className="h-3.5 w-3.5" />
                Export Slice (JSON)
              </button>
            </div>
          </div>

          {/* 3-Tab Navigation */}
          <nav aria-label="Analytical views" className="mt-5 flex gap-1 border-b border-transparent">
            {[
              { id: 'overview' as const, label: 'Overview & Branch Traffic', icon: TrendingUp },
              { id: 'simulator' as const, label: 'Shift & Staffing Simulator', icon: SlidersHorizontal },
              { id: 'audit' as const, label: 'Model & Residual Audit', icon: BarChart3 },
            ].map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'border-[#1E3A8A] text-[#1E3A8A]'
                      : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <strong>Error loading dashboard data:</strong> {error}. Run <code className="font-mono">python export_dashboard_data.py</code> from the repository root to regenerate <code className="font-mono">dashboard/public/data/library_dashboard.json</code>.
          </div>
        )}

        {!data && !error && (
          <div className="rounded-lg border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
            Loading verified Jeddah library demand dataset and 4-model artifacts…
          </div>
        )}

        {data && activeTab === 'overview' && (
          <OverviewView
            data={data}
            selectedBranch={selectedBranch}
            onSelectBranch={setSelectedBranch}
          />
        )}

        {data && activeTab === 'simulator' && (
          <SimulatorView data={data} state={simState} onChange={setSimState} />
        )}

        {data && activeTab === 'audit' && (
          <ModelAuditView
            data={data}
            selectedModel={selectedModel}
            onSelectModel={setSelectedModel}
            auditBranch={auditBranch}
            onSelectAuditBranch={setAuditBranch}
          />
        )}
      </main>

      <footer className="mt-10 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>
            Backed by <code className="font-mono text-slate-700">jeddah_library_rentals.csv</code> &amp;{' '}
            <code className="font-mono text-slate-700">library_rentals_forecasting.ipynb</code>
          </span>
          <span className="tabular-nums">
            {data
              ? `Train: ${data.meta.train_rows.toLocaleString()} hrs · Held-out Test: ${data.meta.test_rows.toLocaleString()} hrs · Best Model: Random Forest (R² = 0.9137)`
              : ''}
          </span>
        </div>
      </footer>
    </div>
  )
}
