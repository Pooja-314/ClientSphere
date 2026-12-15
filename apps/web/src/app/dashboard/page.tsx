'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '@/components/AppShell';
import { KpiCard, LoadingSkeleton, StatusBadge, formatCurrency } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useApp } from '@/lib/providers';

const PIE_COLORS = ['#6366f1', '#10b981', '#0ea5e9', '#f59e0b', '#ec4899', '#8b5cf6'];

function activityDetailHref(activity: { id: string; activity_type?: string }) {
  switch (activity.activity_type) {
    case 'task':
      return `/tasks/${activity.id}`;
    case 'call':
      return `/calls/${activity.id}`;
    case 'email':
      return `/emails/${activity.id}`;
    case 'meeting':
      return `/calendar/${activity.id}`;
    default:
      return `/activities/${activity.id}`;
  }
}

function ActivityPanel({
  title,
  items,
  emptyText,
}: {
  title: string;
  items: any[];
  emptyText: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-bold">{title}</h2>
        <Link href="/activities" className="text-xs font-medium text-indigo-600 hover:underline">
          View all →
        </Link>
      </div>
      {!items || items.length === 0 ? (
        <p className="text-xs text-slate-400 py-6 text-center">{emptyText}</p>
      ) : (
        <div className="space-y-2.5">
          {items.map((a: any) => (
            <Link
              key={a.id}
              href={activityDetailHref(a)}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 dark:border-slate-800 px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{a.subject}</div>
                <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                  {a.activity_type}
                  {a.due_at ? ` · Due ${new Date(a.due_at).toLocaleDateString()}` : ''}
                  {a.assignee_name ? ` · ${a.assignee_name}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <StatusBadge status={a.priority} />
                <StatusBadge status={a.status} />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useApp();
  const isSupport = user?.roleCode === 'support_user';

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard', user?.roleCode],
    queryFn: () => apiFetch('/analytics/dashboard'),
    enabled: !isSupport,
  });

  if (isSupport) {
    return (
      <AppShell title="Support Operations Workspace">
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
            <span className="inline-flex items-center rounded-full bg-sky-100 dark:bg-sky-950/60 px-3 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300">
              Support Scope · Customer Operations
            </span>
            <h2 className="text-lg font-bold mt-3">Welcome, {user?.firstName}</h2>
            <p className="text-sm text-slate-500 mt-1">
              Executive revenue analytics are restricted to authorized sales and leadership roles. Use your customer operations shortcuts below.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5">
              <Link href="/contacts" className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 hover:border-indigo-400 transition">
                <div className="text-sm font-bold">Contacts Directory</div>
                <p className="text-xs text-slate-500 mt-1">View and update authorized customer contacts.</p>
              </Link>
              <Link href="/companies" className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 hover:border-indigo-400 transition">
                <div className="text-sm font-bold">Companies</div>
                <p className="text-xs text-slate-500 mt-1">Inspect customer accounts and linked contacts.</p>
              </Link>
              <Link href="/activities" className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 hover:border-indigo-400 transition">
                <div className="text-sm font-bold">Activities & Tasks</div>
                <p className="text-xs text-slate-500 mt-1">Manage follow-ups, calls, and customer tasks.</p>
              </Link>
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  const scope: 'organization' | 'team' | 'personal' | 'marketing' =
    data?.scope ||
    (user?.roleCode === 'crm_admin'
      ? 'organization'
      : user?.roleCode === 'sales_manager'
        ? 'team'
        : user?.roleCode === 'marketing_user'
          ? 'marketing'
          : 'personal');

  const pageTitle =
    scope === 'organization'
      ? 'Executive Revenue Dashboard'
      : scope === 'team'
        ? 'Team Sales Manager Dashboard'
        : scope === 'marketing'
          ? 'Marketing Lead Intelligence Dashboard'
          : 'My Sales Workspace';

  const scopeBadgeLabel =
    scope === 'organization'
      ? 'Organization-Wide Scope · CRM Administrator'
      : scope === 'team'
        ? 'Team Scope · Sales Manager'
        : scope === 'marketing'
          ? 'Marketing Scope · Lead Acquisition'
          : 'Personal Scope · Sales Representative';

  const k = data?.kpis;
  const orgSummary = data?.orgSummary;
  const upcomingActivities = data?.activities?.upcoming || [];
  const recentActivities = data?.activities?.recent || [];

  return (
    <AppShell title={pageTitle}>
      {isLoading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 p-6 text-sm text-rose-600">
          Failed to load dashboard metrics. Ensure API is running and your role has dashboard access.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Role Scope Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              data-testid="dashboard-scope-badge"
              className="inline-flex items-center rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300"
            >
              {scopeBadgeLabel}
            </span>
            <span className="text-xs text-slate-400">
              Data visibility is enforced server-side by role and tenant boundaries.
            </span>
          </div>

          {/* CRM Administrator Dashboard */}
          {scope === 'organization' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard label="Open Pipeline Value" value={formatCurrency(k.pipelineValue)} sub={`Weighted: ${formatCurrency(k.weightedPipeline)}`} accent="indigo" />
                <KpiCard label="Won Revenue (Actual)" value={formatCurrency(k.wonRevenue)} sub={`Win Rate: ${k.winRatePercent}%`} accent="emerald" />
                <KpiCard label="Forecasted Revenue (Est.)" value={formatCurrency(k.forecastedRevenue)} sub="Actual + Weighted × 0.92" accent="sky" />
                <KpiCard label="Sales Velocity / Day" value={formatCurrency(k.salesVelocityDaily)} sub={`Avg Deal: ${formatCurrency(k.averageDealSize)}`} accent="amber" />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
                <KpiCard label="Total Leads" value={k.totalLeads} sub={`${k.newLeads} new · ${k.qualifiedLeads} qual.`} accent="indigo" />
                <KpiCard label="Total Contacts" value={orgSummary?.totalContacts ?? 0} sub="Active records" accent="sky" />
                <KpiCard label="Total Companies" value={orgSummary?.totalCompanies ?? 0} sub="Accounts" accent="emerald" />
                <KpiCard label="Opportunities" value={k.totalOpportunities} sub={`${k.lostOpportunities} lost`} accent="indigo" />
                <KpiCard label="Active Users" value={orgSummary?.activeUsers ?? 0} sub={`${orgSummary?.totalTeams ?? 0} teams`} accent="amber" />
                <KpiCard label="Overdue Tasks" value={k.overdueTasks} sub={`${k.upcomingFollowups} follow-ups`} accent="rose" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                  <h2 className="text-sm font-bold mb-4">Pipeline Distribution by Stage</h2>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.charts.stageDistribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#33415522" />
                        <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => formatCurrency(v)} />
                        <Bar dataKey="total_value" name="Total Value" fill="#6366f1" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="weighted_value" name="Weighted Value" fill="#10b981" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                  <h2 className="text-sm font-bold mb-4">Revenue Trends (Actual vs Weighted Forecast)</h2>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.charts.revenueTrends}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#33415522" />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => formatCurrency(v)} />
                        <Bar dataKey="actual_revenue" name="Actual Won" fill="#10b981" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="weighted_forecast" name="Weighted Forecast" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                  <h2 className="text-sm font-bold mb-4">Lead Sources Breakdown</h2>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={data.charts.leadSources} dataKey="count" nameKey="source" cx="50%" cy="50%" outerRadius={90} label>
                          {data.charts.leadSources.map((_: any, i: number) => (
                            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                  <h2 className="text-sm font-bold mb-4">Organization Sales Performance</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                          <th className="py-2">Representative</th>
                          <th className="py-2">Won Deals</th>
                          <th className="py-2">Won Revenue</th>
                          <th className="py-2">Open Pipeline</th>
                          <th className="py-2">Weighted</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.charts.repPerformance.map((r: any) => (
                          <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                            <td className="py-2.5 font-semibold">{r.name}</td>
                            <td className="py-2.5">{r.won_deals}</td>
                            <td className="py-2.5 text-emerald-600 font-semibold">{formatCurrency(r.won_revenue)}</td>
                            <td className="py-2.5">{formatCurrency(r.open_pipeline)}</td>
                            <td className="py-2.5">{formatCurrency(r.weighted_pipeline)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Sales Manager Dashboard */}
          {scope === 'team' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard label="Team Open Pipeline" value={formatCurrency(k.pipelineValue)} sub={`Weighted: ${formatCurrency(k.weightedPipeline)}`} accent="indigo" />
                <KpiCard label="Team Won Revenue (Actual)" value={formatCurrency(k.wonRevenue)} sub={`Team Win Rate: ${k.winRatePercent}%`} accent="emerald" />
                <KpiCard label="Team Forecasted Revenue (Est.)" value={formatCurrency(k.forecastedRevenue)} sub="Actual + Weighted × 0.92" accent="sky" />
                <KpiCard label="Team Velocity / Day" value={formatCurrency(k.salesVelocityDaily)} sub={`Avg Deal: ${formatCurrency(k.averageDealSize)}`} accent="amber" />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                <KpiCard label="Team Leads" value={k.totalLeads} sub={`${k.newLeads} new`} accent="indigo" />
                <KpiCard label="Qualified Leads" value={k.qualifiedLeads} sub={`${k.conversionRate}% conv.`} accent="emerald" />
                <KpiCard label="Team Opportunities" value={k.totalOpportunities} sub={`${k.lostOpportunities} lost`} accent="sky" />
                <KpiCard label="Team Overdue Tasks" value={k.overdueTasks} accent="rose" />
                <KpiCard label="Upcoming Follow-ups" value={k.upcomingFollowups} accent="amber" />
                <KpiCard label="Upcoming Meetings" value={k.upcomingMeetings ?? 0} accent="sky" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                  <h2 className="text-sm font-bold mb-4">Team Opportunity Distribution</h2>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.charts.stageDistribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#33415522" />
                        <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => formatCurrency(v)} />
                        <Bar dataKey="total_value" name="Total Value" fill="#6366f1" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="weighted_value" name="Weighted Value" fill="#10b981" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                  <h2 className="text-sm font-bold mb-4">Team Member Performance</h2>
                  {data.charts.repPerformance.length === 0 ? (
                    <p className="text-xs text-slate-400 py-8 text-center">No team members assigned yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                            <th className="py-2">Team Member</th>
                            <th className="py-2">Won Deals</th>
                            <th className="py-2">Won Revenue</th>
                            <th className="py-2">Open Pipeline</th>
                            <th className="py-2">Weighted</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.charts.repPerformance.map((r: any) => (
                            <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                              <td className="py-2.5 font-semibold">{r.name}</td>
                              <td className="py-2.5">{r.won_deals}</td>
                              <td className="py-2.5 text-emerald-600 font-semibold">{formatCurrency(r.won_revenue)}</td>
                              <td className="py-2.5">{formatCurrency(r.open_pipeline)}</td>
                              <td className="py-2.5">{formatCurrency(r.weighted_pipeline)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <ActivityPanel
                  title="Team Upcoming Tasks & Follow-ups"
                  items={upcomingActivities}
                  emptyText="No upcoming team tasks or follow-ups."
                />
                <ActivityPanel
                  title="Recent Team Activities"
                  items={recentActivities}
                  emptyText="No recent team activities recorded."
                />
              </div>
            </>
          )}

          {/* Sales Representative Personal Dashboard */}
          {scope === 'personal' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard label="My Open Pipeline" value={formatCurrency(k.pipelineValue)} sub={`Weighted: ${formatCurrency(k.weightedPipeline)}`} accent="indigo" />
                <KpiCard label="My Won Revenue (Actual)" value={formatCurrency(k.wonRevenue)} sub={`My Win Rate: ${k.winRatePercent}%`} accent="emerald" />
                <KpiCard label="My Assigned Leads" value={k.totalLeads} sub={`${k.newLeads} new · ${k.qualifiedLeads} qualified`} accent="sky" />
                <KpiCard label="My Overdue Tasks" value={k.overdueTasks} sub={`${k.upcomingFollowups} follow-ups · ${k.upcomingMeetings ?? 0} meetings`} accent="rose" />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <KpiCard label="My Opportunities" value={k.totalOpportunities} sub={`${k.lostOpportunities} lost`} accent="indigo" />
                <KpiCard label="My Forecast (Est.)" value={formatCurrency(k.forecastedRevenue)} sub="Personal estimate" accent="sky" />
                <KpiCard label="My Avg Deal Size" value={formatCurrency(k.averageDealSize)} accent="emerald" />
                <KpiCard label="Lead Conversion" value={`${k.conversionRate}%`} accent="amber" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                  <h2 className="text-sm font-bold mb-4">My Pipeline by Stage</h2>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.charts.stageDistribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#33415522" />
                        <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: any) => formatCurrency(v)} />
                        <Bar dataKey="total_value" name="My Pipeline" fill="#6366f1" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="weighted_value" name="Weighted" fill="#10b981" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <ActivityPanel
                  title="My Upcoming Tasks & Meetings"
                  items={upcomingActivities}
                  emptyText="You have no pending tasks or upcoming meetings."
                />

                <ActivityPanel
                  title="My Recent Activities"
                  items={recentActivities}
                  emptyText="No recent personal activities yet."
                />

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                  <h2 className="text-sm font-bold mb-4">My Revenue Trends</h2>
                  {data.charts.revenueTrends.length === 0 ? (
                    <p className="text-xs text-slate-400 py-10 text-center">No opportunity revenue history yet.</p>
                  ) : (
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.charts.revenueTrends}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#33415522" />
                          <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip formatter={(v: any) => formatCurrency(v)} />
                          <Bar dataKey="actual_revenue" name="My Won Revenue" fill="#10b981" radius={[6, 6, 0, 0]} />
                          <Bar dataKey="weighted_forecast" name="My Weighted Forecast" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Marketing User Dashboard */}
          {scope === 'marketing' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard label="Total Leads" value={k.totalLeads} sub={`${k.newLeads} new`} accent="indigo" />
                <KpiCard label="Qualified Leads" value={k.qualifiedLeads} sub={`${k.conversionRate}% qualification rate`} accent="emerald" />
                <KpiCard label="My Overdue Tasks" value={k.overdueTasks} accent="rose" />
                <KpiCard label="Upcoming Follow-ups" value={k.upcomingFollowups} accent="amber" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
                  <h2 className="text-sm font-bold mb-4">Lead Sources Breakdown</h2>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={data.charts.leadSources} dataKey="count" nameKey="source" cx="50%" cy="50%" outerRadius={90} label>
                          {data.charts.leadSources.map((_: any, i: number) => (
                            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <ActivityPanel
                  title="My Upcoming Marketing Activities"
                  items={upcomingActivities}
                  emptyText="No upcoming activities scheduled."
                />
              </div>
            </>
          )}

          <p className="text-[11px] text-slate-400">
            Formula note: {data.assumptions.salesVelocityFormula} | {data.assumptions.disclaimer}
          </p>
        </div>
      )}
    </AppShell>
  );
}
