export function normalizeEmail(email?: string | null): string | null {
  if (!email) return null;
  const trimmed = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : null;
}

export function normalizePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, '');
  return digits.length >= 7 ? digits : null;
}

export function normalizeDomain(domainOrUrl?: string | null): string | null {
  if (!domainOrUrl) return null;
  let d = domainOrUrl.trim().toLowerCase();
  d = d.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  return d.includes('.') ? d : null;
}

export function normalizeName(firstName: string, lastName: string): string {
  return `${firstName} ${lastName}`.trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface LeadScoreFactor {
  factor: string;
  points: number;
  reason: string;
}

export function computeLeadScore(input: {
  email?: string | null;
  phone?: string | null;
  company_name?: string | null;
  job_title?: string | null;
  source?: string | null;
  estimated_value?: number | null;
  industry?: string | null;
}): { score: number; factors: LeadScoreFactor[] } {
  const factors: LeadScoreFactor[] = [];
  let score = 10;
  factors.push({ factor: 'base', points: 10, reason: 'Baseline lead creation score' });

  if (input.email && !/@(gmail|yahoo|hotmail|outlook)\./i.test(input.email)) {
    score += 18;
    factors.push({ factor: 'business_email', points: 18, reason: 'Corporate email domain verified' });
  } else if (input.email) {
    score += 6;
    factors.push({ factor: 'personal_email', points: 6, reason: 'Personal email provided' });
  }

  if (input.phone) {
    score += 10;
    factors.push({ factor: 'phone_present', points: 10, reason: 'Direct phone number available' });
  }

  if (input.company_name) {
    score += 12;
    factors.push({ factor: 'company_identified', points: 12, reason: 'Company profile identified' });
  }

  const title = (input.job_title || '').toLowerCase();
  if (/(vp|chief|ceo|cto|cfo|cro|director|head of|founder)/i.test(title)) {
    score += 20;
    factors.push({ factor: 'executive_title', points: 20, reason: 'Decision-maker or executive job title' });
  } else if (/(manager|lead|principal|architect)/i.test(title)) {
    score += 12;
    factors.push({ factor: 'manager_title', points: 12, reason: 'Management/influencer role' });
  }

  const source = (input.source || '').toLowerCase();
  if (['referral', 'partner', 'demo_request', 'inbound_enterprise'].includes(source)) {
    score += 15;
    factors.push({ factor: 'high_intent_source', points: 15, reason: `High-intent source (${source})` });
  } else if (['website', 'webinar', 'event'].includes(source)) {
    score += 8;
    factors.push({ factor: 'inbound_source', points: 8, reason: `Inbound marketing source (${source})` });
  }

  const value = Number(input.estimated_value || 0);
  if (value >= 50000) {
    score += 15;
    factors.push({ factor: 'enterprise_deal_size', points: 15, reason: 'Estimated value >= $50,000' });
  } else if (value >= 15000) {
    score += 8;
    factors.push({ factor: 'midmarket_deal_size', points: 8, reason: 'Estimated value >= $15,000' });
  }

  return { score: Math.min(100, score), factors };
}
