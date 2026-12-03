import fs from "node:fs";
import path from "node:path";
import { OrderLineItem } from "./types";

const CSV_FILENAME = "Store Order History, May to October 2025.csv";

let cachedLineItems: OrderLineItem[] | null = null;

/**
 * Parses a single CSV line safely (supporting quoted fields if present).
 * Never trims or drops rows — returned items stay in the dataset intact.
 */
function parseCsvRow(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

export function parseStoreOrderHistoryCsv(csvText: string): OrderLineItem[] {
  const rawLines = csvText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((line) => line.length > 0);

  if (rawLines.length <= 1) {
    return [];
  }

  const headers = parseCsvRow(rawLines[0]);
  const indexOf = (col: string) => headers.indexOf(col);

  const items: OrderLineItem[] = [];

  for (let i = 1; i < rawLines.length; i += 1) {
    const cols = parseCsvRow(rawLines[i]);
    if (cols.length < headers.length) {
      continue;
    }

    const get = (col: string): string => cols[indexOf(col)] ?? "";
    const returned = get("returned").toLowerCase() === "true";
    const rawReturnDate = get("return_date").trim();
    const rawReturnReason = get("return_reason").trim();
    const rawRefund = get("refund_amount").trim();

    items.push({
      order_id: get("order_id").trim(),
      line_item_id: get("line_item_id").trim(),
      order_date: get("order_date").trim(),
      customer_id: get("customer_id").trim(),
      is_repeat_customer: get("is_repeat_customer").toLowerCase() === "true",
      product_id: get("product_id").trim(),
      product_title: get("product_title").trim(),
      product_category: get("product_category").trim(),
      variant: get("variant").trim(),
      quantity: Number(get("quantity")) || 0,
      unit_price: Number(get("unit_price")) || 0,
      discount_amount: Number(get("discount_amount")) || 0,
      line_total: Number(get("line_total")) || 0,
      sales_channel: get("sales_channel").trim(),
      fulfillment_status: get("fulfillment_status").trim(),
      returned,
      return_date: rawReturnDate.length > 0 ? rawReturnDate : null,
      return_reason: rawReturnReason.length > 0 ? rawReturnReason : null,
      refund_amount: rawRefund.length > 0 ? Number(rawRefund) || 0 : 0,
    });
  }

  return items;
}

/**
 * Loads the complete, untrimmed Store Order History (May–October 2025).
 * Returns and returned items stay in and nothing gets trimmed.
 */
export function getStoreOrderHistory(): OrderLineItem[] {
  if (cachedLineItems) {
    return cachedLineItems;
  }

  const filePath = path.join(process.cwd(), CSV_FILENAME);
  const csvText = fs.readFileSync(filePath, "utf8");
  cachedLineItems = parseStoreOrderHistoryCsv(csvText);
  return cachedLineItems;
}

export function getDistinctCustomers(
  items: OrderLineItem[] = getStoreOrderHistory()
): Array<{
  customer_id: string;
  is_repeat_customer: boolean;
  order_count: number;
  has_returns: boolean;
}> {
  const map = new Map<
    string,
    { orders: Set<string>; isRepeat: boolean; hasReturns: boolean }
  >();

  for (const item of items) {
    const existing = map.get(item.customer_id) ?? {
      orders: new Set<string>(),
      isRepeat: false,
      hasReturns: false,
    };
    existing.orders.add(item.order_id);
    if (item.is_repeat_customer) existing.isRepeat = true;
    if (item.returned) existing.hasReturns = true;
    map.set(item.customer_id, existing);
  }

  return Array.from(map.entries())
    .map(([customer_id, info]) => ({
      customer_id,
      is_repeat_customer: info.isRepeat || info.orders.size > 1,
      order_count: info.orders.size,
      has_returns: info.hasReturns,
    }))
    .sort((a, b) => a.customer_id.localeCompare(b.customer_id));
}

export function getDistinctProducts(
  items: OrderLineItem[] = getStoreOrderHistory()
): Array<{ product_id: string; product_title: string; product_category: string }> {
  const map = new Map<
    string,
    { product_id: string; product_title: string; product_category: string }
  >();

  for (const item of items) {
    if (!map.has(item.product_id)) {
      map.set(item.product_id, {
        product_id: item.product_id,
        product_title: item.product_title,
        product_category: item.product_category,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    a.product_id.localeCompare(b.product_id)
  );
}
