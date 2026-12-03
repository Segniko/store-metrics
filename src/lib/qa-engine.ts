import { getDistinctProducts, getStoreOrderHistory } from "./data";
import {
  DATASET_MAX_DATE,
  DATASET_MIN_DATE,
  detectDateRangeFromQuestion,
  resolveDatePreset,
} from "./dates";
import {
  getCustomerMetrics,
  getFilteredOrderHistory,
  getGrossRevenue,
  getNetRevenue,
  getOrderCount,
  getProductMetrics,
  getRefundAmount,
  getReturnRate,
  getReturnedItemCount,
  getTimeSeriesMetrics,
} from "./metrics";
import { buildDashboardSummary } from "./summary";
import {
  ChartFocus,
  DashboardSummary,
  DateRange,
  MetricFilterOptions,
} from "./types";

export const CORE_METRIC_TOOL_NAMES = [
  "getTimeSeriesMetrics",
  "getProductMetrics",
  "getCustomerMetrics",
] as const;

export type CoreMetricToolName = (typeof CORE_METRIC_TOOL_NAMES)[number];

export interface MetricCallTrace {
  fn: string;
  args: {
    startDate: string;
    endDate: string;
    customerId?: string;
    productId?: string;
    salesChannel?: string;
  };
  resultSummary: string;
}

export interface MerchantAnswer {
  answer: string;
  provider: "openrouter" | "deterministic";
  model: string | null;
  dateRange: DateRange;
  comparisonDateRange: DateRange | null;
  appliedFilters: {
    customerId: string | null;
    productId: string | null;
    salesChannel: string | null;
  };
  chartFocus: ChartFocus;
  metricsUsed: MetricCallTrace[];
  summary: DashboardSummary;
}

export type AskStreamEvent =
  | {
      type: "meta";
      provider: "openrouter" | "deterministic";
      model: string | null;
      dateRange: DateRange;
      comparisonDateRange: DateRange | null;
      appliedFilters: {
        customerId: string | null;
        productId: string | null;
        salesChannel: string | null;
      };
      chartFocus: ChartFocus;
      metricsUsed: MetricCallTrace[];
      summary: DashboardSummary;
    }
  | { type: "delta"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };

function fmtMoney(n: number): string {
  return `$${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function extractFiltersFromQuestion(
  question: string,
  fallbackFilters?: MetricFilterOptions
): MetricFilterOptions {
  const filters: MetricFilterOptions = {
    customerId: fallbackFilters?.customerId,
    productId: fallbackFilters?.productId,
    salesChannel: fallbackFilters?.salesChannel,
  };

  const customerMatch = question.match(/\b(C-\d+)\b/i);
  if (customerMatch) {
    filters.customerId = customerMatch[1].toUpperCase();
  }

  const productIdMatch = question.match(/\b(P-\d+)\b/i);
  if (productIdMatch) {
    filters.productId = productIdMatch[1].toUpperCase();
  } else {
    const qLower = question.toLowerCase();
    const products = getDistinctProducts();
    const matched = products.find((p) => {
      const titleLower = p.product_title.toLowerCase();
      if (qLower.includes(titleLower)) return true;
      const words = titleLower.split(/\s+/).filter((w) => w.length >= 4);
      return words.some((w) => new RegExp(`\\b${w}\\b`, "i").test(qLower));
    });
    if (matched) {
      filters.productId = matched.product_id;
    }
  }

  const channelPatterns: Array<[RegExp, string]> = [
    [/\bonline store\b/i, "Online Store"],
    [/\bshop app\b/i, "Shop app"],
    [/\bpoint of sale\b|\bpos\b/i, "Point of Sale"],
    [/\binstagram\b/i, "Instagram"],
  ];
  for (const [pat, name] of channelPatterns) {
    if (pat.test(question)) {
      filters.salesChannel = name;
      break;
    }
  }

  return filters;
}

function detectChartFocus(
  question: string,
  filters: MetricFilterOptions
): ChartFocus {
  const q = question.toLowerCase();
  if (filters.customerId || /\bcustomer|repeat|buyer\b/.test(q)) {
    return "customers";
  }
  if (/\breason|why\b/.test(q) && /\breturn|refund\b/.test(q)) {
    return "return_reasons";
  }
  if (/\bchannel|instagram|shop app|point of sale|online store\b/.test(q)) {
    return "sales_channels";
  }
  if (/\bunfulfilled|fulfill|fulfilled|shipping|status\b/.test(q)) {
    return "fulfillment";
  }
  if (
    filters.productId ||
    /\bproduct|item|parka|jacket|chino|tee|cardigan|return\b/.test(q)
  ) {
    return "product_returns";
  }
  return "revenue_vs_refunds";
}

function selectPrimaryMetricTool(
  chartFocus: ChartFocus,
  filters: MetricFilterOptions
): CoreMetricToolName {
  if (filters.customerId || chartFocus === "customers") {
    return "getCustomerMetrics";
  }
  if (
    filters.productId ||
    chartFocus === "product_returns" ||
    chartFocus === "return_reasons"
  ) {
    return "getProductMetrics";
  }
  return "getTimeSeriesMetrics";
}

function executeCoreMetricTool(
  fnName: CoreMetricToolName,
  dateRange: DateRange,
  filters: MetricFilterOptions
): { data: unknown; trace: MetricCallTrace } {
  const { startDate, endDate } = dateRange;
  const baseArgs = {
    startDate,
    endDate,
    ...(filters.customerId ? { customerId: filters.customerId } : {}),
    ...(filters.productId ? { productId: filters.productId } : {}),
    ...(filters.salesChannel ? { salesChannel: filters.salesChannel } : {}),
  };

  if (fnName === "getCustomerMetrics") {
    const rows = getCustomerMetrics(startDate, endDate, filters);
    return {
      data: rows,
      trace: {
        fn: "getCustomerMetrics",
        args: baseArgs,
        resultSummary: `${rows.length} customer(s) · Gross ${fmtMoney(
          getGrossRevenue(startDate, endDate, filters)
        )} · Refunds ${fmtMoney(getRefundAmount(startDate, endDate, filters))}`,
      },
    };
  }

  if (fnName === "getProductMetrics") {
    const rows = getProductMetrics(startDate, endDate, filters);
    return {
      data: rows,
      trace: {
        fn: "getProductMetrics",
        args: baseArgs,
        resultSummary: `${rows.length} product(s) · ${getReturnedItemCount(
          startDate,
          endDate,
          filters
        )} returned (${getReturnRate(startDate, endDate, filters)}%)`,
      },
    };
  }

  const series = getTimeSeriesMetrics(startDate, endDate, filters);
  return {
    data: series,
    trace: {
      fn: "getTimeSeriesMetrics",
      args: baseArgs,
      resultSummary: `${series.length} bucket(s) · Gross ${fmtMoney(
        getGrossRevenue(startDate, endDate, filters)
      )} · Net ${fmtMoney(
        getNetRevenue(startDate, endDate, filters)
      )} · ${getOrderCount(startDate, endDate, filters)} orders`,
    },
  };
}

export function answerQuestionDeterministic(
  question: string,
  currentRange: DateRange,
  currentFilters?: MetricFilterOptions
): MerchantAnswer {
  const q = question.toLowerCase();
  const filters = extractFiltersFromQuestion(question, currentFilters);

  const wantsComparison =
    /\bvs\b|\bversus\b|\bcompare\b|\bweek over week\b|\bmonth over month\b/.test(
      q
    ) ||
    (/\bthis week\b/.test(q) && /\blast week\b/.test(q)) ||
    (/\bthis month\b/.test(q) && /\blast month\b/.test(q));

  let primaryRange = detectDateRangeFromQuestion(question, currentRange);
  let comparisonRange: DateRange | null = null;

  if (wantsComparison) {
    if (/\bthis week\b/.test(q) && /\blast week\b/.test(q)) {
      primaryRange = resolveDatePreset("this_week");
      comparisonRange = resolveDatePreset("last_week");
    } else if (/\bthis month\b/.test(q) && /\blast month\b/.test(q)) {
      primaryRange = resolveDatePreset("this_month");
      comparisonRange = resolveDatePreset("last_month");
    } else if (primaryRange.preset === "this_week") {
      comparisonRange = resolveDatePreset("last_week");
    } else if (primaryRange.preset === "this_month") {
      comparisonRange = resolveDatePreset("last_month");
    } else {
      comparisonRange = resolveDatePreset("last_week");
    }
  }

  const hasExplicitDatePhrase =
    /\bthis week\b|\blast week\b|\bthis month\b|\blast month\b|\ball[\s-]*time\b|\bmay\b|\bjune?\b|\bjuly?\b|\baug(ust)?\b|\bsep(tember)?\b|\boct(ober)?\b/.test(
      q
    );

  if (
    !hasExplicitDatePhrase &&
    (filters.customerId || filters.productId) &&
    getFilteredOrderHistory(
      primaryRange.startDate,
      primaryRange.endDate,
      filters
    ).combinedLedger.length === 0
  ) {
    primaryRange = resolveDatePreset("all_time");
  }

  const summary = buildDashboardSummary(primaryRange, filters);
  const chartFocus = detectChartFocus(question, filters);
  const chosenTool = selectPrimaryMetricTool(chartFocus, filters);
  const { trace } = executeCoreMetricTool(chosenTool, primaryRange, filters);
  const metricsUsed: MetricCallTrace[] = [trace];

  const lines: string[] = [];
  const scopeLabel = [
    `${primaryRange.label} (${primaryRange.startDate} to ${primaryRange.endDate})`,
    filters.customerId ? `Customer ${filters.customerId}` : null,
    filters.productId ? `Product ${filters.productId}` : null,
    filters.salesChannel ? `Channel ${filters.salesChannel}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  if (comparisonRange) {
    const cmp = buildDashboardSummary(comparisonRange, filters);
    lines.push(
      `Comparison for ${primaryRange.label} (${primaryRange.startDate} to ${primaryRange.endDate}) vs ${comparisonRange.label} (${comparisonRange.startDate} to ${comparisonRange.endDate}):`
    );
    lines.push(
      `• Gross Revenue: ${fmtMoney(summary.kpis.grossRevenue)} vs ${fmtMoney(cmp.kpis.grossRevenue)} (${summary.kpis.orderCount} vs ${cmp.kpis.orderCount} orders)`
    );
    lines.push(
      `• Refunds (by return_date): ${fmtMoney(summary.kpis.refundAmount)} (${summary.kpis.returnedItemCount} returned unit${summary.kpis.returnedItemCount === 1 ? "" : "s"}) vs ${fmtMoney(cmp.kpis.refundAmount)} (${cmp.kpis.returnedItemCount} returned unit${cmp.kpis.returnedItemCount === 1 ? "" : "s"})`
    );
    lines.push(
      `• Net Revenue: ${fmtMoney(summary.kpis.netRevenue)} vs ${fmtMoney(cmp.kpis.netRevenue)}`
    );
    if (summary.returnsInWindow.length > 0) {
      const details = summary.returnsInWindow
        .map(
          (r) =>
            `${r.product_title} (${r.order_id}, returned ${r.return_date}, ${fmtMoney(r.refund_amount)}, reason: ${r.return_reason})`
        )
        .join("; ");
      lines.push(`• Returns in ${primaryRange.label}: ${details}.`);
    }
  } else if (chartFocus === "customers" && filters.customerId) {
    const cust = summary.customers[0];
    if (!cust) {
      lines.push(
        `No orders or returns found for customer ${filters.customerId} in ${scopeLabel}.`
      );
    } else {
      lines.push(
        `Customer ${cust.customer_id} (${cust.is_repeat_customer ? "Repeat customer" : "First-time customer"}) in ${primaryRange.label} (${primaryRange.startDate} to ${primaryRange.endDate}):`
      );
      lines.push(
        `• Orders: ${cust.order_count} (${cust.units_sold} units) totaling ${fmtMoney(cust.gross_spend)} gross spend.`
      );
      lines.push(
        `• Returns (by return_date): ${cust.returned_units} unit${cust.returned_units === 1 ? "" : "s"}, ${fmtMoney(cust.refund_total)} refunded, Net Spend ${fmtMoney(cust.net_spend)}.`
      );
      if (summary.combinedLedger.length > 0) {
        const itemsText = summary.combinedLedger
          .map(
            (li) =>
              `${li.order_id} (${li.order_date}): ${li.quantity}x ${li.product_title} (${fmtMoney(li.line_total)})${li.returned ? ` [RETURNED ${li.return_date}, refund ${fmtMoney(li.refund_amount)} — ${li.return_reason}]` : ""}`
          )
          .join("; ");
        lines.push(`• Line items (nothing trimmed): ${itemsText}.`);
      }
    }
  } else if (chartFocus === "return_reasons") {
    lines.push(
      `Return reasons for ${scopeLabel} (filtered by return_date):`
    );
    if (summary.returnReasons.length === 0) {
      lines.push("• No returns recorded with a return_date in this range.");
    } else {
      for (const r of summary.returnReasons) {
        lines.push(
          `• ${r.return_reason}: ${r.returned_units} unit${r.returned_units === 1 ? "" : "s"} (${fmtMoney(r.refund_amount)}, ${r.share_of_refunds}% of refunds)`
        );
      }
    }
  } else if (chartFocus === "sales_channels") {
    lines.push(`Sales channel breakdown for ${scopeLabel}:`);
    for (const ch of summary.salesChannels) {
      lines.push(
        `• ${ch.sales_channel}: ${fmtMoney(ch.gross_revenue)} gross (${ch.order_count} orders), ${fmtMoney(ch.refund_amount)} refunded (by return_date), ${fmtMoney(ch.net_revenue)} net`
      );
    }
  } else if (chartFocus === "fulfillment") {
    lines.push(`Fulfillment breakdown for ${scopeLabel}:`);
    for (const f of summary.fulfillmentStatuses) {
      lines.push(
        `• ${f.fulfillment_status}: ${f.line_item_count} line items across ${f.order_count} orders (${f.units} units, ${fmtMoney(f.gross_revenue)})`
      );
    }
  } else if (chartFocus === "product_returns" && /\breturn|refund\b/.test(q)) {
    const returnedProducts = summary.products.filter(
      (p) => p.returned_units > 0
    );
    lines.push(
      `Returns by product for ${scopeLabel} (checked strictly via return_date):`
    );
    lines.push(
      `• Total Returns: ${summary.kpis.returnedItemCount} returned unit${summary.kpis.returnedItemCount === 1 ? "" : "s"} totaling ${fmtMoney(summary.kpis.refundAmount)} refunded (Return Rate: ${summary.kpis.returnRate}%).`
    );
    if (returnedProducts.length === 0) {
      lines.push("• No returned items have a return_date inside this window.");
    } else {
      for (const p of returnedProducts.sort(
        (a, b) => b.refund_amount - a.refund_amount
      )) {
        lines.push(
          `• ${p.product_title} (${p.product_id}): ${p.returned_units} returned (${fmtMoney(p.refund_amount)} refunded on ${p.return_dates.join(", ")}) — reasons: ${p.return_reasons.join(", ")}`
        );
      }
    }
  } else {
    lines.push(`Store performance for ${scopeLabel}:`);
    lines.push(
      `• Gross Revenue: ${fmtMoney(summary.kpis.grossRevenue)} across ${summary.kpis.orderCount} orders (${summary.kpis.unitsSold} units, AOV ${fmtMoney(summary.kpis.averageOrderValue)}, Discounts ${fmtMoney(summary.kpis.discountTotal)}).`
    );
    lines.push(
      `• Returns & Refunds (by return_date): ${summary.kpis.returnedItemCount} unit${summary.kpis.returnedItemCount === 1 ? "" : "s"} returned, ${fmtMoney(summary.kpis.refundAmount)} refunded (${summary.kpis.returnRate}% return rate).`
    );
    lines.push(
      `• Net Revenue: ${fmtMoney(summary.kpis.netRevenue)} | Customers: ${summary.kpis.uniqueCustomerCount} unique (${summary.kpis.repeatCustomerCount} repeat, ${summary.kpis.repeatCustomerRate}%).`
    );
  }

  return {
    answer: lines.join("\n"),
    provider: "deterministic",
    model: null,
    dateRange: primaryRange,
    comparisonDateRange: comparisonRange,
    appliedFilters: {
      customerId: filters.customerId ?? null,
      productId: filters.productId ?? null,
      salesChannel: filters.salesChannel ?? null,
    },
    chartFocus,
    metricsUsed,
    summary,
  };
}

const TOOL_PARAMETER_SCHEMA = {
  type: "object",
  properties: {
    startDate: {
      type: "string",
      description: "Inclusive start date YYYY-MM-DD",
    },
    endDate: {
      type: "string",
      description: "Inclusive end date YYYY-MM-DD",
    },
    customerId: {
      type: "string",
      description: "Optional customer_id filter, e.g. C-10233",
    },
    productId: {
      type: "string",
      description: "Optional product_id filter, e.g. P-1001",
    },
    salesChannel: {
      type: "string",
      description:
        "Optional sales_channel filter (Online Store, Shop app, Point of Sale, Instagram)",
    },
  },
  required: ["startDate", "endDate"],
};

const OPENROUTER_THREE_METRIC_TOOLS = [
  {
    type: "function",
    function: {
      name: "getTimeSeriesMetrics",
      description:
        "Returns gross revenue, refund amount (by return_date), net revenue, order count, and returned units over [startDate, endDate] for revenue, order, channel, or period questions.",
      parameters: TOOL_PARAMETER_SCHEMA,
    },
  },
  {
    type: "function",
    function: {
      name: "getProductMetrics",
      description:
        "Returns per-product units sold, gross revenue, returned units, refund amount, return rate, return dates, and return reasons checked strictly via return_date in [startDate, endDate].",
      parameters: TOOL_PARAMETER_SCHEMA,
    },
  },
  {
    type: "function",
    function: {
      name: "getCustomerMetrics",
      description:
        "Returns customer-level orders, repeat status, gross spend, returned units, refund total, and net spend filtered strictly by customer_id in [startDate, endDate].",
      parameters: TOOL_PARAMETER_SCHEMA,
    },
  },
];

interface OpenRouterMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
}

function buildSystemPrompt(
  currentRange: DateRange,
  filters?: MetricFilterOptions
): string {
  return [
    "You are a concise, accurate Store Order History analytics assistant for a merchant.",
    "Available metric functions (spelled exactly as in code): `getTimeSeriesMetrics`, `getProductMetrics`, `getCustomerMetrics`.",
    "You MUST call one of `getTimeSeriesMetrics`, `getProductMetrics`, or `getCustomerMetrics` per question before streaming the reply, and base every figure strictly on the returned data.",
    "Data rules:",
    `- Dataset covers ${DATASET_MIN_DATE} through ${DATASET_MAX_DATE}.`,
    "- Anchor date is Monday 2025-10-27: 'this week' = 2025-10-27 to 2025-10-27; 'last week' = 2025-10-20 to 2025-10-26; 'this month' = 2025-10-01 to 2025-10-27; 'last month' = 2025-09-01 to 2025-09-30; 'all time' = 2025-05-01 to 2025-10-27.",
    "- Returns and returned items stay in the order history and nothing gets trimmed.",
    "- Filter customers strictly using customer_id (e.g. C-10233).",
    "- Check returns of any product strictly using return_date.",
    `- Currently selected dashboard range: ${currentRange.label} (${currentRange.startDate} to ${currentRange.endDate}).`,
    filters?.customerId
      ? `- Currently selected customer_id: ${filters.customerId}.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function isCoreMetricToolName(name: string): name is CoreMetricToolName {
  return (CORE_METRIC_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * Streams a merchant Q&A response:
 * 1. Emits a `meta` event with the active date range, filters, chartFocus, metric trace, and summary.
 * 2. Streams `delta` text chunks from OpenRouter (`stream: true`) after executing one of
 *    `getTimeSeriesMetrics`, `getProductMetrics`, or `getCustomerMetrics`, falling back cleanly
 *    to streaming the deterministic engine output when OPENROUTER_API_KEY is unset or errors.
 */
export async function* streamMerchantQuestion(params: {
  question: string;
  currentRange: DateRange;
  filters?: MetricFilterOptions;
  modelOverride?: string;
}): AsyncGenerator<AskStreamEvent> {
  const { question, currentRange, filters, modelOverride } = params;
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();

  const streamDeterministic = async function* (): AsyncGenerator<AskStreamEvent> {
    const result = answerQuestionDeterministic(question, currentRange, filters);
    yield {
      type: "meta",
      provider: result.provider,
      model: result.model,
      dateRange: result.dateRange,
      comparisonDateRange: result.comparisonDateRange,
      appliedFilters: result.appliedFilters,
      chartFocus: result.chartFocus,
      metricsUsed: result.metricsUsed,
      summary: result.summary,
    };
    const tokens = result.answer.split(/(\s+)/);
    for (const token of tokens) {
      if (token.length > 0) {
        yield { type: "delta", text: token };
      }
    }
    yield { type: "done" };
  };

  if (!apiKey) {
    yield* streamDeterministic();
    return;
  }

  const model =
    modelOverride?.trim() ||
    process.env.OPENROUTER_MODEL?.trim() ||
    "anthropic/claude-3.5-sonnet";

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "http://localhost:3000",
    "X-Title":
      process.env.OPENROUTER_APP_NAME || "Store Order History Dashboard",
  };

  const messages: OpenRouterMessage[] = [
    { role: "system", content: buildSystemPrompt(currentRange, filters) },
    { role: "user", content: question },
  ];

  try {
    // Step 1: Ask OpenRouter to choose one of the three exact-named metric functions
    const toolPhaseRes = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          model,
          messages,
          tools: OPENROUTER_THREE_METRIC_TOOLS,
          tool_choice: "required",
          temperature: 0.1,
        }),
      }
    );

    if (!toolPhaseRes.ok) {
      throw new Error(`OpenRouter HTTP ${toolPhaseRes.status}`);
    }

    const toolData = (await toolPhaseRes.json()) as {
      choices?: Array<{ message?: OpenRouterMessage }>;
    };
    const assistantMsg = toolData.choices?.[0]?.message;
    const firstCall = assistantMsg?.tool_calls?.[0];

    if (!assistantMsg || !firstCall) {
      throw new Error("Model did not select a metric function");
    }

    const fnName: CoreMetricToolName = isCoreMetricToolName(
      firstCall.function.name
    )
      ? firstCall.function.name
      : "getTimeSeriesMetrics";

    const parsed = JSON.parse(firstCall.function.arguments || "{}") as {
      startDate?: string;
      endDate?: string;
      customerId?: string;
      productId?: string;
      salesChannel?: string;
    };

    const callRange: DateRange = {
      preset: "custom",
      label: `${parsed.startDate ?? currentRange.startDate} – ${parsed.endDate ?? currentRange.endDate}`,
      startDate: parsed.startDate ?? currentRange.startDate,
      endDate: parsed.endDate ?? currentRange.endDate,
    };

    const callFilters: MetricFilterOptions = {
      customerId: parsed.customerId ?? filters?.customerId,
      productId: parsed.productId ?? filters?.productId,
      salesChannel: parsed.salesChannel ?? filters?.salesChannel,
    };

    const { data, trace } = executeCoreMetricTool(
      fnName,
      callRange,
      callFilters
    );
    const summary = buildDashboardSummary(callRange, callFilters);
    const chartFocus = detectChartFocus(question, callFilters);

    yield {
      type: "meta",
      provider: "openrouter",
      model,
      dateRange: callRange,
      comparisonDateRange: null,
      appliedFilters: {
        customerId: callFilters.customerId ?? null,
        productId: callFilters.productId ?? null,
        salesChannel: callFilters.salesChannel ?? null,
      },
      chartFocus,
      metricsUsed: [trace],
      summary,
    };

    messages.push({
      role: "assistant",
      content: assistantMsg.content ?? null,
      tool_calls: [firstCall],
    });
    messages.push({
      role: "tool",
      tool_call_id: firstCall.id,
      content: JSON.stringify({
        calledFunction: fnName,
        totalDatasetRowsUntrimmed: getStoreOrderHistory().length,
        dateRange: callRange,
        metricResult: data,
        kpis: summary.kpis,
        returnReasons: summary.returnReasons,
        salesChannels: summary.salesChannels,
        fulfillmentStatuses: summary.fulfillmentStatuses,
        returnsInWindow: summary.returnsInWindow,
        ordersInWindow: summary.ordersInWindow,
      }),
    });

    // Step 2: Stream the final grounded reply from OpenRouter
    const streamRes = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          temperature: 0.1,
        }),
      }
    );

    if (!streamRes.ok || !streamRes.body) {
      throw new Error(`OpenRouter stream HTTP ${streamRes.status}`);
    }

    const reader = streamRes.body.getReader();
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
        if (payload === "[DONE]") {
          yield { type: "done" };
          return;
        }
        try {
          const chunk = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = chunk.choices?.[0]?.delta?.content;
          if (delta) {
            yield { type: "delta", text: delta };
          }
        } catch {
          // Ignore malformed keep-alive SSE comments
        }
      }
    }

    yield { type: "done" };
  } catch {
    yield* streamDeterministic();
  }
}

export async function answerMerchantQuestion(params: {
  question: string;
  currentRange: DateRange;
  filters?: MetricFilterOptions;
  modelOverride?: string;
}): Promise<MerchantAnswer> {
  let meta: Extract<AskStreamEvent, { type: "meta" }> | null = null;
  let fullText = "";

  for await (const event of streamMerchantQuestion(params)) {
    if (event.type === "meta") {
      meta = event;
    } else if (event.type === "delta") {
      fullText += event.text;
    }
  }

  if (!meta) {
    return answerQuestionDeterministic(
      params.question,
      params.currentRange,
      params.filters
    );
  }

  return {
    answer: fullText,
    provider: meta.provider,
    model: meta.model,
    dateRange: meta.dateRange,
    comparisonDateRange: meta.comparisonDateRange,
    appliedFilters: meta.appliedFilters,
    chartFocus: meta.chartFocus,
    metricsUsed: meta.metricsUsed,
    summary: meta.summary,
  };
}
