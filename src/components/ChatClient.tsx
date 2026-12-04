"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import type { AskStreamEvent, ChatHistoryTurn } from "@/lib/qa-engine";
import type { DashboardSummary } from "@/lib/types";
import { ChatChart } from "./ChatChart";

interface ChatClientProps {
  initialSummary: DashboardSummary;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  dateLabel?: string;
  askFollowUp?: boolean;
  isStreaming?: boolean;
}

const STARTER_QUESTIONS = [
  "Which jackets came back last week?",
  "How were returns, sales, and repeat customers last week?",
  "Show sales and returns for this month",
  "Check orders and returns for customer C-10233",
];

const FOLLOW_UP_SUGGESTIONS = [
  "Show only this week",
  "Compare this week vs last week",
  "Check customer C-10642",
  "Why were items returned this month?",
];

const FOLLOW_UP_PROMPT =
  "Is that what you were looking for, and do you have any additional questions?";

export function ChatClient({ initialSummary }: ChatClientProps) {
  const [summary, setSummary] = useState<DashboardSummary | null>(
    initialSummary
  );
  const [isStreamingChart, setIsStreamingChart] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    "Getting your chart ready..."
  );
  const [activeStage, setActiveStage] = useState<
    "resolving_dates" | "computing_metrics" | "building_chart" | null
  >(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! Ask me anything about your Store Order History (May – October 2025). I'll prepare the matching chart on the left with product IDs, return dates, return reasons, and sales amounts.",
    },
  ]);
  const [input, setInput] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const sendQuestion = async (rawQuestion?: string) => {
    const q = (rawQuestion ?? input).trim();
    if (!q || sending) return;

    setInput("");
    setError(null);
    setSending(true);

    // Immediately show loading state & status message right where the chart appears
    setIsStreamingChart(true);
    setActiveStage("resolving_dates");
    setStatusMessage("Getting your chart ready...");

    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;

    const historyForApi: ChatHistoryTurn[] = messages
      .filter((m) => m.id !== "welcome")
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: q },
      {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        isStreaming: true,
      },
    ]);

    const requestStartedAt = Date.now();
    let pendingSummary: DashboardSummary | null = null;
    let chartRevealed = false;

    const revealChartWhenReady = async (nextSummary: DashboardSummary) => {
      if (chartRevealed) return;
      const elapsed = Date.now() - requestStartedAt;
      const minStatusDurationMs = 450;
      if (elapsed < minStatusDurationMs) {
        setActiveStage("building_chart");
        setStatusMessage("Getting your chart ready...");
        await new Promise((r) => setTimeout(r, minStatusDurationMs - elapsed));
      }
      chartRevealed = true;
      setSummary(nextSummary);
      setIsStreamingChart(false);
      setActiveStage(null);
    };

    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          preset: summary?.dateRange.preset ?? "this_month",
          startDate: summary?.dateRange.startDate,
          endDate: summary?.dateRange.endDate,
          history: historyForApi,
        }),
      });

      if (!res.ok) {
        const errData = (await res.json()) as { error?: string };
        throw new Error(errData.error || "Failed to get answer");
      }

      if (!res.body) {
        throw new Error("Empty response stream");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload) continue;

          const event = JSON.parse(payload) as AskStreamEvent;

          if (event.type === "status") {
            setActiveStage(event.stage);
            setStatusMessage(event.message);
          } else if (event.type === "meta") {
            pendingSummary = event.summary;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      dateLabel: `${event.dateRange.label} (${event.dateRange.startDate} → ${event.dateRange.endDate})`,
                    }
                  : m
              )
            );
            await revealChartWhenReady(event.summary);
          } else if (event.type === "delta") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content: m.content + event.text }
                  : m
              )
            );
          } else if (event.type === "done") {
            if (pendingSummary && !chartRevealed) {
              await revealChartWhenReady(pendingSummary);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      isStreaming: false,
                      askFollowUp: true,
                    }
                  : m
              )
            );
          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
      }

      // Ensure streaming flag clears even if stream closed cleanly without explicit done event
      if (pendingSummary && !chartRevealed) {
        await revealChartWhenReady(pendingSummary);
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? { ...m, isStreaming: false, askFollowUp: true }
            : m
        )
      );
    } catch (err) {
      setIsStreamingChart(false);
      setActiveStage(null);
      const msg =
        err instanceof Error ? err.message : "Could not process your question.";
      setError(msg);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                isStreaming: false,
                content:
                  m.content ||
                  "Sorry, I ran into an issue loading that chart. Please try asking again.",
              }
            : m
        )
      );
    } finally {
      setSending(false);
    }
  };

  const handleResetChat = () => {
    setSummary(initialSummary);
    setIsStreamingChart(false);
    setActiveStage(null);
    setError(null);
    setMessages([
      {
        id: "welcome",
        role: "assistant",
        content:
          "Chat reset. Ask me about your Store Order History (May – October 2025) and I'll update the chart on the left.",
      },
    ]);
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-5 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Store Assistant Chat
            </h1>
            <p className="text-xs text-slate-500">
              Timeline: May 1 – Oct 27, 2025 · Returns checked by{" "}
              <code className="font-mono">return_date</code> · Returned items
              kept in
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleResetChat}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          New Chat
        </button>
      </header>

      {/* Split Layout: Chart on Left, Chatting Area on Right */}
      <div className="grid flex-1 grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Side: Streaming Loading State / Chart */}
        <div className="lg:col-span-7">
          <ChatChart
            summary={summary}
            isStreamingChart={isStreamingChart}
            statusMessage={statusMessage}
            activeStage={activeStage}
          />
        </div>

        {/* Right Side: Chatting Area */}
        <section className="flex h-[620px] flex-col rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-5 lg:h-auto lg:min-h-[620px]">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white">
                <MessageSquare className="h-3.5 w-3.5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Ask Your Store
                </h2>
                <p className="text-[11px] text-slate-500">
                  Live answers paired with the chart on the left
                </p>
              </div>
            </div>
            {sending && (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-700">
                <Sparkles className="h-3 w-3 animate-pulse" />
                {isStreamingChart ? "Preparing chart" : "Streaming"}
              </span>
            )}
          </div>

          {/* Starter question pills */}
          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
            {STARTER_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => void sendQuestion(q)}
                className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-slate-50 text-slate-800"
                  }`}
                >
                  {msg.dateLabel && (
                    <div className="mb-1.5 inline-block rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-blue-700 ring-1 ring-blue-100">
                      {msg.dateLabel}
                    </div>
                  )}

                  <div className="whitespace-pre-line">
                    {msg.content ||
                      (msg.isStreaming ? (
                        <span className="text-xs italic text-slate-500">
                          {statusMessage}
                        </span>
                      ) : (
                        ""
                      ))}
                  </div>

                  {msg.askFollowUp && !msg.isStreaming && (
                    <div className="mt-3 border-t border-slate-200 pt-2.5">
                      <p className="text-xs font-medium text-slate-900">
                        {FOLLOW_UP_PROMPT}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {FOLLOW_UP_SUGGESTIONS.map((s) => (
                          <button
                            key={s}
                            type="button"
                            disabled={sending}
                            onClick={() => void sendQuestion(s)}
                            className="rounded-full border border-blue-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-blue-700 transition hover:bg-blue-50 disabled:opacity-50"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          {error && (
            <div className="mx-4 mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion();
            }}
            className="flex gap-2 border-t border-slate-100 p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder="Ask about sales, returns, or a customer..."
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
