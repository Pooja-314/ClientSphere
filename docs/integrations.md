# External Integrations

Implemented in `apps/api/src/modules/integrations/integrations.routes.ts`.

| Integration | Mode | Endpoint / Mechanism | Safeguards |
| --- | --- | --- | --- |
| Email | Sandbox | `POST /api/v1/integrations/sandbox/send-email` | Explicit `approvedByUser` check, contact `consent_email` check, audit log |
| Calendar | Sandbox | Seeded sandbox adapter + meeting activities | Bidirectional config boundary |
| Telephony | Sandbox Webhook | `POST /api/v1/integrations/webhooks/telephony` | HMAC-SHA256 signature verification (`x-clientsphere-signature`) + `UNIQUE (organization_id, source, external_event_id)` idempotency |
| External Lead Capture | Sandbox Token | `POST /api/v1/integrations/lead-capture` | `x-lead-capture-token` validation, automatic lead scoring & tenant mapping |

> **Honest Disclosure**: Third-party cloud providers (SendGrid, Google Calendar, Twilio) run in deterministic sandbox mode until real external credentials are supplied in production environment variables.
