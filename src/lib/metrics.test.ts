import { describe, expect, it } from "vitest";
import { getStoreOrderHistory } from "./data";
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
  getReturnedLineCount,
  getSalesChannelBreakdown,
  getTimeSeriesMetrics,
  getUniqueCustomerCount,
  getUnitsSold,
} from "./metrics";
import {
  CORE_METRIC_TOOL_NAMES,
  answerQuestionDeterministic,
  streamMerchantQuestion,
} from "./qa-engine";

describe("Store Order History dataset & date presets", () => {
  it("keeps all 28 line items including returned items without trimming", () => {
    const items = getStoreOrderHistory();
    expect(items).toHaveLength(28);
    expect(items.filter((i) => i.returned)).toHaveLength(8);
  });

  it("resolves anchor presets for Oct 27, 2025", () => {
    expect(resolveDatePreset("this_week")).toMatchObject({
      startDate: "2025-10-27",
      endDate: "2025-10-27",
    });
    expect(resolveDatePreset("last_week")).toMatchObject({
      startDate: "2025-10-20",
      endDate: "2025-10-26",
    });
    expect(resolveDatePreset("this_month")).toMatchObject({
      startDate: "2025-10-01",
      endDate: "2025-10-27",
    });
    expect(resolveDatePreset("all_time")).toMatchObject({
      startDate: DATASET_MIN_DATE,
      endDate: DATASET_MAX_DATE,
    });
  });

  it("detects natural-language date phrases accurately", () => {
    expect(detectDateRangeFromQuestion("How did we do this week?")).toMatchObject({
      startDate: "2025-10-27",
      endDate: "2025-10-27",
    });
    expect(detectDateRangeFromQuestion("Compare last week")).toMatchObject({
      startDate: "2025-10-20",
      endDate: "2025-10-26",
    });
    expect(detectDateRangeFromQuestion("Returns this month")).toMatchObject({
      startDate: "2025-10-01",
      endDate: "2025-10-27",
    });
  });
});

describe("Per-metric functions (startDate, endDate)", () => {
  it("computes this week (2025-10-27) orders AND cross-period return by return_date", () => {
    const start = "2025-10-27";
    const end = "2025-10-27";

    // Order #3149 placed Oct 27: 94.00 + 88.20 = 182.20
    expect(getGrossRevenue(start, end)).toBe(182.2);
    expect(getOrderCount(start, end)).toBe(1);
    expect(getUnitsSold(start, end)).toBe(2);
    expect(getDiscountTotal(start, end)).toBe(9.8);
    expect(getAverageOrderValue(start, end)).toBe(182.2);

    // Order #3102 placed Oct 26 was returned on 2025-10-27 ($74.00)
    expect(getReturnedItemCount(start, end)).toBe(1);
    expect(getReturnedLineCount(start, end)).toBe(1);
    expect(getRefundAmount(start, end)).toBe(74.0);
    expect(getNetRevenue(start, end)).toBe(108.2);
    expect(getReturnRate(start, end)).toBe(50);
  });

  it("computes last week (2025-10-20 to 2025-10-26) accurately", () => {
    const start = "2025-10-20";
    const end = "2025-10-26";

    // Orders #2917 (159), #2988 (197.10+41.40), #3054 (72), #3102 (74)
    expect(getOrderCount(start, end)).toBe(4);
    expect(getUnitsSold(start, end)).toBe(7);
    expect(getGrossRevenue(start, end)).toBe(543.5);

    // Returns with return_date in Oct 20-26: #2402 (219), #2455 (135.15), #2518 (219), #2706 (219)
    expect(getReturnedItemCount(start, end)).toBe(4);
    expect(getRefundAmount(start, end)).toBe(792.15);
    expect(getNetRevenue(start, end)).toBe(-248.65);
  });

  it("computes this month (2025-10-01 to 2025-10-27) including September order returned in Oct", () => {
    const start = "2025-10-01";
    const end = "2025-10-27";

    // 6 returns in October by return_date: #2214 (Oct 6, 128.79) + 5 Oct orders returned in Oct
    expect(getOrderCount(start, end)).toBe(13);
    expect(getReturnedLineCount(start, end)).toBe(6);
    expect(getReturnedItemCount(start, end)).toBe(6);
    expect(getRefundAmount(start, end)).toBe(994.94);

    const ledger = getFilteredOrderHistory(start, end);
    expect(
      ledger.combinedLedger.some((item) => item.order_id === "#2214")
    ).toBe(true);
  });

  it("filters customers strictly by customer_id across orders and returns", () => {
    const start = DATASET_MIN_DATE;
    const end = DATASET_MAX_DATE;

    expect(getGrossRevenue(start, end, { customerId: "C-10233" })).toBe(232);
    expect(getRefundAmount(start, end, { customerId: "C-10233" })).toBe(28);
    expect(getNetRevenue(start, end, { customerId: "C-10233" })).toBe(204);
    expect(getOrderCount(start, end, { customerId: "C-10233" })).toBe(2);
    expect(getUniqueCustomerCount(start, end)).toBe(18);
    expect(getRepeatCustomerCount(start, end)).toBe(7);
    expect(getRepeatCustomerRate(start, end)).toBe(38.89);

    const cRows = getCustomerMetrics(start, end, { customerId: "C-10233" });
    expect(cRows).toHaveLength(1);
    expect(cRows[0].is_repeat_customer).toBe(true);
    expect(cRows[0].returned_units).toBe(1);
  });

  it("checks product returns strictly by return_date", () => {
    // Northridge Insulated Jacket (P-1002) ordered in Sep (#2214) returned Oct 6
    const octProducts = getProductMetrics("2025-10-01", "2025-10-27", {
      productId: "P-1002",
    });
    expect(octProducts).toHaveLength(1);
    expect(octProducts[0].returned_units).toBe(2); // #2214 (Oct 6) + #2455 (Oct 23)
    expect(octProducts[0].refund_amount).toBe(263.94); // 128.79 + 135.15
  });

  it("computes return reasons, sales channels, fulfillment, and time series", () => {
    const reasons = getReturnReasonsBreakdown("2025-10-01", "2025-10-27");
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons[0].return_reason).toBe("Too small");

    const channels = getSalesChannelBreakdown("2025-10-01", "2025-10-27");
    expect(channels.some((c) => c.sales_channel === "Online Store")).toBe(true);

    const fulfillment = getFulfillmentStatusBreakdown(
      "2025-10-01",
      "2025-10-27"
    );
    expect(
      fulfillment.some((f) => f.fulfillment_status === "unfulfilled")
    ).toBe(true);

    const series = getTimeSeriesMetrics(DATASET_MIN_DATE, DATASET_MAX_DATE);
    expect(series.length).toBe(6); // May through Oct
  });

  it("answers merchant questions deterministically with grounded metrics", () => {
    const res = answerQuestionDeterministic(
      "Compare revenue and returns this week vs last week",
      resolveDatePreset("this_month")
    );
    expect(res.dateRange.startDate).toBe("2025-10-27");
    expect(res.comparisonDateRange?.startDate).toBe("2025-10-20");
    expect(res.answer).toContain("$182.20");
    expect(res.answer).toContain("$74.00");
  });

  it("exposes the three exact metric tool names and streams replies", async () => {
    expect(CORE_METRIC_TOOL_NAMES).toEqual([
      "getReturnsMetrics",
      "getSalesMetrics",
      "getRepeatCustomerMetrics",
    ]);

    const events = [];
    let streamedText = "";
    for await (const ev of streamMerchantQuestion({
      question: "How were returns, sales, and repeat customers last week?",
      currentRange: resolveDatePreset("this_month"),
    })) {
      events.push(ev);
      if (ev.type === "delta") streamedText += ev.text;
    }

    const statusEvents = events.filter((e) => e.type === "status");
    expect(statusEvents.length).toBeGreaterThanOrEqual(2);
    expect(
      statusEvents.some(
        (e) =>
          e.type === "status" &&
          e.message.includes("Getting your chart ready")
      )
    ).toBe(true);

    const meta = events.find((e) => e.type === "meta");
    expect(meta?.type).toBe("meta");
    if (meta?.type === "meta") {
      expect(meta.dateRange.startDate).toBe("2025-10-20");
      expect(meta.dateRange.endDate).toBe("2025-10-26");
      expect(meta.metricsUsed.map((m) => m.fn)).toEqual([
        "getReturnsMetrics",
        "getSalesMetrics",
        "getRepeatCustomerMetrics",
      ]);
    }
    expect(events.some((e) => e.type === "done")).toBe(true);
    expect(streamedText).toContain("2025-10-20 to 2025-10-26");
  });
});
