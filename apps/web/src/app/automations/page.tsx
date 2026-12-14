'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { Plus, Workflow } from 'lucide-react';

export default function AutomationsPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [showBuilder, setShowBuilder] = useState(false);
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState('lead_created');
  const [minScore, setMinScore] = useState('70');
  const [actionType, setActionType] = useState('create_followup');

  const { data: rules } = useQuery({ queryKey: ['automation-rules'], queryFn: () => apiFetch('/automations/rules') });
  const { data: execs } = useQuery({ queryKey: ['automation-execs'], queryFn: () => apiFetch('/automations/executions') });

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch('/automations/rules', {
        method: 'POST',
        body: JSON.stringify({
          name,
          triggerType,
          conditions: [{ field: 'score', operator: 'gte', value: Number(minScore) }],
          actions: [{ type: actionType, subject: `Automated action: ${name}`, priority: 'high' }],
        }),
      }),
    onSuccess: () => {
      toast('Automation rule created', 'success');
      setShowBuilder(false);
      setName('');
      qc.invalidateQueries({ queryKey: ['automation-rules'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const toggleMut = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/automations/rules/${id}/toggle`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automation-rules'] }),
  });

  return (
    <AppShell title="Workflow Automation Builder">
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <p className="text-xs text-slate-500">Configurable triggers, conditions, actions, retries, and loop-prevention safeguards.</p>
          <button onClick={() => setShowBuilder((s) => !s)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">
            <Plus className="w-4 h-4" /> New Automation Rule
          </button>
        </div>

        {showBuilder && (
          <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-5 gap-3">
            <input required placeholder="Rule Name *" value={name} onChange={(e) => setName(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <select value={triggerType} onChange={(e) => setTriggerType(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs">
              <option value="lead_created">Trigger: Lead Created</option>
              <option value="lead_status_changed">Trigger: Lead Status Changed</option>
              <option value="opportunity_stage_changed">Trigger: Stage Changed</option>
              <option value="task_overdue">Trigger: Task Overdue</option>
            </select>
            <input type="number" placeholder="Min Score Condition" value={minScore} onChange={(e) => setMinScore(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <select value={actionType} onChange={(e) => setActionType(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs">
              <option value="create_followup">Action: Create Follow-up</option>
              <option value="create_task">Action: Create Task</option>
              <option value="send_notification">Action: Send Notification</option>
              <option value="escalate_to_manager">Action: Escalate to Manager</option>
            </select>
            <button type="submit" className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Save Rule</button>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h2 className="text-sm font-bold flex items-center gap-2"><Workflow className="w-4 h-4 text-indigo-500" /> Rules & Templates</h2>
            {(rules?.data || []).map((r: any) => (
              <div key={r.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-3">
                <div className="text-xs space-y-1">
                  <div className="font-bold flex items-center gap-2">
                    {r.name}
                    {r.is_template && <span className="rounded-full bg-indigo-100 text-indigo-700 px-2 py-0.5 text-[10px]">Template</span>}
                  </div>
                  <div className="text-slate-500">Trigger: <span className="font-mono">{r.trigger_type}</span> • Cooldown: {r.cooldown_seconds}s</div>
                </div>
                <button
                  onClick={() => toggleMut.mutate({ id: r.id, isActive: !r.is_active })}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${r.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}
                >
                  {r.is_active ? 'Active' : 'Paused'}
                </button>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-bold">Execution History</h2>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              {(execs?.data || []).length === 0 ? (
                <p className="text-xs text-slate-400">Create a high-score lead or transition a deal stage to trigger executions.</p>
              ) : (
                execs.data.map((e: any) => (
                  <div key={e.id} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs flex justify-between items-center">
                    <div>
                      <div className="font-semibold">{e.rule_name}</div>
                      <div className="text-slate-400">Attempts: {e.attempt_count} • Depth: {e.depth}</div>
                    </div>
                    <StatusBadge status={e.status} />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
