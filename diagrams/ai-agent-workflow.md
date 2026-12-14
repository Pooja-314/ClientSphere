# Stateful AI Agent Workflow

```mermaid
stateDiagram-v2
  [*] --> interpret_request
  interpret_request --> refused : Prompt Injection Detected
  interpret_request --> retrieve_authorized_leads : Safe & Authorized
  retrieve_authorized_leads --> evaluate_priorities : Checkpoint Saved
  evaluate_priorities --> complete : No Missing Follow-ups
  evaluate_priorities --> propose_actions : High-Priority Leads Found
  propose_actions --> await_human_approval : Persist ai_approvals
  await_human_approval --> execute_approved_actions : User Approves
  await_human_approval --> complete : User Rejects
  execute_approved_actions --> complete : Idempotent Write + Audit Log
  complete --> [*]
```
