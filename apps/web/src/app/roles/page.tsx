'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';

export default function RolesPage() {
  const { data, isLoading } = useQuery({ queryKey: ['roles'], queryFn: () => apiFetch('/admin/roles') });

  return (
    <AppShell title="Roles & RBAC Permissions">
      {isLoading ? <LoadingSkeleton rows={5} /> : (
        <div className="space-y-4">
          {(data?.data || []).map((r: any) => (
            <div key={r.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div>
                <div className="text-sm font-bold">{r.name} <span className="font-mono text-xs text-indigo-600">({r.code})</span></div>
                <p className="text-xs text-slate-500">{r.description}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(r.permissions || []).map((p: string) => (
                  <span key={p} className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-mono">{p}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
