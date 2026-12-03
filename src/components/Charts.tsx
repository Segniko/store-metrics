"use client";

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartFocus,
  DashboardSummary,
} from "@/lib/types";

interface ChartsProps {
  summary: DashboardSummary;
  chartFocus: ChartFocus | null;
  onSelectCustomer: (customerId: string) => void;
  onSelectProduct: (productId: string) => void;
}

function fmtMoney(n: number): string {
  return `$${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function DashboardCharts({
  summary,
  chartFocus,
  onSelectCustomer,
  onSelectProduct,
}: ChartsProps) {
  const focusClass = (target: ChartFocus) =>
    chartFocus === target
      ? "ring-2 ring-blue-500 border-blue-300 shadow-md"
      : "border-slate-200 shadow-xs";

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {/* 1. Revenue vs Refunds Over Time */}
      <section
        className={`rounded-2xl border bg-white p-5 transition-all ${focusClass(
          "revenue_vs_refunds"
        )}`}
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Revenue vs Refunds Over Time
            </h2>
            <p className="text-xs text-slate-500">
              Gross revenue by <code className="font-mono">order_date</code>{" "}
              vs refunds by <code className="font-mono">return_date</code>
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
            {summary.dateRange.startDate} → {summary.dateRange.endDate}
          </span>
        </div>

        {summary.timeSeries.length === 0 ? (
          <div className="flex h-64 items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">
            No orders or returns recorded in this date window.
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={summary.timeSeries}
                margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: "#64748b" }}
                  axisLine={{ stroke: "#cbd5e1" }}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: "#64748b" }}
                  axisLine={{ stroke: "#cbd5e1" }}
                  tickFormatter={(v) => `$${v}`}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    fmtMoney(Number(value ?? 0)),
                    String(name ?? ""),
                  ]}
                  contentStyle={{
                    borderRadius: "12px",
                    borderColor: "#cbd5e1",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar
                  dataKey="gross_revenue"
                  name="Gross Revenue"
                  fill="#2563eb"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="refund_amount"
                  name="Refunds (return_date)"
                  fill="#e11d48"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="net_revenue"
                  name="Net Revenue"
                  fill="#059669"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* 2. Product Sales & Returns (by return_date) */}
      <section
        className={`rounded-2xl border bg-white p-5 transition-all ${focusClass(
          "product_returns"
        )}`}
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Product Revenue &amp; Returns
            </h2>
            <p className="text-xs text-slate-500">
              Click any product to filter; returns checked strictly by{" "}
              <code className="font-mono">return_date</code>
            </p>
          </div>
          <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
            {summary.kpis.returnedItemCount} returned unit
            {summary.kpis.returnedItemCount === 1 ? "" : "s"}
          </span>
        </div>

        {summary.products.length === 0 ? (
          <div className="flex h-64 items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">
            No product activity in this date window.
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={summary.products}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  tickFormatter={(v) => `$${v}`}
                />
                <YAxis
                  type="category"
                  dataKey="product_title"
                  width={145}
                  tick={{ fontSize: 11, fill: "#334155" }}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    fmtMoney(Number(value ?? 0)),
                    String(name ?? ""),
                  ]}
                  contentStyle={{
                    borderRadius: "12px",
                    borderColor: "#cbd5e1",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar
                  dataKey="gross_revenue"
                  name="Gross Revenue"
                  fill="#2563eb"
                  radius={[0, 4, 4, 0]}
                  onClick={(entry) => {
                    const pid = (
                      entry as { payload?: { product_id?: string } }
                    )?.payload?.product_id;
                    if (pid) onSelectProduct(pid);
                  }}
                  className="cursor-pointer"
                />
                <Bar
                  dataKey="refund_amount"
                  name="Refunds (return_date)"
                  fill="#e11d48"
                  radius={[0, 4, 4, 0]}
                  onClick={(entry) => {
                    const pid = (
                      entry as { payload?: { product_id?: string } }
                    )?.payload?.product_id;
                    if (pid) onSelectProduct(pid);
                  }}
                  className="cursor-pointer"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* 3. Return Reasons (by return_date) */}
      <section
        className={`rounded-2xl border bg-white p-5 transition-all ${focusClass(
          "return_reasons"
        )}`}
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Return Reasons (by <code className="font-mono">return_date</code>)
            </h2>
            <p className="text-xs text-slate-500">
              Refund total &amp; returned units grouped by reason
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
            {fmtMoney(summary.kpis.refundAmount)} refunded
          </span>
        </div>

        {summary.returnReasons.length === 0 ? (
          <div className="flex h-56 items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">
            No returns with a <code className="mx-1 font-mono">return_date</code>{" "}
            in this period.
          </div>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={summary.returnReasons}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  tickFormatter={(v) => `$${v}`}
                />
                <YAxis
                  type="category"
                  dataKey="return_reason"
                  width={120}
                  tick={{ fontSize: 12, fill: "#334155" }}
                />
                <Tooltip
                  formatter={(value: unknown) => [
                    fmtMoney(Number(value ?? 0)),
                    "Refunded",
                  ]}
                  contentStyle={{
                    borderRadius: "12px",
                    borderColor: "#cbd5e1",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="refund_amount" name="Refund Amount" radius={[0, 6, 6, 0]}>
                  {summary.returnReasons.map((entry, idx) => (
                    <Cell
                      key={entry.return_reason}
                      fill={
                        ["#e11d48", "#f97316", "#eab308", "#8b5cf6"][idx % 4]
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* 4. Sales Channels & Customers / Fulfillment */}
      <section
        className={`rounded-2xl border bg-white p-5 transition-all ${
          chartFocus === "sales_channels" ||
          chartFocus === "customers" ||
          chartFocus === "fulfillment"
            ? "ring-2 ring-blue-500 border-blue-300 shadow-md"
            : "border-slate-200 shadow-xs"
        }`}
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {chartFocus === "customers"
                ? "Customers (by customer_id)"
                : "Sales Channels & Fulfillment"}
            </h2>
            <p className="text-xs text-slate-500">
              {chartFocus === "customers"
                ? "Click any customer_id to isolate their orders & returns"
                : "Gross vs Net revenue per channel + fulfillment breakdown"}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {summary.fulfillmentStatuses.map((f) => (
              <span
                key={f.fulfillment_status}
                className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
              >
                {f.fulfillment_status}: {f.line_item_count}
              </span>
            ))}
          </div>
        </div>

        {chartFocus === "customers" ? (
          <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-100">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-medium">customer_id</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 text-right font-medium">Orders</th>
                  <th className="px-3 py-2 text-right font-medium">Gross</th>
                  <th className="px-3 py-2 text-right font-medium">Refunds</th>
                  <th className="px-3 py-2 text-right font-medium">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.customers.map((c) => (
                  <tr
                    key={c.customer_id}
                    onClick={() => onSelectCustomer(c.customer_id)}
                    className="cursor-pointer hover:bg-blue-50/60"
                  >
                    <td className="px-3 py-2 font-mono font-semibold text-blue-700">
                      {c.customer_id}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          c.is_repeat_customer
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {c.is_repeat_customer ? "Repeat" : "New"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {c.order_count}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {fmtMoney(c.gross_spend)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-rose-600">
                      {fmtMoney(c.refund_total)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-emerald-700">
                      {fmtMoney(c.net_spend)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : summary.salesChannels.length === 0 ? (
          <div className="flex h-56 items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">
            No sales channel activity in this period.
          </div>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={summary.salesChannels}
                margin={{ top: 4, right: 12, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="sales_channel"
                  tick={{ fontSize: 12, fill: "#475569" }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  tickFormatter={(v) => `$${v}`}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => [
                    fmtMoney(Number(value ?? 0)),
                    String(name ?? ""),
                  ]}
                  contentStyle={{
                    borderRadius: "12px",
                    borderColor: "#cbd5e1",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar
                  dataKey="gross_revenue"
                  name="Gross Revenue"
                  fill="#2563eb"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="net_revenue"
                  name="Net Revenue"
                  fill="#059669"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}
