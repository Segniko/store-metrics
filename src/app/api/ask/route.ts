import { NextRequest, NextResponse } from "next/server";
import { resolveDatePreset } from "@/lib/dates";
import {
  ChatHistoryTurn,
  answerMerchantQuestion,
  streamMerchantQuestion,
} from "@/lib/qa-engine";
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
      stream?: boolean;
      history?: ChatHistoryTurn[];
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
    const filters = {
      customerId: body.customerId || undefined,
      productId: body.productId || undefined,
      salesChannel: body.salesChannel || undefined,
    };

    if (body.stream === false) {
      const answer = await answerMerchantQuestion({
        question,
        currentRange,
        filters,
        modelOverride: body.model,
      });
      return NextResponse.json(answer);
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const event of streamMerchantQuestion({
            question,
            currentRange,
            filters,
            modelOverride: body.model,
            history: body.history,
          })) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
            );
          }
        } catch (err) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: "error",
                message:
                  err instanceof Error
                    ? err.message
                    : "Streaming response failed",
              })}\n\n`
            )
          );
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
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
