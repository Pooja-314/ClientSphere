'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { Bot, Check, Play, Send, ShieldAlert, X } from 'lucide-react';

export default function AiAssistantPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [agentGoal, setAgentGoal] = useState('Prepare follow-ups for high-priority leads without active tasks');

  const { data: agentData } = useQuery({ queryKey: ['agent-execs'], queryFn: () => apiFetch('/ai/agents/executions') });

  const askMut = useMutation({
    mutationFn: (q: string) => apiFetch('/ai/assistant', { method: 'POST', body: JSON.stringify({ question: q }) }),
    onSuccess: (res, q) => {
      setMessages((prev) => [...prev, { role: 'user', content: q }, res.message]);
      setQuestion('');
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const agentMut = useMutation({
    mutationFn: () => apiFetch('/ai/agents/followup-plan', { method: 'POST', body: JSON.stringify({ goal: agentGoal, minScore: 60 }) }),
    onSuccess: (res) => {
      toast(res.data.summary, 'success');
      qc.invalidateQueries({ queryKey: ['agent-execs'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const feedbackMut = useMutation({
    mutationFn: ({ id, rating }: { id: string; rating: 'helpful' | 'inaccurate' }) =>
      apiFetch(`/ai/messages/${id}/feedback`, { method: 'POST', body: JSON.stringify({ rating }) }),
    onSuccess: () => toast('Feedback recorded for AI evaluation', 'success'),
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const decideMut = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) =>
      apiFetch(`/ai/agents/approvals/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision }) }),
    onSuccess: () => {
      toast('Approval decision executed safely', 'success');
      qc.invalidateQueries({ queryKey: ['agent-execs'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="AI Sales Assistant & Stateful Agent">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Grounded AI Chat */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col h-[620px]">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 font-bold text-sm">
              <Bot className="w-5 h-5 text-indigo-600" /> Grounded Natural Language CRM Assistant
            </div>
            <span className="text-[11px] text-slate-400">Tenant & Role Scoped • Verified Facts vs Suggestions</span>
          </div>

          <div className="flex flex-wrap gap-1.5 py-2.5">
            {[
              'Show me high-value opportunities in the pipeline',
              'Which leads have overdue follow-ups?',
              'What is our discount approval policy?',
            ].map((sample) => (
              <button
                key={sample}
                onClick={() => askMut.mutate(sample)}
                className="rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 px-2.5 py-1 text-[11px] hover:bg-indigo-100"
              >
                {sample}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 py-2">
            {messages.length === 0 && (
              <div className="text-center text-xs text-slate-400 py-16">
                Ask a question about your authorized leads, opportunities, or sales playbooks.
              </div>
            )}
            {messages.map((m, idx) => (
              <div key={idx} className={`rounded-2xl p-4 text-xs ${m.role === 'user' ? 'bg-indigo-600 text-white ml-12' : 'bg-slate-50 dark:bg-slate-800 mr-6 space-y-2'}`}>
                <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                {m.citations?.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex flex-wrap gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400">Sources:</span>
                    {m.citations.map((c: any, i: number) => (
                      <span key={i} className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[10px]">
                        [{c.type}] {c.label}
                      </span>
                    ))}
                  </div>
                )}
                {m.role === 'assistant' && m.id && (
                  <div className="pt-1 flex items-center gap-2 text-[10px] text-slate-400">
                    <span>Rate answer:</span>
                    <button onClick={() => feedbackMut.mutate({ id: m.id, rating: 'helpful' })} className="hover:text-emerald-600 font-semibold">Helpful</button>
                    <button onClick={() => feedbackMut.mutate({ id: m.id, rating: 'inaccurate' })} className="hover:text-rose-600 font-semibold">Flag Inaccurate</button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (question.trim()) askMut.mutate(question);
            }}
            className="pt-3 border-t border-slate-100 dark:border-slate-800 flex gap-2"
          >
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about deals, leads, or policies..."
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <button type="submit" disabled={askMut.isPending} className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          </form>
        </div>

        {/* Stateful Agent & Human-in-the-Loop Approvals */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="font-bold text-sm flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-500" /> Agentic Workflow & Approvals
          </div>
          <p className="text-[11px] text-slate-500">
            Launch the stateful follow-up agent. Write actions pause for human approval and execute idempotently.
          </p>
          <textarea
            rows={2}
            value={agentGoal}
            onChange={(e) => setAgentGoal(e.target.value)}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent p-2.5 text-xs"
          />
          <button
            onClick={() => agentMut.mutate()}
            disabled={agentMut.isPending}
            className="w-full inline-flex justify-center items-center gap-1.5 rounded-xl bg-indigo-600 text-white py-2 text-xs font-semibold"
          >
            <Play className="w-3.5 h-3.5" /> Run Follow-Up Agent
          </button>

          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 max-h-80 overflow-y-auto">
            <div className="text-xs font-bold">Proposed Agent Actions ({agentData?.approvals?.length || 0})</div>
            {(agentData?.approvals || []).map((ap: any) => (
              <div key={ap.id} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] text-indigo-600">{ap.tool_name}</span>
                  <StatusBadge status={ap.status} />
                </div>
                <div className="font-medium">{ap.proposed_payload?.subject}</div>
                {ap.status === 'pending' && (
                  <div className="flex gap-2">
                    <button onClick={() => decideMut.mutate({ id: ap.id, decision: 'approve' })} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-semibold">
                      <Check className="w-3 h-3" /> Approve
                    </button>
                    <button onClick={() => decideMut.mutate({ id: ap.id, decision: 'reject' })} className="inline-flex items-center gap-1 rounded-lg bg-rose-600 text-white px-2.5 py-1 text-[11px] font-semibold">
                      <X className="w-3 h-3" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
