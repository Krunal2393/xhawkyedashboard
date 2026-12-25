# xhawkyedashboard

Hawkeye risk reports. First report: **MWPL ban monitoring** — positions in
banned scrips by client, with dealer and trade drill-down.

```
MySQL tables ──► Proc_mwplban_detail ──► GET /api/mwpl-ban-report ──► browser
(db/schema.sql)  (db/procedures)         (server/index.mjs)           groups into 3 levels,
                                          one response                 applies ban rules
```

## First-time setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill in the MySQL user and password.
   `.env` is git-ignored. Never put a real password in `.env.example`.
3. Put the Excel exports in `data/` (also git-ignored):
   `MWPLBASEPOS02.xlsx`, `clientpositiondaily.xlsx`,
   `clientpositiondaily_pledge.xlsx`, `SpanOptions.xlsx`.
4. `npm run db:setup` — creates the database, tables and stored procedures.
5. `npm run db:load` — loads the Excel files.
   Add `-- --with-standins` to fill `ScripMaster` and `BANScrips` with
   development stand-ins while the real exports are not available.
6. `npm run db:verify` — checks `Proc_mwplban_rpt` against `final_Output.xlsx`.

## Running

| Command | What it does |
| --- | --- |
| `npm run api` | API server on port 4000 |
| `npm run dev` | Screen on port 5173 (forwards `/api` to the API server) |
| `npm test` | Unit tests |
| `npm run build` | Production build |

Add `?mock` to the page URL to see demo data (with violations) instead of the database.

## Where things are

| Path | Purpose |
| --- | --- |
| `db/procedures/Proc_mwplban_rpt.sql` | Like-for-like MySQL port of the SQL Server procedure |
| `db/procedures/Proc_mwplban_detail.sql` | Record-level feed the screen uses |
| `server/index.mjs` | The API |
| `src/utils/positionCalculations.ts` | Violation flag, violation quantity and penalty formulas |
| `src/utils/positionDataProcessor.ts` | Grouping into the three levels |
| `src/components/position-grid/` | The grids, filters and pagination |

## The five screens

The requirements workbook (`ALL REQU. TO HAWKEYE.xls`) shows five screens of the
desktop tool. Each has one stored procedure, one API endpoint and one page.

| Screen (tab) | Stored procedure | Endpoint | Page |
|---|---|---|---|
| Main Report | `Proc_MainReport` | `/api/main-report` | `src/pages/reports/MainReport.tsx` |
| Underlying | `PROC_Underlyingreport` | `/api/underlying-report` | `src/pages/reports/UnderlyingReport.tsx` |
| Ban Violations | `Proc_mwplban_detail` (and the like-for-like `Proc_mwplban_rpt`) | `/api/mwpl-ban-report` | `src/pages/PositionMonitoring.tsx` |
| All Positions | `PROC_positionreport` | `/api/position-report` | `src/pages/reports/PositionReport.tsx` |
| Scenario | `PROC_scenarioreport` | `/api/scenario-report` | `src/pages/reports/ScenarioReport.tsx` |
| Delta Positions (Sheet1) | `Proc_deltaposition` (new, not one of the supplied five) | `/api/delta-position` | `src/pages/reports/DeltaPositions.tsx` |

Every screen makes one request. The procedure returns contract-level lines and
the browser does the roll-ups (`src/utils/reportProcessors.ts`), sorting,
filters, checkbox value filters and the totals row
(`src/components/report-grid/ReportGrid.tsx`).

The MySQL ports keep the SQL Server logic. Each `.sql` file starts with a list
of `CHANGED` lines (things that had to change for the procedure to run) and
`REVIEW` lines (things in the original that look wrong and were kept as they
are). Read those before trusting a figure.

### Reference data still missing

These tables exist but are empty or stand-ins, so the columns that depend on
them show 0 or blank. Each screen lists what it is missing in a yellow box.

| Table | Used for | State |
|---|---|---|
| `ScripMaster` | last price, underlying price, segment | stand-in: tokens only, no prices |
| `BANScrips` | scrips in the ban period | stand-in: symbols of `MWPLBASEPOS02` |
| `Contract_Delta` | delta in the Underlying report | stand-in: SPAN delta, 1 for futures |
| `SpanExposureMgnDW`, `SpanExposureMgnRestDW`, `SpanExposureMgnDWPeak` | margin columns | empty |
| `LedgerBalances` | ledger | empty |

### Demo reference data (until the real tables arrive)

`npm run db:demo` fills the missing reference tables **in the database** so the
screens can be shown with figures in them. Nothing is faked in the front end:
the stored procedures and the screens run exactly as they will with real data.

The values are derived from the files that were supplied, not random:

| Filled | How |
|---|---|
| `ScripMaster.LastRate` | Last traded price of the contract; if it did not trade, the SPAN premium (options) or the carried-forward rate |
| `ScripMaster.FutRate` | Price of the underlying: its nearest future, else its cash scrip, else put-call parity on the SPAN option chain |
| `SpanExposureMgnDW` | Span 9 % + exposure 3.5 % of \|net qty\| x underlying price, futures and short options — **assumed rates** |
| `SpanExposureMgnDWPeak` | The same margin, 5-25 % higher — **assumed** |
| `LedgerBalances` | 1.1 to 2.4 times the client's margin, plus 50,000 — **assumed** |
| Equity trades (Type TN/TB/DC) | They come without dealer id and branch, and a third with warehouse code 1, so the reports skip them. Dealer id = the row's client code, branch = one of the existing branches, warehouse code = 2 |
| `DemoClientInfo` | An invented family, zone and deposit per client (Scenario screen) |
| `ClientName` | An invented name per client id |

While demo data is loaded, every screen says so in the status bar ("data notes").
A table that already holds real data is never touched.

`npm run db:demo -- --remove` takes all of it out again. Run that before loading
the real reference tables.

Still blank with demo data, because the cause is in the procedure or the position
export, not in a reference table: Total PNL and Eq Pay In Pay Out (equity rows
carry no DealerID), Monthly MTM (the pledge block is labelled 'F', not 'FO').

## Database dump

`db/dump/hawkeye.sql` is a full export of the `hawkeye` database: all tables
with data (demo data included) and the seven stored procedures. To load it
into an empty MySQL 8 database:

```
mysql -u root -p -e "CREATE DATABASE hawkeye"
mysql -u root -p hawkeye < db/dump/hawkeye.sql
```
