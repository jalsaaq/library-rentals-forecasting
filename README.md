# Library Rentals Demand Forecasting — Jeddah

[![Live Dashboard](https://img.shields.io/badge/Live%20Dashboard-Vercel-1E3A8A?logo=vercel&logoColor=white)](https://library-rentals-forecasting.vercel.app)
[![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/jalsaaq/library-rentals-forecasting/blob/main/library_rentals_forecasting.ipynb)

**Live Demo:** https://library-rentals-forecasting.vercel.app

Hourly library rental demand forecasting in Jeddah, Saudi Arabia using exploratory data analysis, feature engineering, and supervised regression models (**SDA / MCIT / KAU AI & ML Program**).

---

## Project Overview & Business Goal

Public library networks experience strong demand fluctuations across hours of the day, seasons, weather conditions, and branch locations. This project analyzes two years of hourly operational and weather records across five Jeddah library branches to predict **`Rentals_Count`** (books rented per hour).

**Business objectives:**
- **Staffing optimization:** Align branch shift schedules with morning and late-afternoon peak traffic windows.
- **Branch capacity & inventory planning:** Allocate book inventory and resources proportionally across high-volume vs. lower-volume branches.
- **Weather & calendar readiness:** Anticipate demand drops during extreme summer heat, public holidays, and weekend shifts.

---

## Dataset & Preprocessing

- **Source file:** `jeddah_library_rentals.csv`
- **Raw size:** 6,609 hourly records × 17 columns (`2023-01-01` to `2024-12-30`, operating hours `08:00`–`22:00`).
- **Target variable:** `Rentals_Count` (number of books rented in that hour).
- **Features:** Calendar & time (`Date`, `Hour`, `Day_of_Week`, `Season`, `Holiday`, `Functioning_Day`), weather (`Temperature_C`, `Humidity_pct`, `Wind_Speed_ms`, `Visibility_m`, `Solar_Radiation_MJm2`, `Rainfall_mm`, `Snowfall_cm`), and library context (`Library_Branch`, `Top_Category`, `Membership_Type`).

### Data Cleaning Pipeline (`6,609` → `6,367` records)
1. **Date parsing:** Converted `Date` (`DD/MM/YYYY`, `dayfirst=True`) with `errors='coerce'` and dropped **37** unparseable/`NaT` rows (`6,572` remaining).
2. **Numeric validation & imputation:** Coerced weather columns to numeric, replaced impossible negative values in `Temperature_C` (52 rows) and `Rentals_Count` (54 rows) with `NaN`, and imputed all missing numeric values using column medians.
3. **Categorical standardization:** Stripped whitespace and applied title-casing to `Library_Branch`, `Top_Category`, `Season`, and `Membership_Type`; normalized inconsistent `Holiday` and `Functioning_Day` flags (`Y`/`yes`/`YES` → `Yes`, `N`/`no`/`NO` → `No`); filled remaining blank/missing text values with `Unknown`.
4. **Structural filtering:** Dropped the zero-variance `Snowfall_cm` column (always `0` in Jeddah), removed **28** exact duplicate rows (`6,544` remaining), and excluded **177** closed-library records (`Functioning_Day == 'No'`), resulting in **6,367 clean records** with zero missing values.

### Feature Engineering & ML Preparation
- Extracted **`Month`** and **`Day`** from `Date`, then dropped the raw `Date` column.
- Engineered domain features:
  - `Is_Peak_Hour`: `1` during morning (`09:00`–`11:00`) and late-afternoon/evening (`16:00`–`19:00`) peaks, else `0`.
  - `Temperature_Bin`: Categorized temperature into `Cool` (< 25°C), `Warm` (25–35°C), and `Hot` (> 35°C).
  - `Is_Weekend`: `1` for the Saudi weekend (Friday/Saturday), else `0`.
- Applied one-hot encoding (`pd.get_dummies(..., drop_first=True)`) across categorical columns → **39 model features**.
- Split data **80% train (`5,093` rows) / 20% test (`1,274` rows)** (`random_state=42`) and standardized features with `StandardScaler` fit strictly on the training split.

---

## Key EDA Findings

From the cleaned dataset (`6,367` open-library hours; mean **47.15** rentals/hr, median **45**, std **21.51**, range **0–125**):

- **Bimodal daily peaks:** Demand surges in the morning (**09:00–11:00**, averaging ~55–56 rentals/hr) and again in the late afternoon/evening (**16:00–19:00**, peaking at **18:00** with **61.7** rentals/hr), before falling after 20:00 (~31–36 rentals/hr).
- **Strong branch differences:** `Downtown Central` (**63.0** avg/hr; 80,959 total) and `University Branch` (**58.6** avg/hr; 74,192 total) carry the heaviest demand, followed by `Al Rawdah Branch` (45.6), `Al Hamra Branch` (41.1), and `Corniche Kiosk` (**27.2** avg/hr; 34,110 total).
- **Weather & seasonal sensitivity:** Mild seasons drive higher foot traffic (`Spring` 52.7, `Winter` 51.6, `Autumn` 49.3 avg/hr) compared to `Summer` (**35.4** avg/hr). Among numeric predictors, `Temperature_C` has the strongest negative correlation with rentals (`r = -0.27`), followed by `Humidity_pct` (`r = -0.16`), whereas `Solar_Radiation_MJm2` correlates positively (`r = +0.21`).
- **Calendar & holiday dips:** Non-holidays average **49.9** rentals/hr vs. **35.6** on holidays. Weekdays (Sunday–Thursday) average ~49–51 rentals/hr, while **Friday** drops to **34.8** rentals/hr (Saturday: 45.1).
- **Membership mix:** Hours dominated by `Student` (55.2 avg/hr) and `Premium` (49.7 avg/hr) members see higher volume than `Regular` (45.0) and `Walk-In` (38.7) hours.

---

## Models Trained & Compared

All metrics below are confirmed directly from a clean top-to-bottom execution of `library_rentals_forecasting.ipynb` on the held-out test set (`n = 1,274`):

| Model | Configuration | R² | MAE | RMSE |
| :--- | :--- | :---: | :---: | :---: |
| **Random Forest Regressor** | `n_estimators=100, max_depth=15, random_state=42` | **0.9137** | **4.4745** | **6.1761** |
| Neural Network (Keras) | Sequential (`128 → 64 → 32 → 1`, ReLU, Adam, MSE, 100 epochs) | 0.8819 | 5.3740 | 7.2262 |
| Linear Regression | Default (`StandardScaler` inputs) | 0.8627 | 6.0664 | 7.7912 |
| Decision Tree Regressor | `max_depth=10, random_state=42` | 0.8442 | 6.2086 | 8.3001 |

**Key modeling takeaways:**
- **Best model:** The **Random Forest Regressor** achieved the strongest test performance (`R² = 0.9137`, `MAE = 4.47`, `RMSE = 6.18`), capturing nonlinear interactions between branch location, time-of-day peaks, and weather while reducing the variance of a single decision tree (`R² = 0.8442`) and generalizing better than the 100-epoch neural network (`R² = 0.8819`, which showed mild overfitting with training MSE `3.12` vs. validation MSE `51.40`).
- **Top predictive features (Random Forest & Decision Tree):** `Library_Branch_Corniche Kiosk`, `Is_Peak_Hour`, `Temperature_C`, `Library_Branch_Downtown Central`, `Library_Branch_University Branch`, `Holiday_Yes`, `Membership_Type_Walk-In`, `Hour`, `Solar_Radiation_MJm2`, and `Membership_Type_Student`. (`Library_Branch_Corniche Kiosk` ranks highest in tree split importance because it is the lowest-volume branch at 27.2 avg/hr, separating it from high-demand hubs like `Downtown Central` at 63.0 avg/hr and `University Branch` at 58.6 avg/hr.)

---

## Repository Structure

```text
library-rentals-forecasting/
├── library_rentals_forecasting.ipynb        # Main EDA, feature engineering & ML notebook
├── jeddah_library_rentals.csv               # Hourly library rentals & weather dataset (Jeddah)
├── export_dashboard_data.py                 # Reproducible exporter for real EDA & 4-model artifacts
├── docs/screenshots/                        # High-resolution dashboard screenshots
├── dashboard/                               # Interactive Operations & Forecasting Dashboard (Vite + React + TS)
│   ├── public/data/library_dashboard.json   # Real dataset summaries, 900-scenario RF grid & test residuals
│   └── src/                                 # Editorial UI views (Overview, Simulator, Model Audit)
├── requirements.txt                         # Python dependencies
├── .gitignore                               # Git ignore rules for Python/Jupyter/Node
└── README.md                                # Project documentation
```

---

## Dashboard Preview

**Overview & Branch Traffic** — Hourly demand profile across the 08:00–22:00 operating window (with morning 09:00–11:00 and evening 16:00–19:00 peaks) paired with a 7×15 Saudi-week staffing matrix across all five Jeddah branches.

![Overview and Branch Traffic view showing bimodal hourly demand curve and Day by Hour staffing heatmap](docs/screenshots/overview-branch-traffic.png)

**Shift & Staffing Simulator** — Interactive shift planner backed by 900 pre-evaluated Random Forest scenarios (`Downtown Central`, 18:00, Hot >35°C, weekday, 3 staff at 20 rentals/staff/hr), comparing forecast demand against shift capacity and showing cross-model agreement and feature drivers.

![Shift and Staffing Simulator view comparing Random Forest hourly demand forecast against scheduled staff capacity](docs/screenshots/shift-staffing-simulator.png)

**Model & Residual Audit** — Held-out test benchmark (`n = 1,274`) comparing all four regression models alongside Actual vs. Predicted scatter, residual distribution, and feature importances explaining why `Corniche Kiosk` and `Is_Peak_Hour` drive tree splits.

![Model and Residual Audit view with 4-model test benchmark, Actual vs Predicted scatter, residual histogram, and feature importances](docs/screenshots/model-residual-audit.png)

---

## Interactive Operations & Forecasting Dashboard

- **Live Demo (Vercel):** https://library-rentals-forecasting.vercel.app

The `/dashboard` directory contains a static-ready React + TypeScript + Tailwind + Recharts web application backed strictly by `jeddah_library_rentals.csv` and the 4 trained models (exported via `export_dashboard_data.py` into `dashboard/public/data/library_dashboard.json`).

**Three focused views:**
- **Overview & Branch Traffic:** Branch filter pills (`All Branches` + 5 Jeddah branches), bimodal hourly demand curve (09:00–11:00 and 16:00–19:00 peaks), 7×15 Saudi-week Day × Hour staffing heatmap, seasonal/temperature-bin breakdowns, and 1-click **Export Slice (CSV / JSON)**.
- **Shift & Staffing Simulator:** Interactive controls for Branch, Operating Hour, Temperature Bin (`Cool / Warm / Hot`), Saudi Weekend (`Fri–Sat`), Public Holiday, and Staff Capacity backed by 900 pre-evaluated scenarios from the trained Random Forest (`R² = 0.9137`, 100-tree P10–P90 spread), overflow risk indicator, cross-model consensus, and scenario drivers.
- **Model & Residual Audit:** Held-out test benchmark table (`n = 1,274`), Actual-vs-Predicted scatter plot, residual histogram, Random Forest / Decision Tree feature importances, and highest-residual edge hours inspection.

### Run the Dashboard Locally

```bash
cd dashboard
npm install
npm run dev
```

Then open `http://localhost:5173`. To build a static production bundle ready for **Vercel** or **GitHub Pages** (`base: './'` is preconfigured):

```bash
cd dashboard
npm run build
```

To regenerate `dashboard/public/data/library_dashboard.json` directly from `jeddah_library_rentals.csv`:

```bash
python export_dashboard_data.py
```

---

## How to Run the Notebook Locally

### Option 1: Local Jupyter Environment

1. **Clone the repository:**
   ```bash
   git clone https://github.com/jalsaaq/library-rentals-forecasting.git
   cd library-rentals-forecasting
   ```

2. **Create a virtual environment and install dependencies:**
   ```bash
   python -m venv .venv
   # Windows (PowerShell):
   .\.venv\Scripts\Activate.ps1
   # macOS / Linux:
   source .venv/bin/activate

   pip install -r requirements.txt
   ```

3. **Launch Jupyter Notebook:**
   ```bash
   jupyter notebook library_rentals_forecasting.ipynb
   ```

> **Note:** Make sure Jupyter is launched from the repository root so `pd.read_csv('jeddah_library_rentals.csv')` resolves directly.

### Option 2: Google Colab

Click the **Open in Colab** badge at the top of this README, upload `jeddah_library_rentals.csv` into the Colab session working directory (or clone the repo inside a Colab cell with `!git clone https://github.com/jalsaaq/library-rentals-forecasting.git`), and run the cells.
