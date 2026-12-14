'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';

export default function SettingsPage() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const { data } = useQuery({ queryKey: ['org-settings'], queryFn: () => apiFetch('/admin/settings') });
  const [name, setName] = useState('');
  const [retention, setRetention] = useState('365');

  useEffect(() => {
    if (data?.data) {
      setName(data.data.name || '');
      setRetention(String(data.data.data_retention_days || 365));
    }
  }, [data]);

  const saveMut = useMutation({
    mutationFn: () => apiFetch('/admin/settings', { method: 'PATCH', body: JSON.stringify({ name, dataRetentionDays: Number(retention) }) }),
    onSuccess: () => {
      toast('Organization settings updated', 'success');
      qc.invalidateQueries({ queryKey: ['org-settings'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title="System & Tenant Governance Settings">
      <form onSubmit={(e) => { e.preventDefault(); saveMut.mutate(); }} className="max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <label className="block text-xs font-semibold mb-1">Organization Name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Data Retention Window (Days)</label>
          <input type="number" min={30} max={3650} value={retention} onChange={(e) => setRetention(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
        </div>
        <button type="submit" className="rounded-xl bg-indigo-600 text-white px-5 py-2 text-xs font-semibold">Save Settings</button>
      </form>
    </AppShell>
  );
}
