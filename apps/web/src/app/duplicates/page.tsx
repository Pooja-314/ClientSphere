'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { EmptyState, LoadingSkeleton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';

export default function DuplicatesPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const { data, isLoading } = useQuery({ queryKey: ['duplicates'], queryFn: () => apiFetch('/imports/duplicates') });

  const resolveMut = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'merge' | 'dismiss' }) =>
      apiFetch(`/imports/duplicates/${id}/resolve`, { method: 'POST', body: JSON.stringify({ action }) }),
    onSuccess: () => {
      toast('Duplicate resolved and audit-logged', 'success');
      qc.invalidateQueries({ queryKey: ['duplicates'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="Duplicate Management">
      {isLoading ? <LoadingSkeleton rows={4} /> : (data?.data || []).length === 0 ? (
        <EmptyState title="No duplicate candidates" description="All records are clean and deduplicated." />
      ) : (
        <div className="space-y-4">
          {data.data.map((d: any) => (
            <div key={d.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-2">
                  <StatusBadge status={d.status} />
                  <span className="font-bold text-indigo-600">{d.confidence_score}% match</span>
                  <span className="text-slate-400">Strategy: {d.match_strategy}</span>
                </div>
                <div className="font-semibold">
                  Primary: {d.primary_first_name} {d.primary_last_name} ({d.primary_email}) ↔ Duplicate: {d.dup_first_name} {d.dup_last_name} ({d.dup_email})
                </div>
              </div>
              {d.status === 'open' && (
                <div className="flex gap-2">
                  <button onClick={() => resolveMut.mutate({ id: d.id, action: 'merge' })} className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Merge Records</button>
                  <button onClick={() => resolveMut.mutate({ id: d.id, action: 'dismiss' })} className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs">Dismiss</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
