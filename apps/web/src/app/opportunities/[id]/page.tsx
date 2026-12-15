'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { LoadingSkeleton, StatusBadge, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';
import { Pencil, Sparkles, Users } from 'lucide-react';

export default function OpportunityDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { toast } = useApp();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    name: '',
    amount: '0',
    probability: '20',
    expectedCloseDate: '',
    stageId: '',
    forecastCategory: 'pipeline',
    companyId: '',
    primaryContactId: '',
    competitorInfo: '',
    description: '',
  });
  const [formError, setFormError] = useState('');

  const { data, isLoading } = useQuery({ queryKey: ['opportunity', id], queryFn: () => apiFetch(`/opportunities/${id}`) });
  const { data: aiIntel } = useQuery({ queryKey: ['opp-intel', id], queryFn: () => apiFetch(`/ai/opportunities/${id}/intelligence`), enabled: Boolean(id) });
  const { data: pipelinesData } = useQuery({ queryKey: ['pipelines'], queryFn: () => apiFetch('/opportunities/pipelines'), enabled: editing });
  const { data: companiesData } = useQuery({ queryKey: ['companies'], queryFn: () => apiFetch('/companies'), enabled: editing });
  const { data: contactsData } = useQuery({ queryKey: ['contacts', ''], queryFn: () => apiFetch('/contacts?limit=100'), enabled: editing });

  const o = data?.data;

  const startEdit = () => {
    if (!o) return;
    setFormError('');
    setForm({
      name: o.name || '',
      amount: String(o.amount ?? 0),
      probability: String(o.probability ?? 0),
      expectedCloseDate: o.expected_close_date ? String(o.expected_close_date).slice(0, 10) : '',
      stageId: o.stage_id || '',
      forecastCategory: o.forecast_category || 'pipeline',
      companyId: o.company_id || '',
      primaryContactId: o.primary_contact_id || '',
      competitorInfo: o.competitor_info || '',
      description: o.description || '',
    });
    setEditing(true);
  };

  const updateMut = useMutation({
    mutationFn: () => {
      const amount = Number(form.amount);
      const probability = Number(form.probability);
      if (Number.isNaN(amount) || amount < 0) throw new Error('Deal amount must be 0 or greater.');
      if (Number.isNaN(probability) || probability < 0 || probability > 100) throw new Error('Probability must be between 0 and 100.');
      if (form.expectedCloseDate && !/^\d{4}-\d{2}-\d{2}$/.test(form.expectedCloseDate)) {
        throw new Error('Expected close date must use YYYY-MM-DD format.');
      }
      return apiFetch(`/opportunities/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          amount,
          probability: Math.round(probability),
          expectedCloseDate: form.expectedCloseDate || null,
          stageId: form.stageId || undefined,
          forecastCategory: form.forecastCategory,
          companyId: form.companyId || null,
          primaryContactId: form.primaryContactId || null,
          competitorInfo: form.competitorInfo || null,
          description: form.description || null,
          version: o?.version,
        }),
      });
    },
    onSuccess: () => {
      toast('Opportunity updated', 'success');
      setEditing(false);
      qc.invalidateQueries({ queryKey: ['opportunity', id] });
      qc.invalidateQueries({ queryKey: ['opp-intel', id] });
      qc.invalidateQueries({ queryKey: ['opportunities'] });
      qc.invalidateQueries({ queryKey: ['kanban'] });
      qc.invalidateQueries({ queryKey: ['forecast'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e: Error) => {
      setFormError(e.message);
      toast(e.message, 'error');
    },
  });

  const currentPipeline = (pipelinesData?.data || []).find((p: any) => p.id === o?.pipeline_id);
  const pipelineStages = currentPipeline?.stages || [];

  return (
    <AppShell title={o ? `Opportunity: ${o.name}` : 'Opportunity Details'}>
      {isLoading || !o ? <LoadingSkeleton rows={6} /> : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">{o.name}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {o.company_id ? (
                      <Link href={`/companies/${o.company_id}`} className="text-indigo-600 hover:underline font-medium">{o.company_name || 'Account'}</Link>
                    ) : (
                      <span>No company linked</span>
                    )}
                    {' • '}
                    {o.pipeline_name}
                    {o.primary_contact_id && (
                      <>
                        {' • Contact: '}
                        <Link href={`/contacts/${o.primary_contact_id}`} className="text-indigo-600 hover:underline font-medium">
                          {o.contact_first_name} {o.contact_last_name}
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={o.status} />
                  {!editing && (
                    <button
                      type="button"
                      onClick={startEdit}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit Opportunity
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
                  className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4 text-xs"
                >
                  {formError && (
                    <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3 py-2 text-rose-700 dark:text-rose-300">
                      {formError}
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="md:col-span-2">
                      <label className="block font-semibold mb-1" htmlFor="opp-name">Opportunity Name *</label>
                      <input id="opp-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="opp-amount">Deal Amount ($)</label>
                      <input id="opp-amount" type="number" min={0} step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="opp-prob">Probability (%)</label>
                      <input id="opp-prob" type="number" min={0} max={100} required value={form.probability} onChange={(e) => setForm({ ...form, probability: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="opp-close">Expected Close Date</label>
                      <input id="opp-close" type="date" value={form.expectedCloseDate} onChange={(e) => setForm({ ...form, expectedCloseDate: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="opp-stage">Pipeline Stage</label>
                      <select id="opp-stage" value={form.stageId} onChange={(e) => setForm({ ...form, stageId: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                        {pipelineStages.map((s: any) => (
                          <option key={s.id} value={s.id}>{s.name} ({s.default_probability}%)</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="opp-forecast">Forecast Category</label>
                      <select id="opp-forecast" value={form.forecastCategory} onChange={(e) => setForm({ ...form, forecastCategory: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                        <option value="omitted">Omitted</option>
                        <option value="pipeline">Pipeline</option>
                        <option value="best_case">Best Case</option>
                        <option value="commit">Commit</option>
                        <option value="closed">Closed</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="opp-company">Associated Company</label>
                      <select id="opp-company" value={form.companyId} onChange={(e) => setForm({ ...form, companyId: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                        <option value="">None</option>
                        {(companiesData?.data || []).map((co: any) => (
                          <option key={co.id} value={co.id}>{co.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="opp-contact">Primary Contact</label>
                      <select id="opp-contact" value={form.primaryContactId} onChange={(e) => setForm({ ...form, primaryContactId: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                        <option value="">None</option>
                        {(contactsData?.data || []).map((ct: any) => (
                          <option key={ct.id} value={ct.id}>{ct.first_name} {ct.last_name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1" htmlFor="opp-competitor">Competitor Info</label>
                      <input id="opp-competitor" value={form.competitorInfo} onChange={(e) => setForm({ ...form, competitorInfo: e.target.value })} placeholder="Key competitors" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2" />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block font-semibold mb-1" htmlFor="opp-desc">Description</label>
                      <textarea id="opp-desc" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Deal scope, buying criteria, and notes..." className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent p-3" />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditing(false)} className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold">Cancel</button>
                    <button type="submit" disabled={updateMut.isPending} className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 font-semibold">
                      {updateMut.isPending ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div><span className="text-slate-400 block">Deal Amount</span><span className="font-bold text-base">{formatCurrency(o.amount)}</span></div>
                    <div><span className="text-slate-400 block">Weighted Value</span><span className="font-bold text-emerald-600">{formatCurrency(Number(o.amount) * Number(o.probability) / 100)}</span></div>
                    <div><span className="text-slate-400 block">Stage</span><span className="font-semibold">{o.stage_name} ({o.probability}%)</span></div>
                    <div><span className="text-slate-400 block">Expected Close</span><span className="font-semibold">{o.expected_close_date ? String(o.expected_close_date).slice(0, 10) : 'Not set'}</span></div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div>
                      <span className="text-slate-400 block">Forecast Category</span>
                      <span className="font-semibold capitalize">{(o.forecast_category || 'pipeline').replace(/_/g, ' ')}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Competitors</span>
                      <span className="font-medium">{o.competitor_info || 'None documented'}</span>
                    </div>
                    <div className="md:col-span-2">
                      <span className="text-slate-400 block">Description</span>
                      <p className="mt-0.5 text-slate-600 dark:text-slate-300">{o.description || 'No description added yet.'}</p>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Opportunity Team Members */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <h3 className="text-sm font-bold flex items-center gap-2"><Users className="w-4 h-4 text-indigo-500" /> Collaborating Opportunity Team ({data.teamMembers.length})</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {data.teamMembers.map((m: any) => (
                  <div key={m.id} className="rounded-xl bg-slate-50 dark:bg-slate-800 p-3 text-xs flex justify-between items-center">
                    <div>
                      <div className="font-semibold">{m.first_name} {m.last_name}</div>
                      <div className="text-slate-400 capitalize">{m.member_role.replace(/_/g, ' ')}</div>
                    </div>
                    <span className="rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 font-bold">{m.split_percent}% split</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Stage Transition Audit History */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <h3 className="text-sm font-bold">Stage Transition History</h3>
              <div className="space-y-2 text-xs">
                {data.stageHistory.map((h: any) => (
                  <div key={h.id} className="border-l-2 border-indigo-500 pl-3 py-1">
                    <div className="font-semibold">{h.from_stage_name ? `${h.from_stage_name} → ` : ''}{h.to_stage_name}</div>
                    <div className="text-slate-400">{h.notes || 'Stage updated'} • {new Date(h.created_at).toLocaleString()}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* AI Opportunity Intelligence */}
          <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-gradient-to-b from-indigo-50/70 to-white dark:from-indigo-950/30 dark:to-slate-900 p-5 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
              <Sparkles className="w-4 h-4" /> AI Opportunity Intelligence
            </h3>
            {aiIntel?.data && (
              <div className="space-y-4 text-xs">
                <p className="leading-relaxed">{aiIntel.data.dealSummary}</p>
                <div>
                  <div className="font-bold text-rose-600 mb-1">Risk Indicators</div>
                  <ul className="list-disc pl-4 space-y-1">{aiIntel.data.riskIndicators.map((r: string, i: number) => <li key={i}>{r}</li>)}</ul>
                </div>
                {aiIntel.data.missingInformation.length > 0 && (
                  <div>
                    <div className="font-bold text-amber-600 mb-1">Missing Information</div>
                    <ul className="list-disc pl-4 space-y-1">{aiIntel.data.missingInformation.map((m: string, i: number) => <li key={i}>{m}</li>)}</ul>
                  </div>
                )}
                <div>
                  <div className="font-bold text-emerald-600 mb-1">Suggested Next Actions (AI Recommendation)</div>
                  <ul className="list-disc pl-4 space-y-1">{aiIntel.data.suggestedNextActions.map((a: string, i: number) => <li key={i}>{a}</li>)}</ul>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
