import { getStoreOrderHistory } from "./data";
import {
  daysBetweenInclusive,
  formatBucketLabel,
  isDateInRange,
} from "./dates";
import {
  CustomerMetricRow,
  FulfillmentStatusRow,
  MetricFilterOptions,
  OrderLineItem,
  ProductMetricRow,
  ReturnReasonRow,
  SalesChannelRow,
  TimeSeriesPoint,
} from "./types";

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Applies entity filters (customer_id, product_id, sales_channel) without
 * trimming returned items or rows.
 */
function applyEntityFilters(
  options?: MetricFilterOptions
): OrderLineItem[] {
  const source = options?.items ?? getStoreOrderHistory();
  const customerId = options?.customerId?.trim().toUpperCase();
  const productId = options?.productId?.trim().toUpperCase();
  const salesChannel = options?.salesChannel?.trim().toLowerCase();

  return source.filter((item) => {
    if (customerId && item.customer_id.toUpperCase() !== customerId) {
      return false;
    }
    if (productId && item.product_id.toUpperCase() !== productId) {
      return false;
    }
    if (salesChannel && item.sales_channel.toLowerCase() !== salesChannel) {
      return false;
    }
    return true;
  });
}

function filterOrdersInRange(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): OrderLineItem[] {
  return applyEntityFilters(options).filter((item) =>
    isDateInRange(item.order_date, startDate, endDate)
  );
}

/**
 * Checks returns strictly using `return_date` within [startDate, endDate].
 * Returned items stay in the dataset and are never trimmed.
 */
function filterReturnsInRange(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): OrderLineItem[] {
  return applyEntityFilters(options).filter(
    (item) =>
      item.returned === true &&
      isDateInRange(item.return_date, startDate, endDate)
  );
}

/**
 * 1. Gross Revenue: sum of `line_total` for all orders placed in [startDate, endDate].
 * Returned items stay in gross revenue so nothing is trimmed.
 */
export function getGrossRevenue(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const orders = filterOrdersInRange(startDate, endDate, options);
  return round2(orders.reduce((sum, item) => sum + item.line_total, 0));
}

/**
 * 2. Refund Amount: sum of `refund_amount` for all returns whose `return_date`
 * falls within [startDate, endDate].
 */
export function getRefundAmount(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const returns = filterReturnsInRange(startDate, endDate, options);
  return round2(returns.reduce((sum, item) => sum + item.refund_amount, 0));
}

/**
 * 3. Net Revenue: Gross Revenue (by order_date) minus Refund Amount (by return_date)
 * within [startDate, endDate].
 */
export function getNetRevenue(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  return round2(
    getGrossRevenue(startDate, endDate, options) -
      getRefundAmount(startDate, endDate, options)
  );
}

/**
 * 4. Discount Total: sum of `discount_amount` for orders in [startDate, endDate].
 */
export function getDiscountTotal(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const orders = filterOrdersInRange(startDate, endDate, options);
  return round2(orders.reduce((sum, item) => sum + item.discount_amount, 0));
}

/**
 * 5. Order Count: distinct `order_id` count for orders placed in [startDate, endDate].
 */
export function getOrderCount(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const orders = filterOrdersInRange(startDate, endDate, options);
  return new Set(orders.map((item) => item.order_id)).size;
}

/**
 * 6. Units Sold: total `quantity` across all line items ordered in [startDate, endDate].
 */
export function getUnitsSold(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const orders = filterOrdersInRange(startDate, endDate, options);
  return orders.reduce((sum, item) => sum + item.quantity, 0);
}

/**
 * 7. Average Order Value (AOV): Gross Revenue divided by Order Count in [startDate, endDate].
 */
export function getAverageOrderValue(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const orderCount = getOrderCount(startDate, endDate, options);
  if (orderCount === 0) return 0;
  return round2(getGrossRevenue(startDate, endDate, options) / orderCount);
}

/**
 * 8. Returned Item Count: total returned unit quantity filtered strictly by `return_date`
 * in [startDate, endDate].
 */
export function getReturnedItemCount(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const returns = filterReturnsInRange(startDate, endDate, options);
  return returns.reduce((sum, item) => sum + item.quantity, 0);
}

/**
 * 9. Returned Line Count: number of returned line items filtered by `return_date`
 * in [startDate, endDate].
 */
export function getReturnedLineCount(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  return filterReturnsInRange(startDate, endDate, options).length;
}

/**
 * 10. Return Rate (%): returned units (by `return_date`) divided by units sold
 * (by `order_date`) within [startDate, endDate].
 */
export function getReturnRate(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const unitsSold = getUnitsSold(startDate, endDate, options);
  const returnedUnits = getReturnedItemCount(startDate, endDate, options);
  if (unitsSold === 0) return 0;
  return round2((returnedUnits / unitsSold) * 100);
}

/**
 * 11. Unique Customer Count: distinct `customer_id` values with orders in [startDate, endDate].
 */
export function getUniqueCustomerCount(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const orders = filterOrdersInRange(startDate, endDate, options);
  return new Set(orders.map((item) => item.customer_id)).size;
}

/**
 * 12. Repeat Customer Count: distinct `customer_id` values marked as repeat customers
 * (or having >1 order in the window) within [startDate, endDate].
 */
export function getRepeatCustomerCount(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const customers = getCustomerMetrics(startDate, endDate, options);
  return customers.filter((c) => c.order_count > 0 && c.is_repeat_customer).length;
}

/**
 * 13. Repeat Customer Rate (%): percentage of unique ordering customers in [startDate, endDate]
 * who are repeat customers.
 */
export function getRepeatCustomerRate(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): number {
  const unique = getUniqueCustomerCount(startDate, endDate, options);
  if (unique === 0) return 0;
  const repeat = getRepeatCustomerCount(startDate, endDate, options);
  return round2((repeat / unique) * 100);
}

/**
 * 14. Customer Metrics (filtered and grouped by `customer_id`):
 * Combines orders placed in [startDate, endDate] and returns with `return_date`
 * in [startDate, endDate] so customers with returns stay visible.
 */
export function getCustomerMetrics(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): CustomerMetricRow[] {
  const orders = filterOrdersInRange(startDate, endDate, options);
  const returns = filterReturnsInRange(startDate, endDate, options);

  const map = new Map<
    string,
    {
      isRepeat: boolean;
      orderIds: Set<string>;
      lineCount: number;
      unitsSold: number;
      grossSpend: number;
      returnedUnits: number;
      refundTotal: number;
      lastOrderDate: string | null;
      lastReturnDate: string | null;
    }
  >();

  const ensure = (customerId: string) => {
    let entry = map.get(customerId);
    if (!entry) {
      entry = {
        isRepeat: false,
        orderIds: new Set<string>(),
        lineCount: 0,
        unitsSold: 0,
        grossSpend: 0,
        returnedUnits: 0,
        refundTotal: 0,
        lastOrderDate: null,
        lastReturnDate: null,
      };
      map.set(customerId, entry);
    }
    return entry;
  };

  for (const item of orders) {
    const entry = ensure(item.customer_id);
    if (item.is_repeat_customer) entry.isRepeat = true;
    entry.orderIds.add(item.order_id);
    entry.lineCount += 1;
    entry.unitsSold += item.quantity;
    entry.grossSpend += item.line_total;
    if (!entry.lastOrderDate || item.order_date > entry.lastOrderDate) {
      entry.lastOrderDate = item.order_date;
    }
  }

  for (const item of returns) {
    const entry = ensure(item.customer_id);
    if (item.is_repeat_customer) entry.isRepeat = true;
    entry.returnedUnits += item.quantity;
    entry.refundTotal += item.refund_amount;
    if (
      item.return_date &&
      (!entry.lastReturnDate || item.return_date > entry.lastReturnDate)
    ) {
      entry.lastReturnDate = item.return_date;
    }
  }

  return Array.from(map.entries())
    .map(([customer_id, e]) => ({
      customer_id,
      is_repeat_customer: e.isRepeat || e.orderIds.size > 1,
      order_count: e.orderIds.size,
      line_item_count: e.lineCount,
      units_sold: e.unitsSold,
      gross_spend: round2(e.grossSpend),
      returned_units: e.returnedUnits,
      refund_total: round2(e.refundTotal),
      net_spend: round2(e.grossSpend - e.refundTotal),
      last_order_date: e.lastOrderDate,
      last_return_date: e.lastReturnDate,
    }))
    .sort((a, b) => b.gross_spend - a.gross_spend || b.refund_total - a.refund_total);
}

/**
 * 15. Product Metrics:
 * Sales & revenue are aggregated by `order_date` in [startDate, endDate];
 * Returns & refunds of any product are checked strictly using `return_date`
 * in [startDate, endDate].
 */
export function getProductMetrics(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): ProductMetricRow[] {
  const orders = filterOrdersInRange(startDate, endDate, options);
  const returns = filterReturnsInRange(startDate, endDate, options);

  const map = new Map<
    string,
    {
      product_id: string;
      product_title: string;
      product_category: string;
      units_sold: number;
      orderIds: Set<string>;
      gross_revenue: number;
      returned_units: number;
      returned_line_count: number;
      refund_amount: number;
      return_dates: Set<string>;
      return_reasons: Set<string>;
    }
  >();

  const ensure = (item: OrderLineItem) => {
    let entry = map.get(item.product_id);
    if (!entry) {
      entry = {
        product_id: item.product_id,
        product_title: item.product_title,
        product_category: item.product_category,
        units_sold: 0,
        orderIds: new Set<string>(),
        gross_revenue: 0,
        returned_units: 0,
        returned_line_count: 0,
        refund_amount: 0,
        return_dates: new Set<string>(),
        return_reasons: new Set<string>(),
      };
      map.set(item.product_id, entry);
    }
    return entry;
  };

  for (const item of orders) {
    const entry = ensure(item);
    entry.units_sold += item.quantity;
    entry.orderIds.add(item.order_id);
    entry.gross_revenue += item.line_total;
  }

  for (const item of returns) {
    const entry = ensure(item);
    entry.returned_units += item.quantity;
    entry.returned_line_count += 1;
    entry.refund_amount += item.refund_amount;
    if (item.return_date) entry.return_dates.add(item.return_date);
    if (item.return_reason) entry.return_reasons.add(item.return_reason);
  }

  return Array.from(map.values())
    .map((e) => ({
      product_id: e.product_id,
      product_title: e.product_title,
      product_category: e.product_category,
      units_sold: e.units_sold,
      order_count: e.orderIds.size,
      gross_revenue: round2(e.gross_revenue),
      returned_units: e.returned_units,
      returned_line_count: e.returned_line_count,
      refund_amount: round2(e.refund_amount),
      net_revenue: round2(e.gross_revenue - e.refund_amount),
      return_rate:
        e.units_sold > 0 ? round2((e.returned_units / e.units_sold) * 100) : 0,
      return_dates: Array.from(e.return_dates).sort(),
      return_reasons: Array.from(e.return_reasons).sort(),
    }))
    .sort(
      (a, b) =>
        b.gross_revenue - a.gross_revenue || b.refund_amount - a.refund_amount
    );
}

/**
 * 16. Return Reasons Breakdown: grouped by `return_reason` for returns
 * whose `return_date` is within [startDate, endDate].
 */
export function getReturnReasonsBreakdown(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): ReturnReasonRow[] {
  const returns = filterReturnsInRange(startDate, endDate, options);
  const totalRefunds = returns.reduce((sum, item) => sum + item.refund_amount, 0);

  const map = new Map<
    string,
    { units: number; lines: number; refund: number }
  >();

  for (const item of returns) {
    const reason = item.return_reason ?? "Unspecified";
    const entry = map.get(reason) ?? { units: 0, lines: 0, refund: 0 };
    entry.units += item.quantity;
    entry.lines += 1;
    entry.refund += item.refund_amount;
    map.set(reason, entry);
  }

  return Array.from(map.entries())
    .map(([return_reason, e]) => ({
      return_reason,
      returned_units: e.units,
      returned_line_count: e.lines,
      refund_amount: round2(e.refund),
      share_of_refunds:
        totalRefunds > 0 ? round2((e.refund / totalRefunds) * 100) : 0,
    }))
    .sort((a, b) => b.refund_amount - a.refund_amount);
}

/**
 * 17. Sales Channel Breakdown: gross revenue/orders by `order_date` and
 * returns/refunds by `return_date` within [startDate, endDate].
 */
export function getSalesChannelBreakdown(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): SalesChannelRow[] {
  const orders = filterOrdersInRange(startDate, endDate, options);
  const returns = filterReturnsInRange(startDate, endDate, options);

  const map = new Map<
    string,
    {
      orders: Set<string>;
      units: number;
      gross: number;
      returnedUnits: number;
      refund: number;
    }
  >();

  const ensure = (channel: string) => {
    let entry = map.get(channel);
    if (!entry) {
      entry = {
        orders: new Set<string>(),
        units: 0,
        gross: 0,
        returnedUnits: 0,
        refund: 0,
      };
      map.set(channel, entry);
    }
    return entry;
  };

  for (const item of orders) {
    const entry = ensure(item.sales_channel);
    entry.orders.add(item.order_id);
    entry.units += item.quantity;
    entry.gross += item.line_total;
  }

  for (const item of returns) {
    const entry = ensure(item.sales_channel);
    entry.returnedUnits += item.quantity;
    entry.refund += item.refund_amount;
  }

  return Array.from(map.entries())
    .map(([sales_channel, e]) => ({
      sales_channel,
      order_count: e.orders.size,
      units_sold: e.units,
      gross_revenue: round2(e.gross),
      returned_units: e.returnedUnits,
      refund_amount: round2(e.refund),
      net_revenue: round2(e.gross - e.refund),
    }))
    .sort((a, b) => b.gross_revenue - a.gross_revenue);
}

/**
 * 18. Fulfillment Status Breakdown for line items ordered in [startDate, endDate].
 */
export function getFulfillmentStatusBreakdown(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): FulfillmentStatusRow[] {
  const orders = filterOrdersInRange(startDate, endDate, options);

  const map = new Map<
    string,
    { lines: number; orders: Set<string>; units: number; gross: number }
  >();

  for (const item of orders) {
    const status = item.fulfillment_status;
    const entry = map.get(status) ?? {
      lines: 0,
      orders: new Set<string>(),
      units: 0,
      gross: 0,
    };
    entry.lines += 1;
    entry.orders.add(item.order_id);
    entry.units += item.quantity;
    entry.gross += item.line_total;
    map.set(status, entry);
  }

  return Array.from(map.entries())
    .map(([fulfillment_status, e]) => ({
      fulfillment_status,
      line_item_count: e.lines,
      order_count: e.orders.size,
      units: e.units,
      gross_revenue: round2(e.gross),
    }))
    .sort((a, b) => b.line_item_count - a.line_item_count);
}

/**
 * 19. Time Series Metrics:
 * Automatically uses daily buckets for <= 35 days and monthly buckets for > 35 days.
 * Gross revenue & orders use `order_date`; refunds & returned units use `return_date`.
 */
export function getTimeSeriesMetrics(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): TimeSeriesPoint[] {
  const orders = filterOrdersInRange(startDate, endDate, options);
  const returns = filterReturnsInRange(startDate, endDate, options);
  const useDaily = daysBetweenInclusive(startDate, endDate) <= 35;

  const toBucket = (isoDate: string) =>
    useDaily ? isoDate : isoDate.slice(0, 7);

  const map = new Map<
    string,
    {
      gross: number;
      refund: number;
      orders: Set<string>;
      returnedUnits: number;
    }
  >();

  const ensure = (bucket: string) => {
    let entry = map.get(bucket);
    if (!entry) {
      entry = {
        gross: 0,
        refund: 0,
        orders: new Set<string>(),
        returnedUnits: 0,
      };
      map.set(bucket, entry);
    }
    return entry;
  };

  for (const item of orders) {
    const entry = ensure(toBucket(item.order_date));
    entry.gross += item.line_total;
    entry.orders.add(item.order_id);
  }

  for (const item of returns) {
    if (!item.return_date) continue;
    const entry = ensure(toBucket(item.return_date));
    entry.refund += item.refund_amount;
    entry.returnedUnits += item.quantity;
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucket, e]) => ({
      bucket,
      label: formatBucketLabel(bucket),
      gross_revenue: round2(e.gross),
      refund_amount: round2(e.refund),
      net_revenue: round2(e.gross - e.refund),
      order_count: e.orders.size,
      returned_units: e.returnedUnits,
    }));
}

/**
 * 20. Untrimmed Ledger Records:
 * Returns all orders placed in [startDate, endDate] AND any returns whose
 * `return_date` falls in [startDate, endDate], deduplicated by `line_item_id`
 * so returned items stay in and nothing gets trimmed.
 */
export function getFilteredOrderHistory(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
): {
  ordersInWindow: OrderLineItem[];
  returnsInWindow: OrderLineItem[];
  combinedLedger: OrderLineItem[];
} {
  const ordersInWindow = filterOrdersInRange(startDate, endDate, options);
  const returnsInWindow = filterReturnsInRange(startDate, endDate, options);

  const byLineId = new Map<string, OrderLineItem>();
  for (const item of ordersInWindow) {
    byLineId.set(item.line_item_id, item);
  }
  for (const item of returnsInWindow) {
    byLineId.set(item.line_item_id, item);
  }

  const combinedLedger = Array.from(byLineId.values()).sort((a, b) => {
    const aDate = a.return_date && isDateInRange(a.return_date, startDate, endDate) && !isDateInRange(a.order_date, startDate, endDate)
      ? a.return_date
      : a.order_date;
    const bDate = b.return_date && isDateInRange(b.return_date, startDate, endDate) && !isDateInRange(b.order_date, startDate, endDate)
      ? b.return_date
      : b.order_date;
    return bDate.localeCompare(aDate) || b.line_item_id.localeCompare(a.line_item_id);
  });

  return { ordersInWindow, returnsInWindow, combinedLedger };
}

/**
 * Composite 1 — Returns Metrics (`getReturnsMetrics`):
 * Checks returns and refunds strictly using `return_date` within [startDate, endDate],
 * keeping all returned items intact (nothing trimmed).
 */
export function getReturnsMetrics(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
) {
  const { returnsInWindow } = getFilteredOrderHistory(
    startDate,
    endDate,
    options
  );
  return {
    startDate,
    endDate,
    returnedItemCount: getReturnedItemCount(startDate, endDate, options),
    returnedLineCount: getReturnedLineCount(startDate, endDate, options),
    refundAmount: getRefundAmount(startDate, endDate, options),
    returnRate: getReturnRate(startDate, endDate, options),
    byProduct: getProductMetrics(startDate, endDate, options).filter(
      (p) => p.returned_units > 0
    ),
    byReason: getReturnReasonsBreakdown(startDate, endDate, options),
    returnedItems: returnsInWindow,
  };
}

/**
 * Composite 2 — Sales Metrics (`getSalesMetrics`):
 * Computes gross revenue, net revenue, discounts, orders, units sold, AOV,
 * sales channel breakdown, and time series for [startDate, endDate].
 */
export function getSalesMetrics(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
) {
  return {
    startDate,
    endDate,
    grossRevenue: getGrossRevenue(startDate, endDate, options),
    refundAmount: getRefundAmount(startDate, endDate, options),
    netRevenue: getNetRevenue(startDate, endDate, options),
    discountTotal: getDiscountTotal(startDate, endDate, options),
    orderCount: getOrderCount(startDate, endDate, options),
    unitsSold: getUnitsSold(startDate, endDate, options),
    averageOrderValue: getAverageOrderValue(startDate, endDate, options),
    byChannel: getSalesChannelBreakdown(startDate, endDate, options),
    fulfillmentStatuses: getFulfillmentStatusBreakdown(
      startDate,
      endDate,
      options
    ),
    timeSeries: getTimeSeriesMetrics(startDate, endDate, options),
  };
}

/**
 * Composite 3 — Repeat Customer Metrics (`getRepeatCustomerMetrics`):
 * Filters customers strictly by `customer_id` and returns unique, repeat,
 * and per-customer order & return metrics for [startDate, endDate].
 */
export function getRepeatCustomerMetrics(
  startDate: string,
  endDate: string,
  options?: MetricFilterOptions
) {
  const customers = getCustomerMetrics(startDate, endDate, options);
  return {
    startDate,
    endDate,
    uniqueCustomerCount: getUniqueCustomerCount(startDate, endDate, options),
    repeatCustomerCount: getRepeatCustomerCount(startDate, endDate, options),
    repeatCustomerRate: getRepeatCustomerRate(startDate, endDate, options),
    repeatCustomers: customers.filter((c) => c.is_repeat_customer),
    customers,
  };
}
