"use client";

import React, { useCallback, useState } from "react";
import {
  ArrowDownRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Filter,
  MessageSquare,
  Package,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Users,
} from "lucide-react";
import { DATASET_MAX_DATE, DATASET_MIN_DATE, DATE_PRESETS } from "@/lib/dates";
import type {
  AskStreamEvent,
  MerchantAnswer,
  MetricCallTrace,
} from "@/lib/qa-engine";
import type { ChartFocus, DashboardSummary, DatePresetKey } from "@/lib/types";
import { DashboardCharts } from "./Charts";

interface CustomerOption {
  customer_id: string;
  is_repeat_customer: boolean;
  order_count: number;
  has_returns: boolean;
}

interface ProductOption {
  product_id: string;
  product_title: string;
  product_category: string;
}

interface DashboardClientProps {
  initialSummary: DashboardSummary;
  availableCustomers: CustomerOption[];
  availableProducts: ProductOption[];
  openRouterConfigured: boolean;
  defaultModel: string;
  totalUntrimmedRows: number;
}

const SAMPLE_QUESTIONS = [
  "Compare revenue and returns this week vs last week",
  "Which products had returns this month?",
  "Why are customers returning items this month?",
  "Show orders and returns for customer C-10233",
  "Which sales channel had the highest net revenue this month?",
  "Which orders are unfulfilled right now?",
];

function fmtMoney(n: number): string {
  return `$${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function DashboardClient({
  initialSummary,
  availableCustomers,
  availableProducts,
  openRouterConfigured,
  defaultModel,
  totalUntrimmedRows,
}: DashboardClientProps) {
  const [summary, setSummary] = useState<DashboardSummary>(initialSummary);
  const [preset, setPreset] = useState<DatePresetKey>(
    initialSummary.dateRange.preset
  );
  const [startDate, setStartDate] = useState<string>(
    initialSummary.dateRange.startDate
  );
  const [endDate, setEndDate] = useState<string>(
    initialSummary.dateRange.endDate
  );
  const [customerId, setCustomerId] = useState<string>("");
  const [productId, setProductId] = useState<string>("");
  const [loadingMetrics, setLoadingMetrics] = useState<boolean>(false);

  const [question, setQuestion] = useState<string>("");
  const [asking, setAsking] = useState<boolean>(false);
  const [qaResult, setQaResult] = useState<MerchantAnswer | null>(null);
  const [qaError, setQaError] = useState<string | null>(null);
  const [chartFocus, setChartFocus] = useState<ChartFocus | null>(null);
  const [showTrace, setShowTrace] = useState<boolean>(false);
  const [selectedModel, setSelectedModel] = useState<string>(defaultModel);

  const fetchMetrics = useCallback(
    async (params: {
      nextPreset: DatePresetKey;
      nextStart: string;
      nextEnd: string;
      nextCustomerId: string;
      nextProductId: string;
    }) => {
      setLoadingMetrics(true);
      try {
        const qs = new URLSearchParams({
          preset: params.nextPreset,
          startDate: params.nextStart,
          endDate: params.nextEnd,
        });
        if (params.nextCustomerId) {
          qs.set("customerId", params.nextCustomerId);
        }
        if (params.nextProductId) {
          qs.set("productId", params.nextProductId);
        }
        const res = await fetch(`/api/metrics?${qs.toString()}`);
        if (!res.ok) throw new Error("Failed to load metrics");
        const data = (await res.json()) as { summary: DashboardSummary };
        setSummary(data.summary);
      } finally {
        setLoadingMetrics(false);
      }
    },
    []
  );

  const handlePresetClick = (nextPreset: Exclude<DatePresetKey, "custom">) => {
    const cfg = DATE_PRESETS[nextPreset];
    setPreset(nextPreset);
    setStartDate(cfg.startDate);
    setEndDate(cfg.endDate);
    void fetchMetrics({
      nextPreset,
      nextStart: cfg.startDate,
      nextEnd: cfg.endDate,
      nextCustomerId: customerId,
      nextProductId: productId,
    });
  };

  const handleCustomDateChange = (nextStart: string, nextEnd: string) => {
    setPreset("custom");
    setStartDate(nextStart);
    setEndDate(nextEnd);
    if (nextStart && nextEnd) {
      void fetchMetrics({
        nextPreset: "custom",
        nextStart,
        nextEnd,
        nextCustomerId: customerId,
        nextProductId: productId,
      });
    }
  };

  const handleCustomerChange = (nextCustomerId: string) => {
    setCustomerId(nextCustomerId);
    if (nextCustomerId) {
      setChartFocus("customers");
    }
    void fetchMetrics({
      nextPreset: preset,
      nextStart: startDate,
      nextEnd: endDate,
      nextCustomerId,
      nextProductId: productId,
    });
  };

  const handleProductChange = (nextProductId: string) => {
    setProductId(nextProductId);
    if (nextProductId) {
      setChartFocus("product_returns");
    }
    void fetchMetrics({
      nextPreset: preset,
      nextStart: startDate,
      nextEnd: endDate,
      nextCustomerId: customerId,
      nextProductId,
    });
  };

  const handleResetFilters = () => {
    const cfg = DATE_PRESETS.this_month;
    setPreset("this_month");
    setStartDate(cfg.startDate);
    setEndDate(cfg.endDate);
    setCustomerId("");
    setProductId("");
    setChartFocus(null);
    void fetchMetrics({
      nextPreset: "this_month",
      nextStart: cfg.startDate,
      nextEnd: cfg.endDate,
      nextCustomerId: "",
      nextProductId: "",
    });
  };

  const handleAsk = async (submittedQuestion?: string) => {
    const q = (submittedQuestion ?? question).trim();
    if (!q) return;
    if (submittedQuestion) {
      setQuestion(submittedQuestion);
    }
    setAsking(true);
    setQaError(null);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          preset,
          startDate,
          endDate,
          customerId: customerId || undefined,
          productId: productId || undefined,
          model: selectedModel,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json()) as { error?: string };
        throw new Error(errData.error || "Failed to answer question");
      }

      if (!res.body) {
        throw new Error("Empty response stream");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;

          const event = JSON.parse(payload) as AskStreamEvent;
          if (event.type === "meta") {
            setQaResult({
              answer: "",
              provider: event.provider,
              model: event.model,
              dateRange: event.dateRange,
              comparisonDateRange: event.comparisonDateRange,
              appliedFilters: event.appliedFilters,
              chartFocus: event.chartFocus,
              metricsUsed: event.metricsUsed,
              summary: event.summary,
            });
            setChartFocus(event.chartFocus);
            // Sync dashboard view to the exact dates, filters, and summary backing the answer
            setSummary(event.summary);
            setPreset(event.dateRange.preset);
            setStartDate(event.dateRange.startDate);
            setEndDate(event.dateRange.endDate);
            setCustomerId(event.appliedFilters.customerId ?? "");
            setProductId(event.appliedFilters.productId ?? "");
          } else if (event.type === "delta") {
            setQaResult((prev) =>
              prev ? { ...prev, answer: prev.answer + event.text } : prev
            );
          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
      }
    } catch (err) {
      setQaError(
        err instanceof Error ? err.message : "Could not process question"
      );
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Store Order History
            </h1>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200">
              {totalUntrimmedRows} line items · returns kept in (untrimmed)
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Timeline: May 1 – Oct 27, 2025 · Anchor week starts{" "}
            <span className="font-medium text-slate-800">Mon, Oct 27, 2025</span>{" "}
            · Returns checked via <code className="font-mono text-xs">return_date</code>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
              openRouterConfigured
                ? "bg-blue-50 text-blue-700 ring-1 ring-blue-200"
                : "bg-slate-100 text-slate-700 ring-1 ring-slate-200"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {openRouterConfigured
              ? `OpenRouter Ready (${defaultModel})`
              : "Deterministic Engine (Add OPENROUTER_API_KEY for LLM)"}
          </span>
        </div>
      </header>

      {/* Ask Your Store Q&A Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Ask Your Store
              </h2>
              <p className="text-xs text-slate-500">
                Ask any question — answers run directly on the{" "}
                <code className="font-mono">(startDate, endDate)</code> metric
                functions and update the charts below.
              </p>
            </div>
          </div>
          {openRouterConfigured && (
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span>Model:</span>
              <input
                type="text"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="w-52 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                aria-label="OpenRouter model"
              />
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk();
          }}
          className="flex flex-col gap-2.5 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder='e.g. "What were my returns and net revenue this month?" or "Show customer C-10233"'
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {asking ? "Analyzing..." : "Ask"}
          </button>
        </form>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {SAMPLE_QUESTIONS.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => void handleAsk(sample)}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
            >
              {sample}
            </button>
          ))}
        </div>

        {qaError && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {qaError}
          </div>
        )}

        {qaResult && (
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-blue-600 px-2.5 py-0.5 font-medium text-white">
                  {qaResult.provider === "openrouter"
                    ? `OpenRouter · ${qaResult.model}`
                    : "Metric Engine"}
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200">
                  {qaResult.dateRange.label} ({qaResult.dateRange.startDate} →{" "}
                  {qaResult.dateRange.endDate})
                </span>
                {qaResult.comparisonDateRange && (
                  <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200">
                    vs {qaResult.comparisonDateRange.label} (
                    {qaResult.comparisonDateRange.startDate} →{" "}
                    {qaResult.comparisonDateRange.endDate})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowTrace((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
              >
                {showTrace ? "Hide" : "Show"} metric functions used
                {showTrace ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <div className="whitespace-pre-line text-sm leading-relaxed text-slate-800">
              {qaResult.answer}
            </div>

            {showTrace && (
              <div className="mt-3 grid grid-cols-1 gap-2 border-t border-blue-100 pt-3 sm:grid-cols-2 lg:grid-cols-3">
                {qaResult.metricsUsed.map((m: MetricCallTrace, i: number) => (
                  <div
                    key={`${m.fn}-${i}`}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <div className="font-mono font-semibold text-slate-900">
                      {m.fn}({m.args.startDate}, {m.args.endDate})
                    </div>
                    <div className="mt-0.5 text-slate-600">{m.resultSummary}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Date Presets & Entity Filters */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Date presets */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              Dates
            </span>
            {(
              [
                "this_week",
                "last_week",
                "this_month",
                "last_month",
                "all_time",
              ] as const
            ).map((key) => {
              const cfg = DATE_PRESETS[key];
              const active = preset === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handlePresetClick(key)}
                  title={cfg.description}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-slate-900 text-white shadow-xs"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {cfg.label}
                </button>
              );
            })}

            <div className="flex items-center gap-1.5 pl-1">
              <input
                type="date"
                min={DATASET_MIN_DATE}
                max={DATASET_MAX_DATE}
                value={startDate}
                onChange={(e) => handleCustomDateChange(e.target.value, endDate)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-800"
                aria-label="Start date"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                min={DATASET_MIN_DATE}
                max={DATASET_MAX_DATE}
                value={endDate}
                onChange={(e) =>
                  handleCustomDateChange(startDate, e.target.value)
                }
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-800"
                aria-label="End date"
              />
            </div>
          </div>

          {/* Customer ID & Product filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <Filter className="h-3.5 w-3.5" />
              Filters
            </span>

            <select
              value={customerId}
              onChange={(e) => handleCustomerChange(e.target.value)}
              aria-label="Filter by customer_id"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              <option value="">All Customers (customer_id)</option>
              {availableCustomers.map((c) => (
                <option key={c.customer_id} value={c.customer_id}>
                  {c.customer_id} · {c.order_count} order
                  {c.order_count === 1 ? "" : "s"}
                  {c.has_returns ? " (has return)" : ""}
                </option>
              ))}
            </select>

            <select
              value={productId}
              onChange={(e) => handleProductChange(e.target.value)}
              aria-label="Filter by product_id"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              <option value="">All Products</option>
              {availableProducts.map((p) => (
                <option key={p.product_id} value={p.product_id}>
                  {p.product_id} · {p.product_title}
                </option>
              ))}
            </select>

            {(customerId || productId || preset !== "this_month") && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* KPI Cards */}
      <section
        className={`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 ${
          loadingMetrics ? "opacity-60 transition-opacity" : ""
        }`}
      >
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Gross Revenue</span>
            <Package className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {fmtMoney(summary.kpis.grossRevenue)}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {summary.kpis.orderCount} orders · {summary.kpis.unitsSold} units
            (returned items kept in)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Refunds (by return_date)</span>
            <ArrowDownRight className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-rose-600">
            {fmtMoney(summary.kpis.refundAmount)}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {summary.kpis.returnedItemCount} returned unit
            {summary.kpis.returnedItemCount === 1 ? "" : "s"} ·{" "}
            {summary.kpis.returnRate}% return rate
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Net Revenue</span>
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              AOV {fmtMoney(summary.kpis.averageOrderValue)}
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-emerald-700">
            {fmtMoney(summary.kpis.netRevenue)}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Discounts applied: {fmtMoney(summary.kpis.discountTotal)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Customers (customer_id)</span>
            <Users className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
            {summary.kpis.uniqueCustomerCount} unique
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {summary.kpis.repeatCustomerCount} repeat (
            {summary.kpis.repeatCustomerRate}%)
          </p>
        </div>
      </section>

      {/* Charts */}
      <DashboardCharts
        summary={summary}
        chartFocus={chartFocus}
        onSelectCustomer={handleCustomerChange}
        onSelectProduct={handleProductChange}
      />

      {/* Product Returns & Metrics Table */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Product Breakdown (Returns Checked via{" "}
              <code className="font-mono text-sm">return_date</code>)
            </h2>
            <p className="text-xs text-slate-500">
              Products ordered or returned in {summary.dateRange.startDate} →{" "}
              {summary.dateRange.endDate}. Returned items remain intact.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-medium">Product</th>
                <th className="px-3 py-2.5 font-medium">Category</th>
                <th className="px-3 py-2.5 text-right font-medium">Units Sold</th>
                <th className="px-3 py-2.5 text-right font-medium">Gross</th>
                <th className="px-3 py-2.5 text-right font-medium">
                  Returned (return_date)
                </th>
                <th className="px-3 py-2.5 text-right font-medium">Refunds</th>
                <th className="px-3 py-2.5 text-right font-medium">Net</th>
                <th className="px-3 py-2.5 font-medium">Return Dates &amp; Reasons</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summary.products.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-3 py-6 text-center text-slate-500"
                  >
                    No product orders or returns in this range.
                  </td>
                </tr>
              ) : (
                summary.products.map((p) => (
                  <tr key={p.product_id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => handleProductChange(p.product_id)}
                        className="font-medium text-blue-700 hover:underline"
                      >
                        {p.product_title}
                      </button>
                      <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                        {p.product_id}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {p.product_category}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {p.units_sold}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {fmtMoney(p.gross_revenue)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {p.returned_units > 0 ? (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
                          {p.returned_units} ({p.return_rate}%)
                        </span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-rose-600">
                      {fmtMoney(p.refund_amount)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-emerald-700">
                      {fmtMoney(p.net_revenue)}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {p.return_dates.length > 0 ? (
                        <span>
                          {p.return_dates.join(", ")} ·{" "}
                          <span className="text-slate-500">
                            {p.return_reasons.join(", ")}
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Untrimmed Order & Return Ledger */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Order &amp; Return Ledger (Nothing Trimmed)
            </h2>
            <p className="text-xs text-slate-500">
              Showing {summary.combinedLedger.length} line item
              {summary.combinedLedger.length === 1 ? "" : "s"} (orders placed OR
              returned by <code className="font-mono">return_date</code> in{" "}
              {summary.dateRange.startDate} → {summary.dateRange.endDate}).
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-medium">Order</th>
                <th className="px-3 py-2.5 font-medium">order_date</th>
                <th className="px-3 py-2.5 font-medium">customer_id</th>
                <th className="px-3 py-2.5 font-medium">Product &amp; Variant</th>
                <th className="px-3 py-2.5 font-medium">Channel</th>
                <th className="px-3 py-2.5 font-medium">Fulfillment</th>
                <th className="px-3 py-2.5 text-right font-medium">Qty</th>
                <th className="px-3 py-2.5 text-right font-medium">Line Total</th>
                <th className="px-3 py-2.5 font-medium">Return Status (return_date)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summary.combinedLedger.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-3 py-6 text-center text-slate-500"
                  >
                    No order or return line items match the selected dates and
                    filters.
                  </td>
                </tr>
              ) : (
                summary.combinedLedger.map((item) => (
                  <tr key={item.line_item_id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono font-medium text-slate-900">
                      {item.order_id}
                      <div className="text-[10px] text-slate-400">
                        {item.line_item_id}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-700">
                      {item.order_date}
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => handleCustomerChange(item.customer_id)}
                        className="font-mono font-semibold text-blue-700 hover:underline"
                      >
                        {item.customer_id}
                      </button>
                      {item.is_repeat_customer && (
                        <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                          repeat
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-900">
                        {item.product_title}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {item.variant}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {item.sales_channel}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          item.fulfillment_status === "fulfilled"
                            ? "bg-emerald-50 text-emerald-700"
                            : item.fulfillment_status === "partially_fulfilled"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {item.fulfillment_status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {item.quantity}
                    </td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                      {fmtMoney(item.line_total)}
                    </td>
                    <td className="px-3 py-2.5">
                      {item.returned ? (
                        <div className="space-y-0.5">
                          <span className="inline-block rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                            Returned {item.return_date} ·{" "}
                            {fmtMoney(item.refund_amount)}
                          </span>
                          <div className="text-[11px] text-slate-500">
                            {item.return_reason}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Kept</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
