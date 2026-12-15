'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { ArrowLeft, CheckCircle2, Pencil } from 'lucide-react';

export function ActivityDetailView({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { toast } = useApp();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    subject: '',
    description: '',
    status: 'pending',
    priority: 'medium',
    dueAt: '',
    callDirection: 'outbound',
    phoneNumber: '',
    durationSeconds: '0',
    callOutcome: '',
    toEmail: '',
    emailBody: '',
    emailStatus: 'draft',
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['activity', id],
    queryFn: () => apiFetch(`/activities/${id}`),
    enabled: Boolean(id),
  });

  const a = data?.data;

  const startEdit = () => {
    if (!a) return;
    setForm({
      subject: a.subject || '',
      description: a.description || '',
      status: a.status || 'pending',
      priority: a.priority || 'medium',
      dueAt: a.due_at ? new Date(a.due_at).toISOString().slice(0, 16) : '',
      callDirection: a.call_direction || 'outbound',
      phoneNumber: a.phone_number || '',
      durationSeconds: String(a.duration_seconds ?? 0),
      callOutcome: a.call_outcome || '',
      toEmail: a.to_email || '',
      emailBody: a.email_body || '',
      emailStatus: a.email_status || 'draft',
    });
    setEditing(true);
  };

  const updateMut = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {
        subject: form.subject.trim(),
        description: form.description || null,
        status: form.status,
        priority: form.priority,
        dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
      };
      if (a?.activity_type === 'call') {
        payload.callMeta = {
          direction: form.callDirection,
          phoneNumber: form.phoneNumber || null,
          durationSeconds: Math.max(0, Number(form.durationSeconds || 0)),
          outcome: form.callOutcome || null,
        };
      } else if (a?.activity_type === 'email' && form.toEmail) {
        payload.emailMeta = {
          toEmail: form.toEmail,
          bodyText: form.emailBody || '',
          deliveryStatus: form.emailStatus,
        };
      }
      return apiFetch(`/activities/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    },
    onSuccess: () => {
      toast('Activity updated', 'success');
      setEditing(false);
      qc.invalidateQueries({ queryKey: ['activity', id] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  const statusMut = useMutation({
    mutationFn: (status: string) =>
      apiFetch(`/activities/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => {
      toast('Activity status updated', 'success');
      qc.invalidateQueries({ queryKey: ['activity', id] });
      qc.invalidateQueries({ queryKey: ['activities'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });

  return (
    <AppShell title={a ? `${a.activity_type.toUpperCase()}: ${a.subject}` : 'Activity Details'}>
      <div className="space-y-4">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to {backLabel}
        </Link>

        {isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : error || !a ? (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 p-6 text-xs text-rose-600">
            Activity not found or you do not have access.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 text-[10px] font-bold uppercase">
                      {a.activity_type}
                    </span>
                    <StatusBadge status={a.priority} />
                    <StatusBadge status={a.status} />
                  </div>
                  <h2 className="text-xl font-bold">{a.subject}</h2>
                </div>
                <div className="flex items-center gap-2">
                  {a.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={() => statusMut.mutate('completed')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Mark Completed
                    </button>
                  )}
                  {!editing && (
                    <button
                      type="button"
                      onClick={startEdit}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                  )}
                </div>
              </div>

              {editing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    updateMut.mutate();
                  }}
                  className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="md:col-span-2">
                      <label className="block font-semibold mb-1" htmlFor="act-subject">Subject *</label>
                      <input id="act-subject" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="act-status">Status</label>
                      <select id="act-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                        <option value="pending">Pending</option>
                        <option value="in_progress">In Progress</option>
                        <option value="completed">Completed</option>
                        <option value="overdue">Overdue</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="act-priority">Priority</label>
                      <select id="act-priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block font-semibold mb-1" htmlFor="act-due">Due / Scheduled Date</label>
                      <input id="act-due" type="datetime-local" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block font-semibold mb-1" htmlFor="act-desc">Description / Notes</label>
                      <textarea id="act-desc" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent p-3" />
                    </div>

                    {a.activity_type === 'call' && (
                      <>
                        <div>
                          <label className="block font-semibold mb-1" htmlFor="call-phone">Phone Number</label>
                          <input id="call-phone" value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1" htmlFor="call-dur">Duration (Seconds)</label>
                          <input id="call-dur" type="number" min={0} value={form.durationSeconds} onChange={(e) => setForm({ ...form, durationSeconds: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block font-semibold mb-1" htmlFor="call-outcome">Call Outcome</label>
                          <input id="call-outcome" value={form.callOutcome} onChange={(e) => setForm({ ...form, callOutcome: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                        </div>
                      </>
                    )}

                    {a.activity_type === 'email' && (
                      <>
                        <div>
                          <label className="block font-semibold mb-1" htmlFor="email-to">Recipient Email</label>
                          <input id="email-to" type="email" value={form.toEmail} onChange={(e) => setForm({ ...form, toEmail: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1" htmlFor="email-status">Delivery Status</label>
                          <select id="email-status" value={form.emailStatus} onChange={(e) => setForm({ ...form, emailStatus: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                            <option value="draft">Draft</option>
                            <option value="approved">Approved</option>
                            <option value="queued">Queued</option>
                            <option value="sent">Sent</option>
                            <option value="received">Received</option>
                          </select>
                        </div>
                        <div className="md:col-span-2">
                          <label className="block font-semibold mb-1" htmlFor="email-body">Email Body</label>
                          <textarea id="email-body" rows={4} value={form.emailBody} onChange={(e) => setForm({ ...form, emailBody: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent p-3" />
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditing(false)} className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold">Cancel</button>
                    <button type="submit" disabled={updateMut.isPending} className="rounded-xl bg-indigo-600 text-white px-4 py-2 font-semibold">Save Changes</button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    <span className="text-slate-400 block mb-1">Description / Notes</span>
                    <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{a.description || 'No description provided.'}</p>
                  </div>

                  {a.activity_type === 'call' && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4">
                      <div><span className="text-slate-400 block">Direction</span><span className="font-semibold capitalize">{a.call_direction || 'outbound'}</span></div>
                      <div><span className="text-slate-400 block">Phone</span><span className="font-semibold">{a.phone_number || '—'}</span></div>
                      <div><span className="text-slate-400 block">Duration</span><span className="font-semibold">{a.duration_seconds ?? 0}s</span></div>
                      <div><span className="text-slate-400 block">Outcome</span><span className="font-semibold">{a.call_outcome || '—'}</span></div>
                    </div>
                  )}

                  {a.activity_type === 'email' && (
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4 space-y-2">
                      <div className="flex flex-wrap gap-4">
                        <span><strong className="text-slate-400">To:</strong> {a.to_email || '—'}</span>
                        <span><strong className="text-slate-400">Status:</strong> {a.email_status || 'draft'}</span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{a.email_body || 'No email body recorded.'}</p>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-2">
                    {['pending', 'in_progress', 'completed', 'cancelled'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => statusMut.mutate(st)}
                        className={`rounded-lg px-3 py-1 capitalize border ${
                          a.status === st ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {st.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Metadata & Relationships Sidebar */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs">
              <h3 className="text-sm font-bold">Details & Associations</h3>
              <div><span className="text-slate-400 block">Assignee</span><span className="font-semibold">{a.assignee_first_name ? `${a.assignee_first_name} ${a.assignee_last_name}` : 'Unassigned'}</span></div>
              <div><span className="text-slate-400 block">Due / Scheduled</span><span className="font-medium">{a.due_at ? new Date(a.due_at).toLocaleString() : 'Not scheduled'}</span></div>
              <div><span className="text-slate-400 block">Completed / Logged</span><span className="font-medium">{a.completed_at ? new Date(a.completed_at).toLocaleString() : 'Not completed'}</span></div>
              <div>
                <span className="text-slate-400 block">Associated Contact</span>
                {a.contact_id ? <Link href={`/contacts/${a.contact_id}`} className="font-semibold text-indigo-600 hover:underline">{a.contact_first_name} {a.contact_last_name}</Link> : <span className="text-slate-400">None</span>}
              </div>
              <div>
                <span className="text-slate-400 block">Associated Company</span>
                {a.company_id ? <Link href={`/companies/${a.company_id}`} className="font-semibold text-indigo-600 hover:underline">{a.company_name}</Link> : <span className="text-slate-400">None</span>}
              </div>
              <div>
                <span className="text-slate-400 block">Associated Opportunity</span>
                {a.opportunity_id ? <Link href={`/opportunities/${a.opportunity_id}`} className="font-semibold text-indigo-600 hover:underline">{a.opportunity_name}</Link> : <span className="text-slate-400">None</span>}
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 space-y-1">
                <div>Created: {new Date(a.created_at).toLocaleString()}</div>
                <div>Updated: {new Date(a.updated_at).toLocaleString()}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
