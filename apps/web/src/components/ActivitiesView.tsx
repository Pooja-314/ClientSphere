'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { CheckCircle2, Plus } from 'lucide-react';

export function ActivitiesView({ title, defaultType }: { title: string; defaultType?: string }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    activityType: defaultType || 'task',
    subject: '',
    priority: 'medium',
    dueAt: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['activities', defaultType || 'all'],
    queryFn: () => apiFetch(`/activities${defaultType ? `?type=${defaultType}` : ''}`),
  });

  const createMut = useMutation({
    mutationFn: () => apiFetch('/activities', { method: 'POST', body: JSON.stringify({ ...form, dueAt: new Date(form.dueAt).toISOString() }) }),
    onSuccess: () => {
      toast('Activity created', 'success');
      setShowCreate(false);
      setForm({ ...form, subject: '' });
      qc.invalidateQueries({ queryKey: ['activities'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const completeMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/activities/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) }),
    onSuccess: () => {
      toast('Marked completed', 'success');
      qc.invalidateQueries({ queryKey: ['activities'] });
    },
  });

  return (
    <AppShell title={title}>
      <div className="space-y-4">
        <div className="flex justify-end">
          <button onClick={() => setShowCreate((s) => !s)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">
            <Plus className="w-4 h-4" /> Log {defaultType || 'Activity'}
          </button>
        </div>

        {showCreate && (
          <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-5 gap-3">
            <select value={form.activityType} onChange={(e) => setForm({ ...form, activityType: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs">
              <option value="task">Task</option>
              <option value="followup">Follow-up</option>
              <option value="call">Call</option>
              <option value="email">Email</option>
              <option value="meeting">Meeting</option>
            </select>
            <input required placeholder="Subject *" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="md:col-span-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs" />
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs">
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
            <button type="submit" className="rounded-xl bg-indigo-600 text-white px-4 py-2 text-xs font-semibold">Save</button>
          </form>
        )}

        {isLoading ? <LoadingSkeleton rows={5} /> : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-slate-500">
                <tr>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Due / Logged</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.data || []).map((a: any) => (
                  <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 uppercase font-bold text-[10px] text-indigo-600">{a.activity_type}</td>
                    <td className="px-4 py-3 font-medium">
                      <Link
                        href={
                          defaultType === 'task'
                            ? `/tasks/${a.id}`
                            : defaultType === 'call'
                            ? `/calls/${a.id}`
                            : defaultType === 'email'
                            ? `/emails/${a.id}`
                            : defaultType === 'meeting'
                            ? `/calendar/${a.id}`
                            : `/activities/${a.id}`
                        }
                        className="text-indigo-600 hover:underline font-semibold"
                      >
                        {a.subject}
                      </Link>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={a.priority} /></td>
                    <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                    <td className="px-4 py-3 text-slate-500">{a.due_at ? new Date(a.due_at).toLocaleDateString() : '—'}</td>
                    <td className="px-4 py-3">
                      {a.status !== 'completed' && (
                        <button onClick={() => completeMut.mutate(a.id)} className="inline-flex items-center gap-1 text-emerald-600 font-semibold hover:underline">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Complete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
