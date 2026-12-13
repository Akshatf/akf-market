# API contract (backend ↔ frontend) for the rebuilt app

Backend: Express on :8000, all routes under `/api`. Vite dev server on :5173 proxies `/api` and `/icon.png` to :8000.
Errors: non-2xx with JSON `{ "detail": "msg" }` (or `{ "error": "msg" }`). `fe-react/src/lib/api.js` must export
`API` (base url string, `import.meta.env.VITE_API_URL || ""`), `get(path)`, `post(path, body)`, `patch(path, body)`,
`del(path)`; each returns parsed JSON and throws `Error(detail || error || statusText)`.

## Alerts (already implemented by recovered code, unchanged)
GET/POST `/api/periodic`, PATCH/DELETE `/api/periodic/:id`; same for `/api/threshold`.
Item: `{ id, symbol, interval_minutes }` / `{ id, symbol, threshold_percent }`.
GET `/api/vapid-public-key`, POST `/api/subscribe`, POST `/api/test-notification`.
GET `/api/symbols/search?q=` → `{ results: [{ symbol, sector, kind: "stock"|"etf"|"held"|"nse"|"yahoo", name?, exchange?, held }] }`

## Market data
GET `/api/quotes/master` →
```
{ as_of: ISO|null,
  stocks: Row[], etfs: Row[], global: Row[] }
Row = { symbol, sector, list: "stocks"|"etfs"|"global", custom: boolean,
        price, open, prev_close, pct_change, pct_from_open, day_low, day_high, week_low, week_high }   // numbers or null
```
GET `/api/indices` → `{ as_of, indices: [{ key, label, symbol, price, prev_close, pct_change }], header_keys: string[], market_open: boolean, ms_until_open: number }`
GET `/api/markets` → `{ markets: [{ key, label, timezone, is_open, local_time, opens_at, closes_at, ms_until_open, next_open, last_close }] }`
GET `/api/sectors` → `{ sectors: string[], custom: [{ symbol, sector, list }] }`
POST `/api/symbols` `{ symbol, sector, list: "stocks"|"etfs", skip_validation? }` → the added row. PATCH `/api/symbols/:symbol` `{ sector?, list? }`. DELETE `/api/symbols/:symbol`. (Only custom symbols are editable/deletable.)

## IPOs
GET `/api/ipos` → `{ as_of, live: Ipo[], upcoming: Ipo[], closed: Ipo[], listed: Ipo[] }`
`Ipo = { symbol, name, is_sme, open_date, close_date, listing_date, price_band, issue_size, subscription (number|null), notify_pref (bool|null), notify_effective (bool),
 // listed only: price, prev_close, pct_change, day_low, day_high, week_low, week_high, issue_price, pct_since_ipo }`
POST `/api/ipo-notify` `{ symbol, notify: boolean }`.

## Portfolio
GET `/api/portfolios` → `{ portfolios: [{ id, name, created_at }] }`; POST `/api/portfolios` `{ name }` → portfolio; PATCH `/api/portfolios/:id` `{ name }`; DELETE `/api/portfolios/:id` (also deletes its txns).
GET `/api/portfolios/:id/summary` →
```
{ portfolio, totals: { invested, current_value, pnl, pnl_pct, day_pnl, realized_pnl },
  holdings: [{ symbol, sector, qty, avg_price, invested, price, value, pnl, pnl_pct, day_change_pct, weight_pct }],
  closed:   [{ symbol, qty, buy_avg, sell_avg, realized_pnl }],
  allocation: { by_stock: [{ label, value, weight_pct }], by_sector: [{ label, value, weight_pct }] },
  anomalies: [{ symbol, message }], as_of }
```
GET `/api/portfolios/:id/transactions?symbol=&limit=&offset=` → `{ transactions: Txn[], total }`
`Txn = { id, portfolio_id, symbol, side: "BUY"|"SELL", qty, price, fees, date: "YYYY-MM-DD", notes }`
POST `/api/portfolios/:id/transactions` (Txn without id) → Txn. PATCH/DELETE `/api/portfolios/:id/transactions/:txnId`.
GET `/api/portfolios/:id/symbol-search?q=` same shape as `/api/symbols/search`.
GET `/api/portfolios/:id/history` → `{ points: [{ date, value, invested }] }`

## Profits (realised sales ledger)
GET `/api/profit/meta` → `{ default_sell_date: "YYYY-MM-DD", today, financial_years: string[] }`
GET/POST `/api/profit/holders` → holder `{ id, name, bank_name }`; PATCH/DELETE `/api/profit/holders/:id`. GET returns `{ holders: [...] }`.
GET `/api/profit/sales?fy=` → `{ sales: Sale[], summary: { total_profit, total_charges, total_tax, count, by_holder: [{ holder_id, name, profit }] } }`
`Sale = { id, symbol, kind: "STOCK"|"IPO", holder_id, holder_name, qty, buy_price, sell_price, charges, sell_date, buy_date|null, ipo_funded_by|null, notes|null,
  profit, holding_days|null, term: "SHORT"|"LONG"|null, tax_estimate|null }`
POST `/api/profit/sales` (body exactly as RecordSale submits) → Sale. PATCH/DELETE `/api/profit/sales/:id`.
