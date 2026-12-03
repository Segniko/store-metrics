# CLAUDE.md

This file provides guidance for Claude Code (and OpenRouter-backed assistants) working in this repository.

## Project Overview
- **Framework**: Next.js (App Router) + TypeScript + Tailwind CSS + Recharts
- **Dataset**: `Store Order History, May to October 2025.csv` (28 line items across May–October 2025)

## Non-Negotiable Data & Date Rules
1. **No trimming**: Returned items and return records stay in the dataset and in gross order metrics. Never strip or truncate rows.
2. **Anchor dates** (reference week starts Monday `2025-10-27`):
   - `this_week`: `2025-10-27` to `2025-10-27`
   - `last_week`: `2025-10-20` to `2025-10-26`
   - `this_month`: `2025-10-01` to `2025-10-27`
   - `last_month`: `2025-09-01` to `2025-09-30`
   - `all_time`: `2025-05-01` to `2025-10-27`
3. **Customer filtering**: Always filter customers using `customer_id` (e.g., `C-10233`).
4. **Return filtering**: Always check returns of any product using `return_date` (not `order_date`).
5. **One function per metric**: All metric functions live in `src/lib/metrics.ts` and accept `(startDate, endDate, options?)`.
6. **Three LLM metric tools & streaming Q&A**: The three metric function names exposed to the OpenRouter model (spelled exactly as in code) are:
   - `getReturnsMetrics` (returns checked via `return_date`)
   - `getSalesMetrics` (sales & revenue metrics)
   - `getRepeatCustomerMetrics` (repeat customer metrics filtered by `customer_id`)
   The model should call these three (`getReturnsMetrics`, `getSalesMetrics`, `getRepeatCustomerMetrics`) per question while it streams the reply via `POST /api/ask`, turning relative phrases like `'last week'` into exact `startDate` and `endDate` strings such as `2025-10-20` to `2025-10-26`.

## Environment (OpenRouter)
Copy `.env.example` to `.env.local` and set:
- `OPENROUTER_API_KEY`
- `OPENROUTER_MODEL` (e.g., `anthropic/claude-3.5-sonnet`)

## Commands
- `npm run dev` — Start development server
- `npm run test` — Run Vitest unit tests
- `npm run typecheck` — Run `tsc --noEmit`
- `npm run build` — Production Next.js build
