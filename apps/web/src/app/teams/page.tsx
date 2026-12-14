'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';

export default function TeamsPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const { data, isLoading } = useQuery({ queryKey: ['teams'], queryFn: () => apiFetch('/admin/teams') });

  const createMut = useMutation({
    mutationFn: () => apiFetch('/admin/teams', { method: 'POST', body: JSON.stringify({ name, description }) }),
    onSuccess: () => {
      toast('Team created', 'success');
      setName('');
      setDescription('');
      qc.invalidateQueries({ queryKey: ['teams'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="Sales Teams">
      <div className="space-y-6">
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap gap-3">
          <input required placeholder="Team Name" value={name} onChange={(e) => setName(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
          <input placeholder="Description" value={description} onChange={(e) => setDescription(e.target.value)} className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
          <button type="submit" className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Create Team</button>
        </form>

        {isLoading ? <LoadingSkeleton rows={4} /> : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(data?.data || []).map((t: any) => (
              <div key={t.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="font-bold text-sm">{t.name}</div>
                <div className="text-xs text-slate-500 mt-1">{t.description || 'Sales team'}</div>
                <div className="mt-3 text-xs text-indigo-600 font-semibold">Manager: {t.manager_name || 'Unassigned'} • {t.member_count} members</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
