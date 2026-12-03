import { getDistinctProducts, getStoreOrderHistory } from "./data";
import {
  DATASET_MAX_DATE,
  DATASET_MIN_DATE,
  detectDateRangeFromQuestion,
  resolveDatePreset,
} from "./dates";
import {
  getAverageOrderValue,
  getCustomerMetrics,
  getDiscountTotal,
  getFilteredOrderHistory,
  getFulfillmentStatusBreakdown,
  getGrossRevenue,
  getNetRevenue,
  getOrderCount,
  getProductMetrics,
  getRefundAmount,
  getRepeatCustomerCount,
  getRepeatCustomerRate,
  getReturnRate,
  getReturnReasonsBreakdown,
  getReturnedItemCount,
  getSalesChannelBreakdown,
  getUniqueCustomerCount,
  getUnitsSold,
} from "./metrics";
import { buildDashboardSummary } from "./summary";
import {
  ChartFocus,
  DashboardSummary,
  DateRange,
  MetricFilterOptions,
} from "./types";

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
  if (filters.productId || /\bproduct|item|parka|jacket|chino|tee|cardigan|return\b/.test(q)) {
    return "product_returns";
  }
  return "revenue_vs_refunds";
}

function buildMetricsTrace(
  dateRange: DateRange,
  filters: MetricFilterOptions
): MetricCallTrace[] {
  const { startDate, endDate } = dateRange;
  const baseArgs = {
    startDate,
    endDate,
    ...(filters.customerId ? { customerId: filters.customerId } : {}),
    ...(filters.productId ? { productId: filters.productId } : {}),
    ...(filters.salesChannel ? { salesChannel: filters.salesChannel } : {}),
  };

  return [
    {
      fn: "getGrossRevenue",
      args: baseArgs,
      resultSummary: fmtMoney(getGrossRevenue(startDate, endDate, filters)),
    },
    {
      fn: "getRefundAmount",
      args: baseArgs,
      resultSummary: `${fmtMoney(getRefundAmount(startDate, endDate, filters))} (by return_date)`,
    },
    {
      fn: "getNetRevenue",
      args: baseArgs,
      resultSummary: fmtMoney(getNetRevenue(startDate, endDate, filters)),
    },
    {
      fn: "getOrderCount",
      args: baseArgs,
      resultSummary: `${getOrderCount(startDate, endDate, filters)} orders`,
    },
    {
      fn: "getReturnedItemCount",
      args: baseArgs,
      resultSummary: `${getReturnedItemCount(startDate, endDate, filters)} units (by return_date)`,
    },
    {
      fn: "getReturnRate",
      args: baseArgs,
      resultSummary: `${getReturnRate(startDate, endDate, filters)}%`,
    },
  ];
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

  // If a customer_id or product_id was explicitly mentioned without a date phrase,
  // check currentRange first, and if no records exist there, widen to May-Oct 2025.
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
  const metricsUsed = buildMetricsTrace(primaryRange, filters);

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
    const returnedProducts = summary.products.filter((p) => p.returned_units > 0);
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

const OPENROUTER_TOOLS = [
  {
    type: "function",
    function: {
      name: "query_store_metrics",
      description:
        "Runs the exact Store Order History metric functions for a given startDate and endDate (YYYY-MM-DD), keeping all returned items intact, filtering customers by customerId, and checking returns strictly using return_date.",
      parameters: {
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
          chartFocus: {
            type: "string",
            enum: [
              "revenue_vs_refunds",
              "product_returns",
              "return_reasons",
              "sales_channels",
              "customers",
              "fulfillment",
            ],
            description: "Which chart best visualizes the answer for the merchant",
          },
        },
        required: ["startDate", "endDate"],
      },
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

/**
 * Answers a merchant's question using OpenRouter (if OPENROUTER_API_KEY is configured)
 * grounded strictly in the server-side (startDate, endDate) metric functions,
 * falling back cleanly to the deterministic engine if no key is set or the API fails.
 */
export async function answerMerchantQuestion(params: {
  question: string;
  currentRange: DateRange;
  filters?: MetricFilterOptions;
  modelOverride?: string;
}): Promise<MerchantAnswer> {
  const { question, currentRange, filters, modelOverride } = params;
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();

  if (!apiKey) {
    return answerQuestionDeterministic(question, currentRange, filters);
  }

  const model =
    modelOverride?.trim() ||
    process.env.OPENROUTER_MODEL?.trim() ||
    "anthropic/claude-3.5-sonnet";

  const systemPrompt = [
    "You are a concise, accurate Store Order History analytics assistant for a merchant.",
    "Data rules you MUST obey:",
    `- Dataset covers ${DATASET_MIN_DATE} through ${DATASET_MAX_DATE}.`,
    "- Anchor date is Monday 2025-10-27: 'this week' = 2025-10-27 to 2025-10-27; 'last week' = 2025-10-20 to 2025-10-26; 'this month' = 2025-10-01 to 2025-10-27; 'last month' = 2025-09-01 to 2025-09-30; 'all time' = 2025-05-01 to 2025-10-27.",
    "- Returns and returned items stay in the order history and nothing gets trimmed.",
    "- Filter customers strictly using customer_id (e.g. C-10233).",
    "- Check returns of any product strictly using return_date.",
    `- Currently selected dashboard range: ${currentRange.label} (${currentRange.startDate} to ${currentRange.endDate}).`,
    filters?.customerId ? `- Currently selected customer_id: ${filters.customerId}.` : "",
    "Always call query_store_metrics first (call it twice if comparing two date ranges like this week vs last week) and base every single figure strictly on the tool response.",
  ]
    .filter(Boolean)
    .join("\n");

  const messages: OpenRouterMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: question },
  ];

  let lastRange = currentRange;
  let comparisonRange: DateRange | null = null;
  let lastFilters: MetricFilterOptions = { ...filters };
  let lastChartFocus: ChartFocus = detectChartFocus(question, lastFilters);
  const traces: MetricCallTrace[] = [];
  let lastSummary: DashboardSummary | null = null;

  try {
    for (let step = 0; step < 3; step += 1) {
      const response = await fetch(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer":
              process.env.OPENROUTER_SITE_URL || "http://localhost:3000",
            "X-Title":
              process.env.OPENROUTER_APP_NAME ||
              "Store Order History Dashboard",
          },
          body: JSON.stringify({
            model,
            messages,
            tools: OPENROUTER_TOOLS,
            tool_choice: step === 0 ? "auto" : "auto",
            temperature: 0.1,
          }),
        }
      );

      if (!response.ok) {
        throw new Error(`OpenRouter HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{
          message?: OpenRouterMessage;
        }>;
      };

      const msg = data.choices?.[0]?.message;
      if (!msg) {
        throw new Error("Empty OpenRouter response");
      }

      if (msg.tool_calls && msg.tool_calls.length > 0) {
        messages.push(msg);

        for (const tc of msg.tool_calls) {
          const parsed = JSON.parse(tc.function.arguments || "{}") as {
            startDate?: string;
            endDate?: string;
            customerId?: string;
            productId?: string;
            salesChannel?: string;
            chartFocus?: ChartFocus;
          };

          const range: DateRange = {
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

          const summary = buildDashboardSummary(range, callFilters);
          if (!lastSummary) {
            lastSummary = summary;
            lastRange = range;
          } else {
            comparisonRange = range;
          }
          lastFilters = callFilters;
          if (parsed.chartFocus) {
            lastChartFocus = parsed.chartFocus;
          }
          traces.push(...buildMetricsTrace(range, callFilters));

          const fullCount = getStoreOrderHistory().length;
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify({
              totalDatasetRowsUntrimmed: fullCount,
              dateRange: range,
              kpis: summary.kpis,
              products: summary.products,
              returnReasons: summary.returnReasons,
              salesChannels: summary.salesChannels,
              fulfillmentStatuses: summary.fulfillmentStatuses,
              customers: summary.customers,
              returnsInWindow: summary.returnsInWindow,
              ordersInWindow: summary.ordersInWindow,
            }),
          });
        }
        continue;
      }

      const finalContent = msg.content?.trim();
      if (!finalContent) {
        throw new Error("Empty OpenRouter assistant message");
      }

      if (!lastSummary) {
        const fallback = answerQuestionDeterministic(
          question,
          currentRange,
          filters
        );
        return {
          ...fallback,
          answer: finalContent,
          provider: "openrouter",
          model,
        };
      }

      return {
        answer: finalContent,
        provider: "openrouter",
        model,
        dateRange: lastRange,
        comparisonDateRange: comparisonRange,
        appliedFilters: {
          customerId: lastFilters.customerId ?? null,
          productId: lastFilters.productId ?? null,
          salesChannel: lastFilters.salesChannel ?? null,
        },
        chartFocus: lastChartFocus,
        metricsUsed: traces,
        summary: lastSummary,
      };
    }

    throw new Error("Exceeded OpenRouter tool call turns");
  } catch {
    return answerQuestionDeterministic(question, currentRange, filters);
  }
}

export function getQuickMetricSnapshot(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
) {
  return {
    grossRevenue: getGrossRevenue(startDate, endDate, options),
    refundAmount: getRefundAmount(startDate, endDate, options),
    netRevenue: getNetRevenue(startDate, endDate, options),
    discountTotal: getDiscountTotal(startDate, endDate, options),
    orderCount: getOrderCount(startDate, endDate, options),
    unitsSold: getUnitsSold(startDate, endDate, options),
    averageOrderValue: getAverageOrderValue(startDate, endDate, options),
    returnedItemCount: getReturnedItemCount(startDate, endDate, options),
    returnRate: getReturnRate(startDate, endDate, options),
    uniqueCustomerCount: getUniqueCustomerCount(startDate, endDate, options),
    repeatCustomerCount: getRepeatCustomerCount(startDate, endDate, options),
    repeatCustomerRate: getRepeatCustomerRate(startDate, endDate, options),
  };
}
