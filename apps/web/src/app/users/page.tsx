'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';

export default function UsersPage() {
  const { data, isLoading } = useQuery({ queryKey: ['users'], queryFn: () => apiFetch('/admin/users') });

  return (
    <AppShell title="User Management">
      {isLoading ? <LoadingSkeleton rows={5} /> : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-slate-500">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Login</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.data || []).map((u: any) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{u.first_name} {u.last_name}</div>
                    <div className="text-slate-400">{u.email}</div>
                  </td>
                  <td className="px-4 py-3">{u.title || '—'}</td>
                  <td className="px-4 py-3"><StatusBadge status={u.role_name} /></td>
                  <td className="px-4 py-3"><StatusBadge status={u.is_active ? 'active' : 'disabled'} /></td>
                  <td className="px-4 py-3 text-slate-500">{u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppShell>
  );
}
