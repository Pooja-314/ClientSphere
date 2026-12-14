'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';

export default function AuditLogsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['audit-logs'], queryFn: () => apiFetch('/admin/audit-logs') });

  return (
    <AppShell title="Security & Compliance Audit Logs">
      {isLoading ? <LoadingSkeleton rows={6} /> : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/50 text-left text-slate-500">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Resource</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Correlation ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.data || []).map((log: any) => (
                <tr key={log.id}>
                  <td className="px-4 py-3 text-slate-500">{new Date(log.created_at).toLocaleString()}</td>
                  <td className="px-4 py-3 font-medium">{log.actor_email || 'System'} ({log.actor_role || 'sys'})</td>
                  <td className="px-4 py-3 font-mono text-indigo-600">{log.action}</td>
                  <td className="px-4 py-3">{log.resource_type}</td>
                  <td className="px-4 py-3"><StatusBadge status={log.status} /></td>
                  <td className="px-4 py-3 font-mono text-[10px] text-slate-400">{log.correlation_id || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppShell>
  );
}
