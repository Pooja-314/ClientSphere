# Security & Data Governance

## Authentication
- Passwords hashed with `bcryptjs`.
- Short-lived JWT access tokens (15m) paired with opaque, SHA-256-hashed refresh tokens stored in `refresh_tokens`.
- **Refresh Token Rotation & Replay Detection**: Every `/auth/refresh` issues a new refresh token in the same `family_id` and revokes the previous token. Reusing a revoked token immediately revokes the entire session family (`401 TOKEN_REUSE_DETECTED`).
- Password reset tokens are single-use, time-bounded, and revoke all existing refresh sessions upon completion.

## Authorization & Multi-Tenant Isolation
- `organization_id` is **always** derived from the verified server-side JWT (`req.user.organizationId`), never trusted from request payloads or query parameters.
- 5 enterprise roles (`crm_admin`, `sales_manager`, `sales_rep`, `marketing_user`, `support_user`) enforced via `requirePermission(...)` and `requireRoles(...)`.
- Resource-level visibility (`buildVisibilityClause`) restricts `sales_rep` and `sales_manager` access to owned records, team-scoped records, and opportunities where the user is listed in `opportunity_team_members`.
- All sensitive actions and denied logins are recorded in `audit_logs` with `X-Correlation-Id`.
- Structured logger automatically redacts keys matching `password`, `secret`, `token`, `apiKey`, and `authorization`.
