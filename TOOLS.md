# Model Tool Definitions (`src/lib/qa-engine.ts`)

Below is the exact `OPENROUTER_THREE_METRIC_TOOLS` array from [`src/lib/qa-engine.ts`](./src/lib/qa-engine.ts) so a store owner (and the model) can see at a glance when each tool is used:

```ts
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
```
