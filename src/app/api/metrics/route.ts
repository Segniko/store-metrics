import { NextRequest, NextResponse } from "next/server";
import { getDistinctCustomers, getDistinctProducts } from "@/lib/data";
import { resolveDatePreset } from "@/lib/dates";
import { buildDashboardSummary } from "@/lib/summary";
import { DatePresetKey } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const presetParam = (searchParams.get("preset") ??
      "this_month") as DatePresetKey;
    const startDate = searchParams.get("startDate") ?? undefined;
    const endDate = searchParams.get("endDate") ?? undefined;
    const customerId = searchParams.get("customerId") ?? undefined;
    const productId = searchParams.get("productId") ?? undefined;
    const salesChannel = searchParams.get("salesChannel") ?? undefined;

    const validPresets: DatePresetKey[] = [
      "this_week",
      "last_week",
      "this_month",
      "last_month",
      "all_time",
      "custom",
    ];
    const preset: DatePresetKey = validPresets.includes(presetParam)
      ? presetParam
      : "this_month";

    const dateRange = resolveDatePreset(preset, startDate, endDate);
    const summary = buildDashboardSummary(dateRange, {
      customerId,
      productId,
      salesChannel,
    });

    return NextResponse.json({
      summary,
      availableCustomers: getDistinctCustomers(),
      availableProducts: getDistinctProducts(),
      openRouterConfigured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      defaultModel:
        process.env.OPENROUTER_MODEL?.trim() || "anthropic/claude-3.5-sonnet",
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to compute metrics",
      },
      { status: 500 }
    );
  }
}
