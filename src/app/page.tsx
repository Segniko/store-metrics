import {
  getDistinctCustomers,
  getDistinctProducts,
  getStoreOrderHistory,
} from "@/lib/data";
import { resolveDatePreset } from "@/lib/dates";
import { buildDashboardSummary } from "@/lib/summary";
import { DashboardClient } from "@/components/DashboardClient";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialRange = resolveDatePreset("this_month");
  const initialSummary = buildDashboardSummary(initialRange);
  const allItems = getStoreOrderHistory();

  return (
    <main className="min-h-screen">
      <DashboardClient
        initialSummary={initialSummary}
        availableCustomers={getDistinctCustomers(allItems)}
        availableProducts={getDistinctProducts(allItems)}
        totalUntrimmedRows={allItems.length}
      />
    </main>
  );
}
