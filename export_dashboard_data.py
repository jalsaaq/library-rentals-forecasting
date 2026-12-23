"""Export cleaned EDA summaries, 4-model test diagnostics, and exact 900-scenario
simulator predictions from jeddah_library_rentals.csv for the interactive dashboard.

Replicates the exact cleaning, feature engineering, train/test split (80/20, seed=42),
StandardScaler, and 4-model training pipeline from library_rentals_forecasting.ipynb.
"""

from __future__ import annotations

import json
import warnings
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error, median_absolute_error, r2_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeRegressor
import tensorflow as tf
from tensorflow.keras.layers import Dense, Input
from tensorflow.keras.models import Sequential

warnings.filterwarnings("ignore")

ROOT = Path(__file__).resolve().parent
CSV_PATH = ROOT / "jeddah_library_rentals.csv"
OUT_PATH = ROOT / "dashboard" / "public" / "data" / "library_dashboard.json"

SAUDI_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
HOURS = list(range(8, 23))
TEMP_BINS = [
    {"key": "Cool", "label": "Cool (<25°C)"},
    {"key": "Warm", "label": "Warm (25–35°C)"},
    {"key": "Hot", "label": "Hot (>35°C)"},
]
SEASONS_ORDER = ["Spring", "Winter", "Autumn", "Summer", "Unknown"]


def clean_and_engineer(csv_path: Path) -> tuple[pd.DataFrame, dict[str, int]]:
    """Run the exact cleaning and feature-engineering pipeline from library_rentals_forecasting.ipynb."""
    df = pd.read_csv(csv_path)
    counts: dict[str, int] = {"raw_rows": int(len(df))}

    # 3.1 Fix Date column
    df["Date"] = pd.to_datetime(df["Date"], errors="coerce", dayfirst=True)
    counts["bad_dates_dropped"] = int(df["Date"].isna().sum())
    df.dropna(subset=["Date"], inplace=True)
    counts["after_date_clean"] = int(len(df))

    # 3.2 Fix numeric columns
    numeric_columns = [
        "Temperature_C",
        "Humidity_pct",
        "Wind_Speed_ms",
        "Visibility_m",
        "Solar_Radiation_MJm2",
        "Rainfall_mm",
    ]
    for column in numeric_columns:
        df[column] = pd.to_numeric(df[column], errors="coerce")

    counts["neg_temp_replaced"] = int((df["Temperature_C"] < 0).sum())
    counts["neg_rentals_replaced"] = int((df["Rentals_Count"] < 0).sum())
    df.loc[df["Temperature_C"] < 0, "Temperature_C"] = np.nan
    df.loc[df["Rentals_Count"] < 0, "Rentals_Count"] = np.nan

    for column in numeric_columns + ["Rentals_Count"]:
        if df[column].isna().any():
            median = df[column].median()
            df[column] = df[column].fillna(median)

    # 3.3 Standardize text columns
    for col in ["Library_Branch", "Top_Category", "Season", "Membership_Type"]:
        df[col] = df[col].str.strip().str.title()

    yn_map = {"y": "Yes", "yes": "Yes", "n": "No", "no": "No"}
    df["Holiday"] = df["Holiday"].astype(str).str.strip().str.lower().map(yn_map).fillna("No")
    df["Functioning_Day"] = df["Functioning_Day"].astype(str).str.strip().str.lower().map(yn_map).fillna("Yes")

    categorical_cols = ["Season", "Holiday", "Functioning_Day", "Library_Branch", "Top_Category", "Membership_Type"]
    for col in categorical_cols:
        df[col] = df[col].fillna("").astype(str).str.strip()
        if (df[col] == "").any():
            df[col] = df[col].replace("", "Unknown")

    # 3.4 Remaining issues
    if "Snowfall_cm" in df.columns and df["Snowfall_cm"].nunique() == 1 and df["Snowfall_cm"].iloc[0] == 0:
        df.drop(columns=["Snowfall_cm"], inplace=True)

    before_dedup = len(df)
    df.drop_duplicates(inplace=True)
    counts["duplicates_dropped"] = int(before_dedup - len(df))

    before_closed = len(df)
    df = df[df["Functioning_Day"] == "Yes"]
    counts["closed_days_dropped"] = int(before_closed - len(df))

    df.reset_index(drop=True, inplace=True)
    counts["clean_rows"] = int(len(df))

    # Part 5: Feature engineering
    df["Month"] = df["Date"].dt.month
    df["Day"] = df["Date"].dt.day
    df["Is_Peak_Hour"] = (((df["Hour"] >= 9) & (df["Hour"] <= 11)) | ((df["Hour"] >= 16) & (df["Hour"] <= 19))).astype(int)
    df["Temperature_Bin"] = pd.cut(df["Temperature_C"], bins=[-np.inf, 25, 35, np.inf], labels=["Cool", "Warm", "Hot"])
    df["Is_Weekend"] = df["Date"].dt.dayofweek.isin([4, 5]).astype(int)

    return df, counts


def summarize_slice(sub: pd.DataFrame, name: str) -> dict[str, Any]:
    """Compute hourly curve, 7x15 heatmap, membership, season, and temperature-bin stats for a branch slice."""
    r = sub["Rentals_Count"]
    hourly_rows = []
    for h in HOURS:
        hs = sub[sub["Hour"] == h]["Rentals_Count"]
        if len(hs):
            hourly_rows.append({
                "hour": h,
                "label": f"{h:02d}:00",
                "mean": round(float(hs.mean()), 2),
                "median": round(float(hs.median()), 1),
                "p25": round(float(hs.quantile(0.25)), 1),
                "p75": round(float(hs.quantile(0.75)), 1),
                "count": int(len(hs)),
                "is_peak": bool((9 <= h <= 11) or (16 <= h <= 19)),
            })
        else:
            hourly_rows.append({"hour": h, "label": f"{h:02d}:00", "mean": 0.0, "median": 0.0, "p25": 0.0, "p75": 0.0, "count": 0, "is_peak": bool((9 <= h <= 11) or (16 <= h <= 19))})

    peak_row = max(hourly_rows, key=lambda x: x["mean"])
    peak_mask = sub["Is_Peak_Hour"] == 1

    # 7x15 Saudi week (Sunday -> Saturday) x Hour (8..22)
    heatmap = []
    for day in SAUDI_DAYS:
        day_df = sub[sub["Day_of_Week"] == day]
        cells = []
        for h in HOURS:
            cell_vals = day_df[day_df["Hour"] == h]["Rentals_Count"]
            cells.append({
                "hour": h,
                "mean": round(float(cell_vals.mean()), 1) if len(cell_vals) else None,
                "count": int(len(cell_vals)),
            })
        heatmap.append({
            "day": day,
            "short_day": day[:3],
            "is_weekend": day in ("Friday", "Saturday"),
            "mean": round(float(day_df["Rentals_Count"].mean()), 2) if len(day_df) else 0.0,
            "cells": cells,
        })

    # Membership breakdown
    mem_rows = []
    for mtype, grp in sub.groupby("Membership_Type"):
        mem_rows.append({
            "type": str(mtype),
            "mean": round(float(grp["Rentals_Count"].mean()), 2),
            "total": int(round(float(grp["Rentals_Count"].sum()))),
            "count": int(len(grp)),
        })
    mem_rows.sort(key=lambda x: x["mean"], reverse=True)

    # Seasonal breakdown
    season_rows = []
    for season in SEASONS_ORDER:
        grp = sub[sub["Season"] == season]["Rentals_Count"]
        if len(grp):
            season_rows.append({
                "season": season,
                "mean": round(float(grp.mean()), 2),
                "median": round(float(grp.median()), 1),
                "p25": round(float(grp.quantile(0.25)), 1),
                "p75": round(float(grp.quantile(0.75)), 1),
                "std": round(float(grp.std()), 2),
                "count": int(len(grp)),
            })

    # Temperature bin breakdown
    temp_rows = []
    for tb in TEMP_BINS:
        grp = sub[sub["Temperature_Bin"] == tb["key"]]["Rentals_Count"]
        if len(grp):
            temp_rows.append({
                "bin": tb["key"],
                "label": tb["label"],
                "mean": round(float(grp.mean()), 2),
                "median": round(float(grp.median()), 1),
                "p25": round(float(grp.quantile(0.25)), 1),
                "p75": round(float(grp.quantile(0.75)), 1),
                "std": round(float(grp.std()), 2),
                "count": int(len(grp)),
            })

    # Day of week breakdown
    dow_rows = [
        {
            "day": row["day"],
            "short_day": row["short_day"],
            "is_weekend": row["is_weekend"],
            "mean": row["mean"],
            "count": int(sum(c["count"] for c in row["cells"])),
        }
        for row in heatmap
    ]

    return {
        "name": name,
        "hours_count": int(len(sub)),
        "total_rentals": int(round(float(r.sum()))),
        "mean_rentals": round(float(r.mean()), 2),
        "median_rentals": round(float(r.median()), 1),
        "std_rentals": round(float(r.std()), 2),
        "min_rentals": int(round(float(r.min()))),
        "max_rentals": int(round(float(r.max()))),
        "peak_hour": int(peak_row["hour"]),
        "peak_hour_label": peak_row["label"],
        "peak_hour_avg": peak_row["mean"],
        "peak_window_avg": round(float(sub.loc[peak_mask, "Rentals_Count"].mean()), 2),
        "off_peak_avg": round(float(sub.loc[~peak_mask, "Rentals_Count"].mean()), 2),
        "hourly": hourly_rows,
        "heatmap": heatmap,
        "membership": mem_rows,
        "seasons": season_rows,
        "temperature_bins": temp_rows,
        "day_of_week": dow_rows,
    }


def pretty_feature_name(raw: str) -> str:
    """Format one-hot feature column names for editorial display."""
    mapping = {
        "Library_Branch_Corniche Kiosk": "Branch: Corniche Kiosk",
        "Is_Peak_Hour": "Peak Hour Window (09–11, 16–19)",
        "Temperature_C": "Temperature (°C)",
        "Library_Branch_Downtown Central": "Branch: Downtown Central",
        "Library_Branch_University Branch": "Branch: University Branch",
        "Holiday_Yes": "Public Holiday (Yes)",
        "Membership_Type_Walk-In": "Membership: Walk-In",
        "Hour": "Hour of Day",
        "Solar_Radiation_MJm2": "Solar Radiation (MJ/m²)",
        "Membership_Type_Student": "Membership: Student",
        "Humidity_pct": "Humidity (%)",
        "Day_of_Week_Friday": "Day: Friday (Weekend)",
        "Is_Weekend": "Saudi Weekend (Fri–Sat)",
        "Library_Branch_Al Rawdah Branch": "Branch: Al Rawdah Branch",
        "Season_Summer": "Season: Summer",
        "Temperature_Bin_Hot": "Temp Bin: Hot (>35°C)",
    }
    return mapping.get(raw, raw.replace("_", " "))


def main() -> None:
    print("1. Cleaning dataset & engineering features...")
    df_clean, pipeline_counts = clean_and_engineer(CSV_PATH)

    # Prepare ML matrix identically to Part 6 of library_rentals_forecasting.ipynb
    df_ml = df_clean.drop(columns=["Date"]).copy()
    categorical_features = [
        "Season",
        "Holiday",
        "Functioning_Day",
        "Library_Branch",
        "Top_Category",
        "Membership_Type",
        "Day_of_Week",
        "Temperature_Bin",
    ]
    df_ml = pd.get_dummies(df_ml, columns=categorical_features, drop_first=True)
    X = df_ml.drop("Rentals_Count", axis=1)
    y = df_ml["Rentals_Count"]
    feature_cols = list(X.columns)

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_test_scaled = scaler.transform(X_test)

    print(f"   Clean rows: {len(df_clean)} | Features: {len(feature_cols)} | Train: {len(X_train)} | Test: {len(X_test)}")

    # 2. Train all 4 models identically to notebook
    print("2. Training Linear Regression, Decision Tree, Random Forest, and Keras Neural Network...")
    model_lr = LinearRegression()
    model_lr.fit(X_train_scaled, y_train)
    y_pred_lr = model_lr.predict(X_test_scaled)

    model_dt = DecisionTreeRegressor(max_depth=10, random_state=42)
    model_dt.fit(X_train_scaled, y_train)
    y_pred_dt = model_dt.predict(X_test_scaled)

    model_rf = RandomForestRegressor(n_estimators=100, max_depth=15, random_state=42, n_jobs=-1)
    model_rf.fit(X_train_scaled, y_train)
    y_pred_rf = model_rf.predict(X_test_scaled)

    tf.random.set_seed(42)
    model_nn = Sequential([
        Input(shape=(X_train_scaled.shape[1],)),
        Dense(128, activation="relu"),
        Dense(64, activation="relu"),
        Dense(32, activation="relu"),
        Dense(1),
    ])
    model_nn.compile(optimizer="adam", loss="mse")
    history = model_nn.fit(
        X_train_scaled,
        y_train,
        epochs=100,
        batch_size=32,
        validation_split=0.2,
        verbose=0,
    )
    y_pred_nn = model_nn.predict(X_test_scaled, verbose=0).flatten()

    preds_map = {
        "rf": ("Random Forest Regressor", "Random Forest", "n_estimators=100, max_depth=15, random_state=42", y_pred_rf),
        "nn": ("Neural Network (Keras)", "Keras NN", "Sequential 128→64→32→1 (ReLU, Adam, MSE, 100 epochs)", y_pred_nn),
        "lr": ("Linear Regression", "Linear Reg", "OLS on 39 standardized features", y_pred_lr),
        "dt": ("Decision Tree Regressor", "Decision Tree", "max_depth=10, random_state=42", y_pred_dt),
    }

    metrics_list = []
    for key, (name, short_name, config_str, y_pred) in preds_map.items():
        residuals = y_test.values - y_pred
        abs_err = np.abs(residuals)
        m = {
            "key": key,
            "name": name,
            "short_name": short_name,
            "config": config_str,
            "r2": round(float(r2_score(y_test, y_pred)), 4),
            "mae": round(float(mean_absolute_error(y_test, y_pred)), 4),
            "rmse": round(float(np.sqrt(mean_squared_error(y_test, y_pred))), 4),
            "medae": round(float(median_absolute_error(y_test, y_pred)), 4),
            "p90_abs_err": round(float(np.quantile(abs_err, 0.90)), 2),
            "max_abs_err": round(float(abs_err.max()), 2),
            "bias": round(float(np.mean(y_pred - y_test.values)), 3),
        }
        metrics_list.append(m)
        print(f"   {name:26s} R2={m['r2']:.4f}  MAE={m['mae']:.4f}  RMSE={m['rmse']:.4f}")

    # 3. Build Branch summaries & global overview
    print("3. Computing branch profiles, heatmaps, and distributions...")
    branch_order = (
        df_clean.groupby("Library_Branch")["Rentals_Count"]
        .sum()
        .sort_values(ascending=False)
        .index.tolist()
    )
    all_summary = summarize_slice(df_clean, "All Branches")
    branch_summaries = [summarize_slice(df_clean[df_clean["Library_Branch"] == b], b) for b in branch_order]

    # Numeric correlations with Rentals_Count
    corr_cols = ["Temperature_C", "Solar_Radiation_MJm2", "Humidity_pct", "Hour", "Rainfall_mm", "Visibility_m", "Wind_Speed_ms"]
    correlations = [
        {"feature": pretty_feature_name(c), "raw": c, "r": round(float(df_clean[c].corr(df_clean["Rentals_Count"])), 3)}
        for c in corr_cols
    ]

    # 4. Pre-compute exact trained-model predictions across all 5 x 15 x 3 x 2 x 2 = 900 simulator scenarios
    print("4. Evaluating all 900 Shift & Staffing Simulator scenarios through trained models...")
    typical_weather: dict[str, dict[str, Any]] = {}
    for tb in TEMP_BINS:
        sub_tb = df_clean[df_clean["Temperature_Bin"] == tb["key"]]
        mode_season = str(sub_tb["Season"].mode().iloc[0])
        typical_weather[tb["key"]] = {
            "key": tb["key"],
            "label": tb["label"],
            "typical_temp_c": round(float(sub_tb["Temperature_C"].median()), 1),
            "typical_humidity": round(float(sub_tb["Humidity_pct"].median()), 1),
            "typical_wind": round(float(sub_tb["Wind_Speed_ms"].median()), 1),
            "typical_visibility": round(float(sub_tb["Visibility_m"].median()), 0),
            "typical_rainfall": round(float(sub_tb["Rainfall_mm"].median()), 2),
            "typical_season": mode_season,
            "typical_month": int(round(float(sub_tb["Month"].median()))),
        }

    # Hourly median solar radiation so solar matches realistic time-of-day
    hourly_solar = df_clean.groupby("Hour")["Solar_Radiation_MJm2"].median().to_dict()
    default_day_of_month = int(round(float(df_clean["Day"].median())))
    # Neutral reference membership/category (mode)
    mode_category = str(df_clean["Top_Category"].mode().iloc[0])
    mode_membership = "Regular"

    scenario_keys: list[str] = []
    scenario_rows: list[dict[str, Any]] = []
    scenario_obs: list[tuple[float | None, int]] = []

    for branch in branch_order:
        for hour in HOURS:
            for tb in TEMP_BINS:
                w = typical_weather[tb["key"]]
                for is_weekend in (0, 1):
                    # Representative day of week: Tuesday for weekday, Friday for Saudi weekend
                    day_name = "Friday" if is_weekend == 1 else "Tuesday"
                    for is_holiday in (0, 1):
                        holiday_str = "Yes" if is_holiday == 1 else "No"
                        is_peak = 1 if ((9 <= hour <= 11) or (16 <= hour <= 19)) else 0

                        row = {col: 0.0 for col in feature_cols}
                        row["Hour"] = float(hour)
                        row["Temperature_C"] = float(w["typical_temp_c"])
                        row["Humidity_pct"] = float(w["typical_humidity"])
                        row["Wind_Speed_ms"] = float(w["typical_wind"])
                        row["Visibility_m"] = float(w["typical_visibility"])
                        row["Solar_Radiation_MJm2"] = float(hourly_solar.get(hour, 1.0))
                        row["Rainfall_mm"] = float(w["typical_rainfall"])
                        row["Month"] = float(w["typical_month"])
                        row["Day"] = float(default_day_of_month)
                        row["Is_Peak_Hour"] = float(is_peak)
                        row["Is_Weekend"] = float(is_weekend)

                        # Set one-hot columns if present (drop_first=True drops reference level)
                        for cand in [
                            f"Season_{w['typical_season']}",
                            f"Holiday_{holiday_str}",
                            f"Library_Branch_{branch}",
                            f"Top_Category_{mode_category}",
                            f"Membership_Type_{mode_membership}",
                            f"Day_of_Week_{day_name}",
                            f"Temperature_Bin_{tb['key']}",
                        ]:
                            if cand in row:
                                row[cand] = 1.0

                        scenario_keys.append(f"{branch}|{hour}|{tb['key']}|{is_weekend}|{is_holiday}")
                        scenario_rows.append(row)

                        # Observed historical slice matching (branch, hour, temp_bin, is_weekend, holiday)
                        obs_sub = df_clean[
                            (df_clean["Library_Branch"] == branch)
                            & (df_clean["Hour"] == hour)
                            & (df_clean["Temperature_Bin"] == tb["key"])
                            & (df_clean["Is_Weekend"] == is_weekend)
                            & (df_clean["Holiday"] == holiday_str)
                        ]["Rentals_Count"]
                        if len(obs_sub) > 0:
                            scenario_obs.append((round(float(obs_sub.mean()), 1), int(len(obs_sub))))
                        else:
                            scenario_obs.append((None, 0))

    X_sim = pd.DataFrame(scenario_rows, columns=feature_cols)
    X_sim_scaled = scaler.transform(X_sim)

    sim_rf = model_rf.predict(X_sim_scaled)
    # 100-tree empirical spread (10th to 90th percentile) across Random Forest estimators
    tree_preds = np.column_stack([est.predict(X_sim_scaled) for est in model_rf.estimators_])
    sim_rf_p10 = np.quantile(tree_preds, 0.10, axis=1)
    sim_rf_p90 = np.quantile(tree_preds, 0.90, axis=1)
    sim_nn = model_nn.predict(X_sim_scaled, verbose=0).flatten()
    sim_lr = model_lr.predict(X_sim_scaled)
    sim_dt = model_dt.predict(X_sim_scaled)

    sim_grid: dict[str, dict[str, Any]] = {}
    for idx, skey in enumerate(scenario_keys):
        obs_mean, obs_n = scenario_obs[idx]
        sim_grid[skey] = {
            "rf": round(float(max(0.0, sim_rf[idx])), 1),
            "rf_p10": round(float(max(0.0, sim_rf_p10[idx])), 1),
            "rf_p90": round(float(max(0.0, sim_rf_p90[idx])), 1),
            "nn": round(float(max(0.0, sim_nn[idx])), 1),
            "lr": round(float(max(0.0, sim_lr[idx])), 1),
            "dt": round(float(max(0.0, sim_dt[idx])), 1),
            "obs_mean": obs_mean,
            "obs_n": obs_n,
        }

    # 5. Feature importances
    rf_imp = pd.Series(model_rf.feature_importances_, index=feature_cols).sort_values(ascending=False)
    dt_imp = pd.Series(model_dt.feature_importances_, index=feature_cols).sort_values(ascending=False)

    feature_importances = {
        "rf": [
            {"feature": pretty_feature_name(f), "raw": f, "importance": round(float(v), 4)}
            for f, v in rf_imp.head(12).items()
        ],
        "dt": [
            {"feature": pretty_feature_name(f), "raw": f, "importance": round(float(v), 4)}
            for f, v in dt_imp.head(12).items()
        ],
    }

    # 6. Test-set predictions & worst residuals
    test_indices = X_test.index.tolist()
    test_records = []
    for pos, orig_idx in enumerate(test_indices):
        r = df_clean.loc[orig_idx]
        test_records.append({
            "id": int(orig_idx),
            "date": r["Date"].strftime("%Y-%m-%d"),
            "hour": int(r["Hour"]),
            "branch": str(r["Library_Branch"]),
            "season": str(r["Season"]),
            "temp_c": round(float(r["Temperature_C"]), 1),
            "temp_bin": str(r["Temperature_Bin"]),
            "day_of_week": str(r["Day_of_Week"]),
            "is_weekend": int(r["Is_Weekend"]),
            "holiday": str(r["Holiday"]),
            "membership": str(r["Membership_Type"]),
            "actual": int(round(float(y_test.iloc[pos]))),
            "rf": round(float(y_pred_rf[pos]), 1),
            "nn": round(float(y_pred_nn[pos]), 1),
            "lr": round(float(y_pred_lr[pos]), 1),
            "dt": round(float(y_pred_dt[pos]), 1),
        })

    worst_errors: dict[str, list[dict[str, Any]]] = {}
    for mkey in ("rf", "nn", "lr", "dt"):
        ranked = sorted(
            test_records,
            key=lambda rec: abs(rec["actual"] - rec[mkey]),
            reverse=True,
        )[:15]
        worst_errors[mkey] = [
            {
                **rec,
                "predicted": rec[mkey],
                "residual": round(float(rec["actual"] - rec[mkey]), 1),
                "abs_error": round(float(abs(rec["actual"] - rec[mkey])), 1),
            }
            for rec in ranked
        ]

    # 7. Assemble final JSON artifact
    holiday_avg = round(float(df_clean[df_clean["Holiday"] == "Yes"]["Rentals_Count"].mean()), 2)
    non_holiday_avg = round(float(df_clean[df_clean["Holiday"] == "No"]["Rentals_Count"].mean()), 2)
    weekend_avg = round(float(df_clean[df_clean["Is_Weekend"] == 1]["Rentals_Count"].mean()), 2)
    weekday_avg = round(float(df_clean[df_clean["Is_Weekend"] == 0]["Rentals_Count"].mean()), 2)

    payload = {
        "meta": {
            "dataset": "jeddah_library_rentals.csv",
            "date_min": df_clean["Date"].min().strftime("%Y-%m-%d"),
            "date_max": df_clean["Date"].max().strftime("%Y-%m-%d"),
            "operating_hours": "08:00–22:00",
            "branches_count": len(branch_order),
            "features_count": len(feature_cols),
            "train_rows": int(len(X_train)),
            "test_rows": int(len(X_test)),
            "pipeline_counts": pipeline_counts,
        },
        "overview": {
            "all_branches": all_summary,
            "holiday_avg": holiday_avg,
            "non_holiday_avg": non_holiday_avg,
            "weekend_avg": weekend_avg,
            "weekday_avg": weekday_avg,
            "correlations": correlations,
        },
        "branches": branch_summaries,
        "simulator": {
            "branches": branch_order,
            "hours": HOURS,
            "temp_bins": [typical_weather[tb["key"]] for tb in TEMP_BINS],
            "reference_assumptions": {
                "weekday_representative": "Tuesday",
                "weekend_representative": "Friday",
                "membership_representative": mode_membership,
                "category_representative": mode_category,
                "weather_source": "Median Temperature_C, Humidity_pct, Wind_Speed_ms, Visibility_m, and hourly Solar_Radiation_MJm2 per Temperature_Bin",
            },
            "grid": sim_grid,
        },
        "models": {
            "metrics": metrics_list,
            "feature_importances": feature_importances,
            "nn_history": {
                "epochs": list(range(1, len(history.history["loss"]) + 1)),
                "loss": [round(float(v), 2) for v in history.history["loss"]],
                "val_loss": [round(float(v), 2) for v in history.history["val_loss"]],
            },
            "test_predictions": test_records,
            "worst_errors": worst_errors,
        },
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"), ensure_ascii=False)

    size_kb = OUT_PATH.stat().st_size / 1024.0
    print(f"5. Exported {OUT_PATH} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
