# Workflow Automation Engine

Implemented in `apps/api/src/modules/automations/automation.engine.ts` and `automations.routes.ts`.

## Capabilities
- **Triggers**: `lead_created`, `lead_status_changed`, `opportunity_created`, `opportunity_stage_changed`, `task_overdue`, `followup_due`, `contact_updated`, `scheduled`.
- **Conditions**: `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `contains`, `in`.
- **Actions**: `assign_lead`, `change_lead_status`, `create_task`, `create_followup`, `send_notification`, `update_opportunity_field`, `schedule_delayed_action`, `escalate_to_manager`.
- **Preconfigured Templates**: 3 seeded enterprise templates (High-Score Lead Auto-Assignment, Enterprise Deal Negotiation Escalation, Overdue Task Manager Alert).

## Reliability & Loop Prevention Safeguards
1. **Max Recursion Depth**: Events with `depth >= 3` are immediately skipped (`skipped_loop`).
2. **Per-Entity Cooldown & Execution Caps**: Each rule enforces `cooldown_seconds` and `max_executions_per_entity`.
3. **Idempotency**: `UNIQUE (organization_id, rule_id, trigger_event_id)` prevents duplicate execution on retries.
4. **Bounded Retries**: Failed actions retry up to 3 attempts with execution logs persisted to `automation_executions`.
