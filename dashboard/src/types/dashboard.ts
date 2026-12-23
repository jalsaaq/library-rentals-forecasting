export type ModelKey = 'rf' | 'nn' | 'lr' | 'dt'
export type TempBinKey = 'Cool' | 'Warm' | 'Hot'

export interface HourlyPoint {
  hour: number
  label: string
  mean: number
  median: number
  p25: number
  p75: number
  count: number
  is_peak: boolean
}

export interface HeatmapCell {
  hour: number
  mean: number | null
  count: number
}

export interface HeatmapRow {
  day: string
  short_day: string
  is_weekend: boolean
  mean: number
  cells: HeatmapCell[]
}

export interface MembershipStat {
  type: string
  mean: number
  total: number
  count: number
}

export interface SeasonStat {
  season: string
  mean: number
  median: number
  p25: number
  p75: number
  std: number
  count: number
}

export interface TempBinStat {
  bin: TempBinKey
  label: string
  mean: number
  median: number
  p25: number
  p75: number
  std: number
  count: number
}

export interface DayOfWeekStat {
  day: string
  short_day: string
  is_weekend: boolean
  mean: number
  count: number
}

export interface BranchSummary {
  name: string
  hours_count: number
  total_rentals: number
  mean_rentals: number
  median_rentals: number
  std_rentals: number
  min_rentals: number
  max_rentals: number
  peak_hour: number
  peak_hour_label: string
  peak_hour_avg: number
  peak_window_avg: number
  off_peak_avg: number
  hourly: HourlyPoint[]
  heatmap: HeatmapRow[]
  membership: MembershipStat[]
  seasons: SeasonStat[]
  temperature_bins: TempBinStat[]
  day_of_week: DayOfWeekStat[]
}

export interface SimulatorTempBin {
  key: TempBinKey
  label: string
  typical_temp_c: number
  typical_humidity: number
  typical_wind: number
  typical_visibility: number
  typical_rainfall: number
  typical_season: string
  typical_month: number
}

export interface SimulatorPrediction {
  rf: number
  rf_p10: number
  rf_p90: number
  nn: number
  lr: number
  dt: number
  obs_mean: number | null
  obs_n: number
}

export interface ModelMetric {
  key: ModelKey
  name: string
  short_name: string
  config: string
  r2: number
  mae: number
  rmse: number
  medae: number
  p90_abs_err: number
  max_abs_err: number
  bias: number
}

export interface FeatureImportanceItem {
  feature: string
  raw: string
  importance: number
}

export interface TestPredictionRecord {
  id: number
  date: string
  hour: number
  branch: string
  season: string
  temp_c: number
  temp_bin: TempBinKey
  day_of_week: string
  is_weekend: number
  holiday: string
  membership: string
  actual: number
  rf: number
  nn: number
  lr: number
  dt: number
}

export interface WorstErrorRecord extends TestPredictionRecord {
  predicted: number
  residual: number
  abs_error: number
}

export interface DashboardData {
  meta: {
    dataset: string
    date_min: string
    date_max: string
    operating_hours: string
    branches_count: number
    features_count: number
    train_rows: number
    test_rows: number
    pipeline_counts: {
      raw_rows: number
      bad_dates_dropped: number
      after_date_clean: number
      neg_temp_replaced: number
      neg_rentals_replaced: number
      duplicates_dropped: number
      closed_days_dropped: number
      clean_rows: number
    }
  }
  overview: {
    all_branches: BranchSummary
    holiday_avg: number
    non_holiday_avg: number
    weekend_avg: number
    weekday_avg: number
    correlations: Array<{ feature: string; raw: string; r: number }>
  }
  branches: BranchSummary[]
  simulator: {
    branches: string[]
    hours: number[]
    temp_bins: SimulatorTempBin[]
    reference_assumptions: {
      weekday_representative: string
      weekend_representative: string
      membership_representative: string
      category_representative: string
      weather_source: string
    }
    grid: Record<string, SimulatorPrediction>
  }
  models: {
    metrics: ModelMetric[]
    feature_importances: {
      rf: FeatureImportanceItem[]
      dt: FeatureImportanceItem[]
    }
    nn_history: {
      epochs: number[]
      loss: number[]
      val_loss: number[]
    }
    test_predictions: TestPredictionRecord[]
    worst_errors: Record<ModelKey, WorstErrorRecord[]>
  }
}
