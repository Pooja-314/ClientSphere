'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';

export default function PipelineKanbanPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>('');
  const [draggingOppId, setDraggingOppId] = useState<string | null>(null);

  const { data: pipelines } = useQuery({ queryKey: ['pipelines'], queryFn: () => apiFetch('/opportunities/pipelines') });
  const { data: board, isLoading } = useQuery({
    queryKey: ['kanban', selectedPipelineId],
    queryFn: () => apiFetch(`/opportunities/kanban${selectedPipelineId ? `?pipelineId=${selectedPipelineId}` : ''}`),
  });

  const moveMut = useMutation({
    mutationFn: ({ oppId, stageId }: { oppId: string; stageId: string }) =>
      apiFetch(`/opportunities/${oppId}/stage`, { method: 'PATCH', body: JSON.stringify({ stageId, notes: 'Moved via Kanban drag-and-drop' }) }),
    onSuccess: () => {
      toast('Opportunity stage persisted to database', 'success');
      qc.invalidateQueries({ queryKey: ['kanban'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="Sales Pipeline Kanban">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <select
              value={selectedPipelineId}
              onChange={(e) => setSelectedPipelineId(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
            >
              {(pipelines?.data || []).map((p: any) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            {board?.totals && (
              <div className="text-xs text-slate-500">
                <span className="font-bold text-slate-900 dark:text-white">{board.totals.count}</span> deals • Total:{' '}
                <span className="font-bold text-indigo-600">{formatCurrency(board.totals.totalValue)}</span> • Weighted:{' '}
                <span className="font-bold text-emerald-600">{formatCurrency(board.totals.weightedValue)}</span>
              </div>
            )}
          </div>
          <p className="text-xs text-slate-400">Drag any deal card across stages to persist transitions via API</p>
        </div>

        {isLoading ? <LoadingSkeleton rows={6} /> : (
          <div className="flex gap-4 overflow-x-auto pb-4">
            {(board?.stages || []).map((stage: any) => (
              <div
                key={stage.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggingOppId) {
                    moveMut.mutate({ oppId: draggingOppId, stageId: stage.id });
                    setDraggingOppId(null);
                  }
                }}
                className="w-72 shrink-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60 p-3 flex flex-col gap-3 min-h-[520px]"
              >
                <div className="border-b border-slate-200 dark:border-slate-800 pb-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: stage.color }} />
                      {stage.name}
                    </span>
                    <span className="rounded-full bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] font-bold">{stage.count}</span>
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-slate-500">
                    <span>{formatCurrency(stage.totalValue)}</span>
                    <span className="text-emerald-600 font-medium">Wtd: {formatCurrency(stage.weightedValue)}</span>
                  </div>
                </div>

                <div className="space-y-2.5 flex-1">
                  {stage.opportunities.map((opp: any) => (
                    <div
                      key={opp.id}
                      draggable
                      onDragStart={() => setDraggingOppId(opp.id)}
                      className="cursor-grab active:cursor-grabbing rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-sm hover:border-indigo-400 transition-all"
                    >
                      <Link href={`/opportunities/${opp.id}`} className="text-xs font-bold text-slate-900 dark:text-white hover:text-indigo-600 block">
                        {opp.name}
                      </Link>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opp.company_name || 'Enterprise Account'}</div>
                      <div className="mt-2.5 flex items-center justify-between text-xs">
                        <span className="font-bold text-indigo-600">{formatCurrency(opp.amount)}</span>
                        <span className="text-[11px] text-slate-400">{opp.probability}% prob</span>
                      </div>
                      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-400">
                        <span>{opp.owner_first_name ? `${opp.owner_first_name} ${opp.owner_last_name}` : 'Unassigned'}</span>
                        {opp.team_member_count > 1 && <span className="text-indigo-500 font-semibold">{opp.team_member_count} reps</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
