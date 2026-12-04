# Store Metrics — Live Merchant Order & Return Dashboard

A simple, accurate **Next.js + TypeScript** analytics dashboard built on **`Store Order History, May to October 2025.csv`** so merchants can ask questions and immediately get answers backed by the right charts, dates, and pure `(startDate, endDate)` metric functions.

## Key Data & Business Rules

1. **Untrimmed Store Order History (May – October 2025)**
   - Every row in [`Store Order History, May to October 2025.csv`](./Store%20Order%20History%2C%20May%20to%20October%202025.csv) (all 28 line items, including the 8 returned items) stays intact and nothing gets trimmed.
   - Gross revenue and order counts retain returned items; refunds and returns are tracked explicitly rather than deleting returned rows.
2. **Anchor Date & Relative Window Definitions**
   - Reference start of "this week": **Monday, October 27, 2025** (`2025-10-27`).
   - **This Week**: `2025-10-27` to `2025-10-27`
   - **Last Week**: `2025-10-20` to `2025-10-26`
   - **This Month**: `2025-10-01` to `2025-10-27`
   - **Last Month**: `2025-09-01` to `2025-09-30`
   - **May – Oct 2025 (All Time)**: `2025-05-01` to `2025-10-27`
3. **Customer & Return Filtering**
   - **Customers** are filtered strictly using `customer_id` (e.g., `C-10233`, `C-10642`).
   - **Returns & Refunds** for any product or period are checked strictly using `return_date` (e.g., order `#2214` was ordered `2025-09-24` and returned `2025-10-06`, so it appears in **This Month** returns; order `#3102` was ordered `2025-10-26` and returned `2025-10-27`, so it appears in **This Week** returns).

---

## One Function Per Metric (`src/lib/metrics.ts`)

Every metric in [`src/lib/metrics.ts`](./src/lib/metrics.ts) is an independent exported TypeScript function taking `(startDate: string, endDate: string, options?: MetricFilterOptions)` where `options` supports `{ customerId?, productId?, salesChannel?, items? }`:

| Metric Function | Description | Date Field Used |
| --- | --- | --- |
| `getGrossRevenue(startDate, endDate, options?)` | Sum of `line_total` (returned items stay in) | `order_date` |
| `getRefundAmount(startDate, endDate, options?)` | Sum of `refund_amount` for returned items | `return_date` |
| `getNetRevenue(startDate, endDate, options?)` | `getGrossRevenue - getRefundAmount` | `order_date` / `return_date` |
| `getDiscountTotal(startDate, endDate, options?)` | Sum of `discount_amount` | `order_date` |
| `getOrderCount(startDate, endDate, options?)` | Count of distinct `order_id` | `order_date` |
| `getUnitsSold(startDate, endDate, options?)` | Sum of `quantity` ordered | `order_date` |
| `getAverageOrderValue(startDate, endDate, options?)` | `getGrossRevenue / getOrderCount` | `order_date` |
| `getReturnedItemCount(startDate, endDate, options?)` | Sum of returned `quantity` | `return_date` |
| `getReturnedLineCount(startDate, endDate, options?)` | Count of returned line items | `return_date` |
| `getReturnRate(startDate, endDate, options?)` | `(getReturnedItemCount / getUnitsSold) * 100` | `return_date` / `order_date` |
| `getUniqueCustomerCount(startDate, endDate, options?)` | Distinct `customer_id` count | `order_date` |
| `getRepeatCustomerCount(startDate, endDate, options?)` | Distinct repeat `customer_id` count | `order_date` |
| `getRepeatCustomerRate(startDate, endDate, options?)` | Percentage of ordering customers who are repeat | `order_date` |
| `getCustomerMetrics(startDate, endDate, options?)` | Per-`customer_id` spend, orders, returns, refunds | `order_date` & `return_date` |
| `getProductMetrics(startDate, endDate, options?)` | Per-product sales, returns, return rate & reasons | `order_date` & `return_date` |
| `getReturnReasonsBreakdown(startDate, endDate, options?)` | Returns & refund share grouped by `return_reason` | `return_date` |
| `getSalesChannelBreakdown(startDate, endDate, options?)` | Gross, refunds, net revenue by `sales_channel` | `order_date` & `return_date` |
| `getFulfillmentStatusBreakdown(startDate, endDate, options?)` | Line items & orders by `fulfillment_status` | `order_date` |
| `getTimeSeriesMetrics(startDate, endDate, options?)` | Daily (<=35d) or monthly (>35d) revenue vs refunds | `order_date` & `return_date` |
| `getFilteredOrderHistory(startDate, endDate, options?)` | Untrimmed orders + returns ledger in window | `order_date` & `return_date` |
| `getReturnsMetrics(startDate, endDate, options?)` | Combined returns summary, by product & reason | `return_date` |
| `getSalesMetrics(startDate, endDate, options?)` | Combined gross/net revenue, orders, channels & series | `order_date` & `return_date` |
| `getRepeatCustomerMetrics(startDate, endDate, options?)` | Combined unique & repeat customer breakdown | `order_date` & `return_date` |

---

## Dashboard & Live Q&A Architecture

- **Dashboard & Chat UI** ([`src/components/DashboardClient.tsx`](./src/components/DashboardClient.tsx), [`src/app/chat/page.tsx`](./src/app/chat/page.tsx), [`src/components/ChatClient.tsx`](./src/components/ChatClient.tsx), [`src/components/ChatChart.tsx`](./src/components/ChatChart.tsx), [`src/components/Charts.tsx`](./src/components/Charts.tsx)):
  - `/` — Full dashboard with date preset buttons (`This Week`, `Last Week`, `This Month`, `Last Month`, `May – Oct 2025`), custom date inputs, `customer_id` / `product_id` filters, KPIs, charts, and the untrimmed Order & Return Ledger.
  - `/chat` — Dedicated split-screen chat workspace with the chart on the left (`Sales Amount` on the Y-axis with `product_id`, `return_date`, and `return_reason`), a live streaming loading state (`"Getting your chart ready..."`) replaced seamlessly by the chart, and a follow-up confirmation prompt once the data arrives.
- **API Endpoints**:
  - `GET /api/metrics?preset=...&startDate=...&endDate=...&customerId=...&productId=...`
  - `POST /api/ask` with `{ question, preset, startDate, endDate, customerId, productId, model }`
- **OpenRouter Tool Calling & Streaming Fallback** ([`src/lib/qa-engine.ts`](./src/lib/qa-engine.ts)):
  - The three metric functions exposed to the model (spelled exactly as in code) are `getReturnsMetrics`, `getSalesMetrics`, and `getRepeatCustomerMetrics`.
  - For each merchant question, relative date phrases like `'last week'` are converted into exact `startDate` and `endDate` values (e.g., `2025-10-20` to `2025-10-26`), and the model calls `getReturnsMetrics`, `getSalesMetrics`, and `getRepeatCustomerMetrics` while streaming the reply via SSE (`POST /api/ask`).
  - When `OPENROUTER_API_KEY` is unset, it automatically streams the built-in deterministic query engine backed by the exact same `(startDate, endDate)` functions.

---

## How to Run the App

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables (`.env.example`)
Copy `.env.example` to `.env.local` (or `.env`) — note that `.env` and `.env*.local` are gitignored and never pushed to GitHub:
```bash
cp .env.example .env.local
```

Contents of [`.env.example`](./.env.example):
```env
# OpenRouter API configuration for live merchant Q&A
OPENROUTER_API_KEY=
OPENROUTER_MODEL=anthropic/claude-3.5-sonnet
OPENROUTER_SITE_URL=http://localhost:3000
OPENROUTER_APP_NAME=Store Order History Dashboard
```

### 3. Start the development server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

### 4. Run tests, typecheck, and production build
```bash
npm test
npm run typecheck
npm run build
```

---

## Example Question (Streaming Chat Route)

**Merchant Question:**
> `"How were returns, sales, and repeat customers last week?"`

1. **Date resolution**: `'last week'` resolves to `startDate = "2025-10-20"` and `endDate = "2025-10-26"` (anchored to Monday `2025-10-27` as `'this week'`).
2. **Metric functions called**: The streaming route `POST /api/ask` invokes all three exact-named functions:
   - `getReturnsMetrics("2025-10-20", "2025-10-26")` → `4` returned units (by `return_date`), `$792.15` refunded, `57.14%` return rate
   - `getSalesMetrics("2025-10-20", "2025-10-26")` → `$543.50` gross revenue across `4` orders (`7` units), `$-248.65` net revenue
   - `getRepeatCustomerMetrics("2025-10-20", "2025-10-26")` → `2` repeat customers out of `4` unique customers (`50%`)
3. **Example streaming request**:
   ```bash
   curl -N -X POST http://localhost:3000/api/ask \
     -H "Content-Type: application/json" \
     -d '{"question":"How were returns, sales, and repeat customers last week?","preset":"this_month"}'
   ```
   Returns `text/event-stream` SSE chunks (`meta` → `delta` tokens → `done`) and updates the dashboard KPIs, dates, and charts to `2025-10-20` – `2025-10-26`.

---

## Project Structure

```text
├── .claude/
│   └── settings.json                        # Claude Code project settings
├── CLAUDE.md                                # Project rules & OpenRouter guidance
├── Store Order History, May to October 2025.csv
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── ask/route.ts                 # Live merchant Q&A endpoint (OpenRouter + fallback)
│   │   │   └── metrics/route.ts             # Metrics summary endpoint
│   │   ├── chat/
│   │   │   └── page.tsx                     # Split-screen /chat route
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx                         # Server-rendered initial dashboard
│   ├── components/
│   │   ├── Charts.tsx                       # Recharts visualizations
│   │   ├── ChatChart.tsx                    # Left-side /chat chart & loading state
│   │   ├── ChatClient.tsx                   # Split-screen chat client
│   │   └── DashboardClient.tsx              # Interactive dashboard, filters & Q&A UI
│   └── lib/
│       ├── data.ts                          # Untrimmed CSV loader
│       ├── dates.ts                         # Date presets (Oct 27 anchor) & NL date parser
│       ├── metrics.ts                       # One pure (startDate, endDate) function per metric
│       ├── metrics.test.ts                  # Vitest unit test suite
│       ├── qa-engine.ts                     # OpenRouter tool-calling + deterministic Q&A
│       ├── summary.ts                       # Dashboard summary builder
│       └── types.ts                         # Shared TypeScript interfaces
├── .env.example
├── package.json
├── tsconfig.json
└── vitest.config.ts
```
