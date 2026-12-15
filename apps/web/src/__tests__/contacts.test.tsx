import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ContactsPage from '../app/contacts/page';
import ContactDetailPage from '../app/contacts/[id]/page';
import * as apiModule from '../lib/api';

vi.mock('next/navigation', () => ({
  usePathname: () => '/contacts',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({ id: 'contact-1' }),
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
    user: { id: 'u1', firstName: 'Admin', lastName: 'User', roleCode: 'crm_admin', roleName: 'CRM Administrator', organizationName: 'Acme' },
    dark: false,
    toggleTheme: vi.fn(),
    loginSession: vi.fn(),
    logoutSession: vi.fn(),
    toast: vi.fn(),
  }),
}));

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    qc,
    ...render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>),
  };
}

describe('Contacts Job Title vs Company Role UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('creates a contact with a Job Title and renders "No title set" when empty without overwriting company roles', async () => {
    const apiSpy = vi.spyOn(apiModule, 'apiFetch').mockImplementation(async (path, opts) => {
      if (path === '/contacts' && opts?.method === 'POST') {
        return { data: { id: 'new-1' } };
      }
      return {
        data: [
          {
            id: 'c1',
            first_name: 'Clara',
            last_name: 'Chen',
            email: 'clara@vanguard.io',
            job_title: 'VP of Engineering',
            phone: '+1-415-555-0101',
            companies: [{ companyId: 'co1', companyName: 'Meridian FinTech Group', relationshipRole: 'Board Advisor' }],
          },
          {
            id: 'c2',
            first_name: 'Alex',
            last_name: 'NoTitle',
            email: 'alex@example.com',
            job_title: null,
            phone: null,
            companies: [{ companyId: 'co1', companyName: 'Meridian FinTech Group', relationshipRole: 'Board Advisor' }],
          },
        ],
      };
    });

    renderWithQuery(<ContactsPage />);

    // Directory header renamed to Job Title
    expect(await screen.findByText('Job Title')).toBeTruthy();
    expect(screen.getByText('VP of Engineering')).toBeTruthy();
    expect(screen.getByText('No title set')).toBeTruthy();
    expect(screen.getAllByText('Meridian FinTech Group (Board Advisor)').length).toBe(2);

    // Create a contact WITH a job title
    fireEvent.click(screen.getByRole('button', { name: /New Contact/i }));
    fireEvent.change(screen.getByPlaceholderText('First Name *'), { target: { value: 'Jordan' } });
    fireEvent.change(screen.getByPlaceholderText('Last Name *'), { target: { value: 'Lee' } });
    fireEvent.change(screen.getByPlaceholderText('Job Title (e.g. VP Engineering)'), { target: { value: 'Chief Architect' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Contact' }));

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith(
        '/contacts',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"jobTitle":"Chief Architect"'),
        })
      );
    });
  });

  it('creates a contact without a Job Title cleanly', async () => {
    const apiSpy = vi.spyOn(apiModule, 'apiFetch').mockImplementation(async (path, opts) => {
      if (path === '/contacts' && opts?.method === 'POST') return { data: { id: 'new-2' } };
      return { data: [] };
    });

    renderWithQuery(<ContactsPage />);
    await screen.findByText('Job Title');

    fireEvent.click(screen.getByRole('button', { name: /New Contact/i }));
    fireEvent.change(screen.getByPlaceholderText('First Name *'), { target: { value: 'Sam' } });
    fireEvent.change(screen.getByPlaceholderText('Last Name *'), { target: { value: 'Taylor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Contact' }));

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith(
        '/contacts',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"jobTitle":""'),
        })
      );
    });
  });

  it('edits an existing contact Job Title via PATCH without altering company-specific roles', async () => {
    let currentTitle: string | null = null;
    const apiSpy = vi.spyOn(apiModule, 'apiFetch').mockImplementation(async (path, opts) => {
      if (path === '/contacts/contact-1' && opts?.method === 'PATCH') {
        const parsed = JSON.parse(String(opts.body));
        currentTitle = parsed.jobTitle;
        return { data: { id: 'contact-1', job_title: currentTitle } };
      }
      if (path === '/contacts/contact-1') {
        return {
          data: {
            id: 'contact-1',
            first_name: 'Alex',
            last_name: 'Rivera',
            job_title: currentTitle,
            email: 'alex@meridian.com',
            phone: '+1-212-555-0199',
          },
          companies: [
            { id: 'co-1', name: 'Meridian FinTech Group', relationship_role: 'Board Advisor', is_primary: false },
          ],
          opportunities: [],
        };
      }
      return { data: [{ id: 'co-1', name: 'Meridian FinTech Group' }] };
    });

    const { qc } = renderWithQuery(<ContactDetailPage />);
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    // Displays "No title set" and keeps company role intact
    expect(await screen.findByText('No title set')).toBeTruthy();
    expect(screen.getByText('(Board Advisor)')).toBeTruthy();
    expect(screen.getByText(/specific to each company relationship/i)).toBeTruthy();

    // Edit Job Title inline
    fireEvent.click(screen.getByRole('button', { name: 'Edit Job Title' }));
    fireEvent.change(screen.getByLabelText('Job Title'), { target: { value: 'Principal Advisor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Title' }));

    await waitFor(() => {
      expect(apiSpy).toHaveBeenCalledWith(
        '/contacts/contact-1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ jobTitle: 'Principal Advisor' }),
        })
      );
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['contact', 'contact-1'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['contacts'] });
    // Company-specific role remains unchanged
    expect(screen.getByText('(Board Advisor)')).toBeTruthy();
  });
});
