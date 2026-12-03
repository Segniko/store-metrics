export type SalesChannel =
  | "Online Store"
  | "Shop app"
  | "Point of Sale"
  | "Instagram";

export type FulfillmentStatus =
  | "fulfilled"
  | "partially_fulfilled"
  | "unfulfilled";

export interface OrderLineItem {
  order_id: string;
  line_item_id: string;
  order_date: string; // YYYY-MM-DD
  customer_id: string;
  is_repeat_customer: boolean;
  product_id: string;
  product_title: string;
  product_category: string;
  variant: string;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  line_total: number;
  sales_channel: SalesChannel | string;
  fulfillment_status: FulfillmentStatus | string;
  returned: boolean;
  return_date: string | null; // YYYY-MM-DD or null
  return_reason: string | null;
  refund_amount: number;
}

export type DatePresetKey =
  | "this_week"
  | "last_week"
  | "this_month"
  | "last_month"
  | "all_time"
  | "custom";

export interface DateRange {
  preset: DatePresetKey;
  label: string;
  startDate: string; // YYYY-MM-DD inclusive
  endDate: string; // YYYY-MM-DD inclusive
}

export interface MetricFilterOptions {
  /** Filter strictly by customer_id (e.g., "C-10233") */
  customerId?: string;
  /** Filter by product_id (e.g., "P-1001") */
  productId?: string;
  /** Filter by sales channel (e.g., "Online Store") */
  salesChannel?: string;
  /** Optional custom dataset override (defaults to full untrimmed Store Order History) */
  items?: OrderLineItem[];
}

export interface CustomerMetricRow {
  customer_id: string;
  is_repeat_customer: boolean;
  order_count: number;
  line_item_count: number;
  units_sold: number;
  gross_spend: number;
  returned_units: number;
  refund_total: number;
  net_spend: number;
  last_order_date: string | null;
  last_return_date: string | null;
}

export interface ProductMetricRow {
  product_id: string;
  product_title: string;
  product_category: string;
  units_sold: number;
  order_count: number;
  gross_revenue: number;
  returned_units: number;
  returned_line_count: number;
  refund_amount: number;
  net_revenue: number;
  return_rate: number; // percentage 0..100
  return_dates: string[];
  return_reasons: string[];
}

export interface ReturnReasonRow {
  return_reason: string;
  returned_units: number;
  returned_line_count: number;
  refund_amount: number;
  share_of_refunds: number;
}

export interface SalesChannelRow {
  sales_channel: string;
  order_count: number;
  units_sold: number;
  gross_revenue: number;
  returned_units: number;
  refund_amount: number;
  net_revenue: number;
}

export interface FulfillmentStatusRow {
  fulfillment_status: string;
  line_item_count: number;
  order_count: number;
  units: number;
  gross_revenue: number;
}

export interface TimeSeriesPoint {
  bucket: string; // YYYY-MM-DD or YYYY-MM
  label: string;
  gross_revenue: number;
  refund_amount: number;
  net_revenue: number;
  order_count: number;
  returned_units: number;
}

export type ChartFocus =
  | "revenue_vs_refunds"
  | "product_returns"
  | "return_reasons"
  | "sales_channels"
  | "customers"
  | "fulfillment";

export interface DashboardSummary {
  dateRange: DateRange;
  filters: {
    customerId: string | null;
    productId: string | null;
    salesChannel: string | null;
  };
  kpis: {
    grossRevenue: number;
    refundAmount: number;
    netRevenue: number;
    discountTotal: number;
    orderCount: number;
    unitsSold: number;
    averageOrderValue: number;
    returnedItemCount: number;
    returnedLineCount: number;
    returnRate: number;
    uniqueCustomerCount: number;
    repeatCustomerCount: number;
    repeatCustomerRate: number;
  };
  timeSeries: TimeSeriesPoint[];
  products: ProductMetricRow[];
  returnReasons: ReturnReasonRow[];
  salesChannels: SalesChannelRow[];
  fulfillmentStatuses: FulfillmentStatusRow[];
  customers: CustomerMetricRow[];
  ordersInWindow: OrderLineItem[];
  returnsInWindow: OrderLineItem[];
  combinedLedger: OrderLineItem[];
}
