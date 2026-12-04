import { getDistinctProducts, getStoreOrderHistory } from "./data";
import {
  DATASET_MAX_DATE,
  DATASET_MIN_DATE,
  detectDateRangeFromQuestion,
  resolveDatePreset,
} from "./dates";
import {
  getFilteredOrderHistory,
  getRepeatCustomerMetrics,
  getReturnsMetrics,
  getSalesMetrics,
} from "./metrics";
import { buildDashboardSummary } from "./summary";
import {
  ChartFocus,
  DashboardSummary,
  DateRange,
  MetricFilterOptions,
} from "./types";

export const CORE_METRIC_TOOL_NAMES = [
  "getReturnsMetrics",
  "getSalesMetrics",
  "getRepeatCustomerMetrics",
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

export interface ChatHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export type AskStreamEvent =
  | {
      type: "status";
      stage: "resolving_dates" | "computing_metrics" | "building_chart";
      message: string;
    }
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

  if (fnName === "getReturnsMetrics") {
    const returnsData = getReturnsMetrics(startDate, endDate, filters);
    return {
      data: returnsData,
      trace: {
        fn: "getReturnsMetrics",
        args: baseArgs,
        resultSummary: `${returnsData.returnedItemCount} returned (${returnsData.returnRate}%) · ${fmtMoney(
          returnsData.refundAmount
        )} refunded (by return_date)`,
      },
    };
  }

  if (fnName === "getRepeatCustomerMetrics") {
    const custData = getRepeatCustomerMetrics(startDate, endDate, filters);
    return {
      data: custData,
      trace: {
        fn: "getRepeatCustomerMetrics",
        args: baseArgs,
        resultSummary: `${custData.repeatCustomerCount} repeat / ${custData.uniqueCustomerCount} unique (${custData.repeatCustomerRate}%)`,
      },
    };
  }

  const salesData = getSalesMetrics(startDate, endDate, filters);
  return {
    data: salesData,
    trace: {
      fn: "getSalesMetrics",
      args: baseArgs,
      resultSummary: `Gross ${fmtMoney(salesData.grossRevenue)} · Net ${fmtMoney(
        salesData.netRevenue
      )} · ${salesData.orderCount} orders`,
    },
  };
}

function executeAllThreeMetricTools(
  dateRange: DateRange,
  filters: MetricFilterOptions
): MetricCallTrace[] {
  return CORE_METRIC_TOOL_NAMES.map(
    (fn) => executeCoreMetricTool(fn, dateRange, filters).trace
  );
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
  const metricsUsed = executeAllThreeMetricTools(primaryRange, filters);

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
      `• Net Revenue: ${fmtMoney(summary.kpis.netRevenue)} vs ${fmtMoney(cmp.kpis.netRevenue)} | Repeat Customers: ${summary.kpis.repeatCustomerCount}/${summary.kpis.uniqueCustomerCount} vs ${cmp.kpis.repeatCustomerCount}/${cmp.kpis.uniqueCustomerCount}`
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
      description:
        "Inclusive start date YYYY-MM-DD (e.g. 'last week' -> '2025-10-20')",
    },
    endDate: {
      type: "string",
      description:
        "Inclusive end date YYYY-MM-DD (e.g. 'last week' -> '2025-10-26')",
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
      name: "getReturnsMetrics",
      description:
        "Use this whenever a store owner asks which items or products came back, why customers returned them, how much was refunded, or what the return rate is in a date window (e.g., 'which jackets came back last week?'). Checks returns strictly by return_date within [startDate, endDate] and keeps all returned items intact, returning item-by-item returnedItems, per-product totals (byProduct), return reasons (byReason), refundAmount, returnedItemCount, and returnRate.",
      parameters: TOOL_PARAMETER_SCHEMA,
    },
  },
  {
    type: "function",
    function: {
      name: "getSalesMetrics",
      description:
        "Use this whenever a store owner asks how much the store sold, how many orders came in, average order value, discounts, fulfillment status, or which sales channel performed best in a date window (e.g., 'what were our gross and net sales this month?'). Returns grossRevenue (with returned items kept in), refundAmount, netRevenue, discountTotal, orderCount, unitsSold, averageOrderValue, byChannel, fulfillmentStatuses, and timeSeries within [startDate, endDate].",
      parameters: TOOL_PARAMETER_SCHEMA,
    },
  },
  {
    type: "function",
    function: {
      name: "getRepeatCustomerMetrics",
      description:
        "Use this whenever a store owner asks about repeat buyers, unique shoppers, customer retention, or a specific shopper's orders and returns by customer_id (e.g., 'who are our repeat customers this month?' or 'what did customer C-10233 order and return?'). Filters strictly by customer_id within [startDate, endDate] and returns uniqueCustomerCount, repeatCustomerCount, repeatCustomerRate, repeatCustomers, and per-customer spend and refunds.",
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
  resolvedRange: DateRange,
  filters?: MetricFilterOptions
): string {
  return [
    "You are a concise, accurate Store Order History analytics assistant for a merchant.",
    "Available metric functions (spelled exactly as in code): `getReturnsMetrics`, `getSalesMetrics`, `getRepeatCustomerMetrics`.",
    "You MUST call all three functions (`getReturnsMetrics`, `getSalesMetrics`, and `getRepeatCustomerMetrics`) per question while streaming the reply, passing exact YYYY-MM-DD `startDate` and `endDate` arguments.",
    "Date resolution rules (reference week starts Monday 2025-10-27):",
    `- Dataset covers ${DATASET_MIN_DATE} through ${DATASET_MAX_DATE}.`,
    "- 'this week' -> 2025-10-27 to 2025-10-27",
    "- 'last week' -> 2025-10-20 to 2025-10-26",
    "- 'this month' -> 2025-10-01 to 2025-10-27",
    "- 'last month' -> 2025-09-01 to 2025-09-30",
    "- 'all time' / 'May to October' -> 2025-05-01 to 2025-10-27",
    `- Resolved exact date range for this question: ${resolvedRange.label} -> startDate=${resolvedRange.startDate}, endDate=${resolvedRange.endDate}.`,
    "Data rules:",
    "- Returns and returned items stay in the order history and nothing gets trimmed.",
    "- Filter customers strictly using customer_id (e.g. C-10233).",
    "- Check returns of any product strictly using return_date.",
    filters?.customerId
      ? `- Pre-selected customer_id: ${filters.customerId}.`
      : "",
    filters?.productId
      ? `- Pre-selected product_id: ${filters.productId}.`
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
 * 1. Resolves relative date phrases ('last week' -> 2025-10-20..2025-10-26, etc.).
 * 2. Has the model call `getReturnsMetrics`, `getSalesMetrics`, and `getRepeatCustomerMetrics`.
 * 3. Emits `meta` with exact range, filters, chartFocus, metric trace, and summary,
 *    then streams `delta` text chunks from OpenRouter (`stream: true`), falling back cleanly
 *    to streaming the deterministic engine output when OPENROUTER_API_KEY is unset or errors.
 */
export async function* streamMerchantQuestion(params: {
  question: string;
  currentRange: DateRange;
  filters?: MetricFilterOptions;
  modelOverride?: string;
  history?: ChatHistoryTurn[];
}): AsyncGenerator<AskStreamEvent> {
  const { question, currentRange, filters, modelOverride, history } = params;
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();

  yield {
    type: "status",
    stage: "resolving_dates",
    message: "Resolving date window and Store Order History filters...",
  };

  const preExtractedFilters = extractFiltersFromQuestion(question, filters);
  const resolvedRange = detectDateRangeFromQuestion(question, currentRange);

  const streamDeterministic = async function* (): AsyncGenerator<AskStreamEvent> {
    yield {
      type: "status",
      stage: "computing_metrics",
      message: "Running returns, sales, and repeat customer metrics...",
    };
    const result = answerQuestionDeterministic(question, currentRange, filters);
    yield {
      type: "status",
      stage: "building_chart",
      message: "Getting your chart ready...",
    };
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

  const recentHistory: OpenRouterMessage[] = (history ?? [])
    .slice(-6)
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));

  const messages: OpenRouterMessage[] = [
    {
      role: "system",
      content: buildSystemPrompt(resolvedRange, preExtractedFilters),
    },
    ...recentHistory,
    { role: "user", content: question },
  ];

  yield {
    type: "status",
    stage: "computing_metrics",
    message: "Running returns, sales, and repeat customer metrics...",
  };

  try {
    const traces: MetricCallTrace[] = [];
    let primaryRange: DateRange = resolvedRange;
    let comparisonRange: DateRange | null = null;
    let primaryFilters: MetricFilterOptions = preExtractedFilters;
    let primarySummary: DashboardSummary | null = null;
    const calledFunctions = new Set<CoreMetricToolName>();

    // Step 1: Allow the model to call getReturnsMetrics, getSalesMetrics, and getRepeatCustomerMetrics
    for (let step = 0; step < 3; step += 1) {
      const toolPhaseRes = await fetch(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            model,
            messages,
            tools: OPENROUTER_THREE_METRIC_TOOLS,
            tool_choice: step === 0 ? "required" : "auto",
            parallel_tool_calls: true,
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
      const toolCalls = assistantMsg?.tool_calls;

      if (!assistantMsg || !toolCalls || toolCalls.length === 0) {
        if (step === 0) {
          throw new Error("Model did not select metric functions");
        }
        break;
      }

      messages.push({
        role: "assistant",
        content: assistantMsg.content ?? null,
        tool_calls: toolCalls,
      });

      for (const tc of toolCalls) {
        const fnName: CoreMetricToolName = isCoreMetricToolName(
          tc.function.name
        )
          ? tc.function.name
          : "getSalesMetrics";

        const parsed = JSON.parse(tc.function.arguments || "{}") as {
          startDate?: string;
          endDate?: string;
          customerId?: string;
          productId?: string;
          salesChannel?: string;
        };

        const callRange: DateRange = {
          preset:
            parsed.startDate === resolvedRange.startDate &&
            parsed.endDate === resolvedRange.endDate
              ? resolvedRange.preset
              : "custom",
          label:
            parsed.startDate === resolvedRange.startDate &&
            parsed.endDate === resolvedRange.endDate
              ? resolvedRange.label
              : `${parsed.startDate ?? resolvedRange.startDate} – ${parsed.endDate ?? resolvedRange.endDate}`,
          startDate: parsed.startDate ?? resolvedRange.startDate,
          endDate: parsed.endDate ?? resolvedRange.endDate,
        };

        const callFilters: MetricFilterOptions = {
          customerId: parsed.customerId ?? preExtractedFilters.customerId,
          productId: parsed.productId ?? preExtractedFilters.productId,
          salesChannel:
            parsed.salesChannel ?? preExtractedFilters.salesChannel,
        };

        const { data, trace } = executeCoreMetricTool(
          fnName,
          callRange,
          callFilters
        );
        calledFunctions.add(fnName);
        traces.push(trace);

        if (!primarySummary) {
          primaryRange = callRange;
          primaryFilters = callFilters;
          primarySummary = buildDashboardSummary(callRange, callFilters);
        } else if (
          callRange.startDate !== primaryRange.startDate ||
          callRange.endDate !== primaryRange.endDate
        ) {
          comparisonRange = callRange;
        }

        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify({
            calledFunction: fnName,
            totalDatasetRowsUntrimmed: getStoreOrderHistory().length,
            dateRange: callRange,
            result: data,
          }),
        });
      }

      if (calledFunctions.size === CORE_METRIC_TOOL_NAMES.length) {
        break;
      }
    }

    // Ensure all three core metrics are represented in trace & context if the model called a subset
    for (const fnName of CORE_METRIC_TOOL_NAMES) {
      if (!calledFunctions.has(fnName)) {
        const { trace } = executeCoreMetricTool(
          fnName,
          primaryRange,
          primaryFilters
        );
        traces.push(trace);
      }
    }

    const summary =
      primarySummary ?? buildDashboardSummary(primaryRange, primaryFilters);
    const chartFocus = detectChartFocus(question, primaryFilters);

    yield {
      type: "status",
      stage: "building_chart",
      message: "Getting your chart ready...",
    };

    yield {
      type: "meta",
      provider: "openrouter",
      model,
      dateRange: primaryRange,
      comparisonDateRange: comparisonRange,
      appliedFilters: {
        customerId: primaryFilters.customerId ?? null,
        productId: primaryFilters.productId ?? null,
        salesChannel: primaryFilters.salesChannel ?? null,
      },
      chartFocus,
      metricsUsed: traces,
      summary,
    };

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
