# Workflow Automation Engine Flow

```mermaid
flowchart TD
  Event["CRM Domain Event (e.g. lead_created, stage_changed)"] --> Depth{"Depth < 3?"}
  Depth -->|No| SkipLoop["Log skipped_loop & Abort"]
  Depth -->|Yes| MatchRules["Load Active Rules for organization_id"]
  MatchRules --> Cond{"Conditions Met?"}
  Cond -->|No| End["No-op"]
  Cond -->|Yes| Cooldown{"Within Cooldown / Max Limit?"}
  Cooldown -->|Yes| SkipLoop
  Cooldown -->|No| Idem["Insert Execution (Idempotency Key)"]
  Idem --> Run["Execute Actions with Bounded Retries (Max 3)"]
  Run --> Complete["Mark completed & Persist Execution Log"]
```
