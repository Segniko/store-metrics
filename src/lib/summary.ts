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
import { DateRange, DashboardSummary, MetricFilterOptions } from "./types";

export function buildDashboardSummary(
  dateRange: DateRange,
  options?: Omit<MetricFilterOptions, "items">
): DashboardSummary {
  const { startDate, endDate } = dateRange;
  const ledger = getFilteredOrderHistory(startDate, endDate, options);

  return {
    dateRange,
    filters: {
      customerId: options?.customerId?.trim() || null,
      productId: options?.productId?.trim() || null,
      salesChannel: options?.salesChannel?.trim() || null,
    },
    kpis: {
      grossRevenue: getGrossRevenue(startDate, endDate, options),
      refundAmount: getRefundAmount(startDate, endDate, options),
      netRevenue: getNetRevenue(startDate, endDate, options),
      discountTotal: getDiscountTotal(startDate, endDate, options),
      orderCount: getOrderCount(startDate, endDate, options),
      unitsSold: getUnitsSold(startDate, endDate, options),
      averageOrderValue: getAverageOrderValue(startDate, endDate, options),
      returnedItemCount: getReturnedItemCount(startDate, endDate, options),
      returnedLineCount: getReturnedLineCount(startDate, endDate, options),
      returnRate: getReturnRate(startDate, endDate, options),
      uniqueCustomerCount: getUniqueCustomerCount(startDate, endDate, options),
      repeatCustomerCount: getRepeatCustomerCount(startDate, endDate, options),
      repeatCustomerRate: getRepeatCustomerRate(startDate, endDate, options),
    },
    timeSeries: getTimeSeriesMetrics(startDate, endDate, options),
    products: getProductMetrics(startDate, endDate, options),
    returnReasons: getReturnReasonsBreakdown(startDate, endDate, options),
    salesChannels: getSalesChannelBreakdown(startDate, endDate, options),
    fulfillmentStatuses: getFulfillmentStatusBreakdown(
      startDate,
      endDate,
      options
    ),
    customers: getCustomerMetrics(startDate, endDate, options),
    ordersInWindow: ledger.ordersInWindow,
    returnsInWindow: ledger.returnsInWindow,
    combinedLedger: ledger.combinedLedger,
  };
}
