import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import OpportunityDetailPage from '../app/opportunities/[id]/page';
import DashboardPage from '../app/dashboard/page';
import { ActivityDetailView } from '../components/ActivityDetailView';
import * as apiModule from '../lib/api';

const mockUserState = {
  user: {
    id: 'u1',
    firstName: 'Admin',
    lastName: 'User',
    roleCode: 'crm_admin',
    roleName: 'CRM Administrator',
    organizationName: 'Acme Enterprise',
  },
};

vi.mock('next/navigation', () => ({
  usePathname: () => '/opportunities/opp-1',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({ id: 'opp-1' }),
}));

vi.mock('@/components/AppShell', () => ({
  AppShell: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

vi.mock('@/lib/providers', () => ({
  useApp: () => ({
    user: mockUserState.user,
    dark: false,
    toggleTheme: vi.fn(),
    loginSession: vi.fn(),
    logoutSession: vi.fn(),
    toast: vi.fn(),
  }),
}));

vi.mock('recharts', () => {
  const Mock = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Mock,
    BarChart: Mock,
    Bar: Mock,
    XAxis: Mock,
    YAxis: Mock,
    CartesianGrid: Mock,
    Tooltip: Mock,
    PieChart: Mock,
    Pie: Mock,
    Cell: Mock,
  };
});

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    qc,
    ...render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>),
  };
}

describe('Phase 1–3 Frontend Regression Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockUserState.user = {
      id: 'u1',
      firstName: 'Admin',
      lastName: 'User',
      roleCode: 'crm_admin',
      roleName: 'CRM Administrator',
      organizationName: 'Acme Enterprise',
    };
  });

  it('edits an opportunity amount, probability, and close date via PATCH /opportunities/:id', async () => {
    const apiSpy = vi.spyOn(apiModule, 'apiFetch').mockImplementation(async (path, opts) => {
      if (path === '/opportunities/opp-1' && opts?.method === 'PATCH') {
        return { data: { id: 'opp-1', amount: 350000, probability: 85 } };
      }
      if (path === '/opportunities/opp-1') {
        return {
          data: {
            id: 'opp-1',
            name: 'Enterprise Platform Rollout',
            amount: 250000,
            probability: 60,
            status: 'open',
            pipeline_id: 'pipe-1',
            stage_id: 'st-1',
            stage_name: 'Proposal',
            forecast_category: 'best_case',
            expected_close_date: '2027-04-01T00:00:00.000Z',
            company_id: 'co-1',
            company_name: 'Meridian FinTech',
            primary_contact_id: 'ct-1',
            contact_first_name: 'Clara',
            contact_last_name: 'Chen',
            competitor_info: 'LegacyCRM',
            description: 'Initial rollout',
            version: 2,
          },
          teamMembers: [],
          stageHistory: [],
        };
      }
      if (path === '/opportunities/pipelines') {
        return {
          data: [{ id: 'pipe-1', name: 'Enterprise Sales', stages: [{ id: 'st-1', name: 'Proposal' }, { id: 'st-2', name: 'Negotiation' }] }],
        };
      }
      if (path === '/companies' || path === '/contacts') {
        return { data: [] };
      }
      if (path.startsWith('/ai/opportunities/')) {
        return { summary: 'Healthy deal', riskIndicators: [], suggestedNextActions: [] };
      }
      return { data: [] };
    });

    renderWithQuery(<OpportunityDetailPage />);

    expect(await screen.findByText('Enterprise Platform Rollout')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Opportunity' }));

    const amountInput = screen.getByLabelText(/Deal Amount/i);
    const probInput = screen.getByLabelText(/Probability/i);
    const closeDateInput = screen.getByLabelText(/Expected Close Date/i);

    fireEvent.change(amountInput, { target: { value: '350000' } });
    fireEvent.change(probInput, { target: { value: '85' } });
    fireEvent.change(closeDateInput, { target: { value: '2027-05-20' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      const patchCall = apiSpy.mock.calls.find(
        ([path, opts]) => path === '/opportunities/opp-1' && opts?.method === 'PATCH'
      );
      expect(patchCall).toBeTruthy();
      const body = JSON.parse(patchCall![1]!.body as string);
      expect(body.amount).toBe(350000);
      expect(body.probability).toBe(85);
      expect(body.expectedCloseDate).toBe('2027-05-20');
      expect(body.version).toBe(2);
    });
  });

  it('opens and edits an activity detail record via ActivityDetailView', async () => {
    const apiSpy = vi.spyOn(apiModule, 'apiFetch').mockImplementation(async (path, opts) => {
      if (path === '/activities/opp-1' && opts?.method === 'PATCH') {
        return { data: { id: 'opp-1', subject: 'Updated Call Subject', status: 'completed' } };
      }
      if (path === '/activities/opp-1') {
        return {
          data: {
            id: 'opp-1',
            activity_type: 'call',
            subject: 'Discovery Call',
            description: 'Initial technical call',
            status: 'pending',
            priority: 'high',
            due_at: '2027-04-10T10:00:00.000Z',
            completed_at: null,
            created_at: '2026-12-01T10:00:00.000Z',
            updated_at: '2026-12-02T10:00:00.000Z',
            assignee_first_name: 'Elena',
            assignee_last_name: 'Vance',
            contact_id: 'ct-1',
            contact_first_name: 'Clara',
            contact_last_name: 'Chen',
            company_id: 'co-1',
            company_name: 'Meridian FinTech',
            opportunity_id: 'opp-99',
            opportunity_name: 'Meridian Expansion',
            call_direction: 'outbound',
            duration_seconds: 600,
            call_outcome: 'connected',
          },
        };
      }
      return { data: [] };
    });

    renderWithQuery(<ActivityDetailView backHref="/calls" backLabel="Calls" />);

    expect(await screen.findByText('Discovery Call')).toBeTruthy();
    expect(screen.getByText('Clara Chen')).toBeTruthy();
    expect(screen.getByText('Meridian FinTech')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const subjectInput = screen.getByLabelText(/Subject/i);
    fireEvent.change(subjectInput, { target: { value: 'Updated Call Subject' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      const patchCall = apiSpy.mock.calls.find(
        ([path, opts]) => path === '/activities/opp-1' && opts?.method === 'PATCH'
      );
      expect(patchCall).toBeTruthy();
      const body = JSON.parse(patchCall![1]!.body as string);
      expect(body.subject).toBe('Updated Call Subject');
    });
  });

  it('renders distinct role-based dashboards for CRM Administrator vs Sales Representative', async () => {
    vi.spyOn(apiModule, 'apiFetch').mockImplementation(async () => ({
      scope: 'organization',
      roleCode: 'crm_admin',
      orgSummary: { totalContacts: 24, totalCompanies: 10, activeUsers: 7, totalTeams: 2 },
      kpis: {
        totalLeads: 15,
        newLeads: 4,
        qualifiedLeads: 6,
        conversionRate: 40,
        totalOpportunities: 8,
        pipelineValue: 900000,
        weightedPipeline: 550000,
        wonRevenue: 300000,
        lostOpportunities: 1,
        averageDealSize: 112500,
        winRatePercent: 75,
        salesVelocityDaily: 5200,
        forecastedRevenue: 806000,
        overdueTasks: 2,
        upcomingFollowups: 3,
        upcomingMeetings: 1,
      },
      charts: {
        stageDistribution: [],
        leadSources: [],
        repPerformance: [{ id: 'r1', name: 'Elena Vance', won_deals: 2, won_revenue: 300000, open_pipeline: 500000, weighted_pipeline: 300000 }],
        revenueTrends: [],
      },
      activities: { upcoming: [], recent: [] },
      assumptions: { salesVelocityFormula: 'F', disclaimer: 'Est.' },
    }));

    const { unmount } = renderWithQuery(<DashboardPage />);
    expect(await screen.findByText('Organization Sales Performance')).toBeTruthy();
    expect(screen.getByText('Executive Revenue Dashboard')).toBeTruthy();
    expect(screen.getByText('Total Contacts')).toBeTruthy();
    expect(screen.getByText('Elena Vance')).toBeTruthy();
    unmount();

    // Now switch to Sales Representative
    mockUserState.user = {
      id: 'u-rep1',
      firstName: 'Elena',
      lastName: 'Vance',
      roleCode: 'sales_rep',
      roleName: 'Sales Representative',
      organizationName: 'Acme Enterprise',
    };

    vi.spyOn(apiModule, 'apiFetch').mockImplementation(async () => ({
      scope: 'personal',
      roleCode: 'sales_rep',
      orgSummary: null,
      kpis: {
        totalLeads: 4,
        newLeads: 1,
        qualifiedLeads: 2,
        conversionRate: 50,
        totalOpportunities: 2,
        pipelineValue: 180000,
        weightedPipeline: 110000,
        wonRevenue: 90000,
        lostOpportunities: 0,
        averageDealSize: 90000,
        winRatePercent: 100,
        salesVelocityDaily: 1200,
        forecastedRevenue: 191200,
        overdueTasks: 1,
        upcomingFollowups: 2,
        upcomingMeetings: 1,
      },
      charts: {
        stageDistribution: [],
        leadSources: [],
        repPerformance: [],
        revenueTrends: [],
      },
      activities: {
        upcoming: [{ id: 'a1', activity_type: 'task', subject: 'Send proposal to Meridian', status: 'pending', priority: 'high', due_at: '2027-04-01T10:00:00.000Z' }],
        recent: [],
      },
      assumptions: { salesVelocityFormula: 'F', disclaimer: 'Est.' },
    }));

    renderWithQuery(<DashboardPage />);
    expect(await screen.findByText('My Open Pipeline')).toBeTruthy();
    expect(screen.getByText('My Sales Workspace')).toBeTruthy();
    expect(screen.getByText('Send proposal to Meridian')).toBeTruthy();
    expect(screen.queryByText('Organization Sales Performance')).toBeNull();
  });
});
