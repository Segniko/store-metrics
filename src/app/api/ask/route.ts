import { NextRequest, NextResponse } from "next/server";
import { resolveDatePreset } from "@/lib/dates";
import { answerMerchantQuestion } from "@/lib/qa-engine";
import { DatePresetKey } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      question?: string;
      preset?: DatePresetKey;
      startDate?: string;
      endDate?: string;
      customerId?: string;
      productId?: string;
      salesChannel?: string;
      model?: string;
    };

    const question = body.question?.trim();
    if (!question) {
      return NextResponse.json(
        { error: "Please enter a question to ask your store data." },
        { status: 400 }
      );
    }

    const preset = body.preset ?? "this_month";
    const currentRange = resolveDatePreset(
      preset,
      body.startDate,
      body.endDate
    );

    const answer = await answerMerchantQuestion({
      question,
      currentRange,
      filters: {
        customerId: body.customerId || undefined,
        productId: body.productId || undefined,
        salesChannel: body.salesChannel || undefined,
      },
      modelOverride: body.model,
    });

    return NextResponse.json(answer);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to answer question",
      },
      { status: 500 }
    );
  }
}
