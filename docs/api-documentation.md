# API Documentation

## Interactive OpenAPI / Swagger
- Express Business API Swagger UI: `http://localhost:4000/api/docs` (JSON spec at `/api/docs.json`)
- FastAPI Intelligence Service Swagger UI: `http://localhost:8000/docs`
- Postman Collection: `postman/ClientSphere.postman_collection.json`

## Standards
- **Versioning**: All routes prefixed with `/api/v1`.
- **Correlation IDs**: Every request receives or propagates `X-Correlation-Id` in response headers and error payloads.
- **Pagination**: Collection endpoints accept `?page=1&limit=25` and return `{ data, pagination: { page, limit, total } }`.
- **Error Contract**:
  ```json
  {
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Invalid request payload",
      "correlationId": "..."
    }
  }
  ```
- **Idempotency**: Write endpoints (`POST /leads`, `POST /leads/:id/convert`, `POST /imports/execute`, `POST /integrations/webhooks/:source`, `POST /ai/agents/approvals/:id/decide`) support idempotent retries.
