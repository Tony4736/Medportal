import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { messagesApi } from "../../api/client";
import { PageLayout, Badge, LoadingSpinner, Button, inputClass } from "../shared/LoadingSpinner";
import type { Message } from "../../types";

export default function MessagesPage() {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<Message | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["messages"],
    queryFn: () => messagesApi.inbox().then((r) => r.data),
    refetchInterval: 15_000,
  });

  const { data: fullMsg } = useQuery({
    queryKey: ["message", selected?.id],
    queryFn: () => messagesApi.get(selected!.id).then((r) => r.data),
    enabled: !!selected,
  });

  const messages: Message[] = data?.data ?? [];

  return (
    <PageLayout title="Secure Messages" subtitle="End-to-end encrypted · All messages logged">
      <div className="flex gap-5 h-[calc(100vh-160px)]">
        {/* Inbox list */}
        <div className="w-72 flex-shrink-0 bg-gray-900 border border-gray-800 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-gray-800">
            <input className={inputClass} placeholder="Search messages…" />
          </div>
          <div className="flex-1 overflow-y-auto">
            {isLoading ? <LoadingSpinner /> : messages.length === 0 ? (
              <p className="text-center text-sm text-gray-500 py-10">No messages</p>
            ) : (
              messages.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setSelected(m)}
                  className={`w-full text-left px-4 py-3 border-b border-gray-800/50 hover:bg-gray-800/50
                    transition-colors ${selected?.id === m.id ? "bg-blue-500/10" : ""}
                    ${m.status !== "read" ? "border-l-2 border-l-blue-500" : ""}`}
                >
                  <div className="flex items-center justify-between mb-0.5">
                    <p className="text-sm font-medium text-white truncate">{m.sender.name}</p>
                    <span className="text-xs text-gray-500">
                      {format(new Date(m.createdAt), "HH:mm")}
                    </span>
                  </div>
                  <p className="text-xs text-gray-400 truncate">{m.subject ?? m.preview ?? "—"}</p>
                  <p className="text-xs text-gray-600 mt-0.5">{m.sender.department}</p>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Message viewer */}
        <div className="flex-1 bg-gray-900 border border-gray-800 rounded-xl overflow-hidden flex flex-col">
          {!selected ? (
            <div className="flex-1 flex items-center justify-center">
              <p className="text-gray-500 text-sm">Select a message to read</p>
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-gray-800">
                <h3 className="text-base font-semibold text-white">
                  {fullMsg?.subject ?? "(No subject)"}
                </h3>
                <p className="text-xs text-gray-400 mt-1">
                  From: <span className="text-white">{selected.sender.name}</span>
                  {" "}· {selected.sender.role} · {selected.sender.department}
                </p>
                <p className="text-xs text-gray-500">
                  {format(new Date(selected.createdAt), "MMMM d, yyyy HH:mm")}
                </p>
              </div>
              <div className="flex-1 overflow-y-auto px-5 py-4">
                {fullMsg ? (
                  <p className="text-sm text-gray-200 whitespace-pre-wrap leading-relaxed">
                    {fullMsg.body}
                  </p>
                ) : (
                  <LoadingSpinner />
                )}
              </div>
              <div className="px-5 py-4 border-t border-gray-800 flex gap-2">
                <input className={`${inputClass} flex-1`} placeholder="Reply…" />
                <Button variant="primary" size="sm">Send</Button>
              </div>
            </>
          )}
        </div>
      </div>
    </PageLayout>
  );
}
