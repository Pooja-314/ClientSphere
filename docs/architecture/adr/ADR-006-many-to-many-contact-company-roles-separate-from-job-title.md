# ADR-006: Many-to-Many Contact-Company Roles Separate from Contact Job Title

- **Status**: Accepted
- **Provenance**: Recorded Production QA Decision

## Context

During live production manual QA, creating a Contact and associating them with a Company using a company-specific role (e.g., `"Board Advisor"` at Meridian FinTech Group) displayed `"—"` in the Contact directory's Title column because the Contact creation form lacked a Job Title input, while `"Board Advisor"` was correctly stored in `contact_companies.relationship_role`.

## Problem

Should `contact_companies.relationship_role` be copied into `contacts.job_title` as a fallback, or should the two fields remain strictly independent with explicit UI support for both?

## Decision

Keep **`contacts.job_title`** (general professional designation) and **`contact_companies.relationship_role`** (company-specific relationship role) strictly separate in the database and API. Add a dedicated Job Title input to the Contact creation form (`apps/web/src/app/contacts/page.tsx`), add inline Job Title editing via `PATCH /api/v1/contacts/:id` on Contact Details (`apps/web/src/app/contacts/[id]/page.tsx`), display an intentional `"No title set"` empty state when empty, and label Associated Companies roles as company-specific.

## Alternatives Considered

1. **Auto-Copy `relationship_role` into `contacts.job_title`**: Rejected because a single contact can hold different roles across multiple companies (e.g., `VP Engineering` at Company A and `Board Advisor` at Company B); auto-copying would corrupt data integrity when linking additional companies.
2. **Collapse into a Single 1:N Contact-Company Foreign Key**: Rejected because multi-company contact association is a core enterprise CRM requirement.

## Reasons for Selection

- Preserves relational normalization (`contact_companies` many-to-many join table) and zero data loss.
- Requires zero database schema or backend API contract changes.
- Eliminates UI ambiguity for end users.

## Advantages

- Clean separation between person-level attributes and relationship-level attributes.
- Verified by dedicated frontend regression tests (`apps/web/src/__tests__/contacts.test.tsx`).

## Disadvantages

- Users who want both a general job title and a company-specific role must enter both fields (though Job Title is optional).

## Consequences

- Any future bulk Contact import or sync must continue mapping `job_title` and `relationship_role` independently.
