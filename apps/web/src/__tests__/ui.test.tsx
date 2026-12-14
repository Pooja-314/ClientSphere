import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { KpiCard, StatusBadge, formatCurrency, EmptyState } from '../components/UiPrimitives';

describe('ClientSphere UI Primitives', () => {
  it('formats currency cleanly', () => {
    expect(formatCurrency(240000)).toBe('$240,000');
    expect(formatCurrency(0)).toBe('$0');
  });

  it('renders KPI card with label, value, and subtitle', () => {
    render(<KpiCard label="Open Pipeline" value="$420,000" sub="Weighted: $280,000" />);
    expect(screen.getByText('Open Pipeline')).toBeTruthy();
    expect(screen.getByText('$420,000')).toBeTruthy();
    expect(screen.getByText('Weighted: $280,000')).toBeTruthy();
  });

  it('renders StatusBadge formatting underscores cleanly', () => {
    render(<StatusBadge status="awaiting_approval" />);
    expect(screen.getByText('awaiting approval')).toBeTruthy();
  });

  it('renders EmptyState cleanly', () => {
    render(<EmptyState title="No records" description="Add a record to begin." />);
    expect(screen.getByText('No records')).toBeTruthy();
  });
});
