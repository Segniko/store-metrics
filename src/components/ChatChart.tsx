"use client";

import React, { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Loader2 } from "lucide-react";
import type { DashboardSummary } from "@/lib/types";

interface ChatChartProps {
  summary: DashboardSummary | null;
  isStreamingChart: boolean;
  statusMessage: string;
  activeStage: "resolving_dates" | "computing_metrics" | "building_chart" | null;
}

interface ChartDatum {
  key: string;
  product_id: string;
  product_title: string;
  sales_amount: number;
  refund_amount: number;
  return_date: string;
  return_reason: string;
  returned: boolean;
  order_id: string;
  order_date: string;
  customer_id: string;
}

function fmtMoney(n: number): string {
  return `$${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function CustomChatTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1.5">
        <span className="font-mono font-bold text-slate-900">
          {d.product_id}
        </span>
        <span className="font-medium text-slate-700">{d.product_title}</span>
      </div>
      <div className="mt-2 space-y-1">
        <div className="flex justify-between gap-4">
          <span className="text-slate-500">Sales Amount:</span>
          <span className="font-semibold tabular-nums text-slate-900">
            {fmtMoney(d.sales_amount)}
          </span>
        </div>
        {d.order_id !== "All matching" && (
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">Order / Customer:</span>
            <span className="font-mono text-slate-700">
              {d.order_id} · {d.customer_id}
            </span>
          </div>
        )}
        <div className="flex justify-between gap-4">
          <span className="text-slate-500">return_date:</span>
          <span
            className={`font-mono font-medium ${
              d.returned ? "text-rose-600" : "text-slate-400"
            }`}
          >
            {d.return_date}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500">return_reason:</span>
          <span
            className={`font-medium ${
              d.returned ? "text-rose-700" : "text-slate-400"
            }`}
          >
            {d.return_reason}
          </span>
        </div>
        {d.refund_amount > 0 && (
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">Refunded:</span>
            <span className="font-semibold tabular-nums text-rose-600">
              {fmtMoney(d.refund_amount)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatChart({
  summary,
  isStreamingChart,
  statusMessage,
  activeStage,
}: ChatChartProps) {
  const [groupMode, setGroupMode] = useState<"line_items" | "by_product">(
    "line_items"
  );

  const chartData = useMemo<ChartDatum[]>(() => {
    if (!summary) return [];

    if (groupMode === "by_product" || summary.combinedLedger.length > 18) {
      return summary.products.map((p) => ({
        key: p.product_id,
        product_id: p.product_id,
        product_title: p.product_title,
        sales_amount: p.gross_revenue,
        refund_amount: p.refund_amount,
        return_date:
          p.return_dates.length > 0 ? p.return_dates.join(", ") : "Not returned",
        return_reason:
          p.return_reasons.length > 0 ? p.return_reasons.join(", ") : "—",
        returned: p.returned_units > 0,
        order_id: "All matching",
        order_date: `${summary.dateRange.startDate} → ${summary.dateRange.endDate}`,
        customer_id: summary.filters.customerId ?? "All",
      }));
    }

    return summary.combinedLedger.map((item) => ({
      key: item.line_item_id,
      product_id: item.product_id,
      product_title: item.product_title,
      sales_amount: item.line_total,
      refund_amount: item.refund_amount,
      return_date: item.return_date ?? "Not returned",
      return_reason: item.return_reason ?? "—",
      returned: item.returned,
      order_id: item.order_id,
      order_date: item.order_date,
      customer_id: item.customer_id,
    }));
  }, [groupMode, summary]);

  // Loading / streaming state rendered right where the chart will appear
  if (isStreamingChart) {
    const stages = [
      { id: "resolving_dates", label: "Resolving date window & filters" },
      { id: "computing_metrics", label: "Checking returns, sales & customers" },
      { id: "building_chart", label: "Getting your chart ready" },
    ] as const;

    const currentIdx = activeStage
      ? stages.findIndex((s) => s.id === activeStage)
      : 2;

    return (
      <section
        aria-live="polite"
        aria-busy="true"
        className="flex h-full min-h-[480px] flex-col justify-between rounded-2xl border border-blue-200 bg-white p-6 shadow-xs"
      >
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {statusMessage || "Getting your chart ready..."}
              </p>
              <p className="text-xs text-slate-500">
                Preparing product sales, return dates, and return reasons from
                Store Order History
              </p>
            </div>
          </div>

          {/* Behind-the-scenes stage indicators */}
          <div className="mt-5 flex flex-wrap gap-2">
            {stages.map((s, idx) => {
              const done = idx < currentIdx;
              const active = idx === currentIdx;
              return (
                <span
                  key={s.id}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                    active
                      ? "bg-blue-600 text-white"
                      : done
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {s.label}
                </span>
              );
            })}
          </div>
        </div>

        {/* Animated chart skeleton directly in the chart slot */}
        <div className="my-6 flex h-64 items-end justify-around gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-5">
          {[45, 82, 60, 95, 52, 74, 38].map((heightPct, idx) => (
            <div
              key={idx}
              className="flex w-full max-w-[44px] flex-col items-center gap-2"
            >
              <div
                style={{ height: `${heightPct}%` }}
                className="w-full animate-pulse rounded-t-lg bg-slate-200"
              />
              <div className="h-2.5 w-10 animate-pulse rounded bg-slate-200" />
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="h-3 w-48 animate-pulse rounded bg-slate-100" />
          <div className="h-3 w-72 animate-pulse rounded bg-slate-100" />
        </div>
      </section>
    );
  }

  if (!summary) {
    return (
      <section className="flex h-full min-h-[480px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
          <BarChart3 className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-base font-semibold text-slate-900">
          Your Store Chart Appears Here
        </h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
          Ask a question in the chat on the right — for example,{" "}
          <span className="font-medium text-slate-700">
            &ldquo;Which jackets came back last week?&rdquo;
          </span>{" "}
          — to view sales amount on the Y-axis alongside{" "}
          <code className="font-mono">product_id</code>,{" "}
          <code className="font-mono">return_date</code>, and{" "}
          <code className="font-mono">return_reason</code>.
        </p>
      </section>
    );
  }

  return (
    <section className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Sales Amount by <code className="font-mono text-sm">product_id</code>
            </h2>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              {summary.dateRange.label} ({summary.dateRange.startDate} →{" "}
              {summary.dateRange.endDate})
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Y-axis shows Sales Amount ($) · Blue = kept · Rose = returned (with{" "}
            <code className="font-mono">return_date</code> &amp;{" "}
            <code className="font-mono">return_reason</code>)
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setGroupMode("line_items")}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              groupMode === "line_items"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Line Items
          </button>
          <button
            type="button"
            onClick={() => setGroupMode("by_product")}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              groupMode === "by_product"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            By product_id
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mb-4 grid grid-cols-3 gap-3">
        <div className="rounded-xl bg-slate-50 px-3 py-2">
          <div className="text-[11px] font-medium text-slate-500">
            Gross Sales
          </div>
          <div className="text-sm font-bold tabular-nums text-slate-900">
            {fmtMoney(summary.kpis.grossRevenue)}
          </div>
        </div>
        <div className="rounded-xl bg-rose-50/70 px-3 py-2">
          <div className="text-[11px] font-medium text-rose-700">
            Refunds (return_date)
          </div>
          <div className="text-sm font-bold tabular-nums text-rose-700">
            {fmtMoney(summary.kpis.refundAmount)} ({summary.kpis.returnedItemCount})
          </div>
        </div>
        <div className="rounded-xl bg-emerald-50/70 px-3 py-2">
          <div className="text-[11px] font-medium text-emerald-700">
            Net Revenue
          </div>
          <div className="text-sm font-bold tabular-nums text-emerald-700">
            {fmtMoney(summary.kpis.netRevenue)}
          </div>
        </div>
      </div>

      {/* Chart */}
      {chartData.length === 0 ? (
        <div className="flex h-64 items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">
          No Store Order History rows match this date range or filter.
        </div>
      ) : (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 10, right: 16, left: 10, bottom: 16 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="product_id"
                tick={{ fontSize: 11, fill: "#475569" }}
                axisLine={{ stroke: "#cbd5e1" }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "#64748b" }}
                axisLine={{ stroke: "#cbd5e1" }}
                tickFormatter={(v) => `$${v}`}
                label={{
                  value: "Sales Amount ($)",
                  angle: -90,
                  position: "insideLeft",
                  style: { fontSize: 11, fill: "#64748b", textAnchor: "middle" },
                }}
              />
              <Tooltip content={<CustomChatTooltip />} />
              <Bar
                dataKey="sales_amount"
                name="Sales Amount"
                radius={[5, 5, 0, 0]}
              >
                {chartData.map((entry) => (
                  <Cell
                    key={entry.key}
                    fill={entry.returned ? "#e11d48" : "#2563eb"}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Explicit product_id, return_date, return_reason & sales amount breakdown */}
      {chartData.length > 0 && (
        <div className="mt-4 max-h-56 overflow-y-auto rounded-xl border border-slate-100">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 font-medium">product_id</th>
                <th className="px-3 py-2 font-medium">Product</th>
                <th className="px-3 py-2 font-medium">return_date</th>
                <th className="px-3 py-2 font-medium">return_reason</th>
                <th className="px-3 py-2 text-right font-medium">
                  Sales Amount
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {chartData.map((row) => (
                <tr key={row.key} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                    {row.product_id}
                  </td>
                  <td className="px-3 py-2 text-slate-700">
                    {row.product_title}
                  </td>
                  <td className="px-3 py-2 font-mono">
                    {row.returned ? (
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700">
                        {row.return_date}
                      </span>
                    ) : (
                      <span className="text-slate-400">Not returned</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-600">
                    {row.return_reason}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                    {fmtMoney(row.sales_amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
