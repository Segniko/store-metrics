import { resolveDatePreset } from "@/lib/dates";
import { buildDashboardSummary } from "@/lib/summary";
import { ChatClient } from "@/components/ChatClient";

export const dynamic = "force-dynamic";

export default function ChatPage() {
  const initialRange = resolveDatePreset("this_month");
  const initialSummary = buildDashboardSummary(initialRange);

  return (
    <main className="min-h-screen bg-slate-50">
      <ChatClient initialSummary={initialSummary} />
    </main>
  );
}
