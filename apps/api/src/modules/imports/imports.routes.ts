import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { computeLeadScore, normalizeDomain, normalizeEmail, normalizeName, normalizePhone } from '../../utils/normalize.js';
import { recordAuditLog } from '../../middleware/audit.js';

export const importsRouter = Router();
importsRouter.use(requireAuth);

function parseCsvText(csvText: string): Array<Record<string, string>> {
  const lines = csvText.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = cols[i] ?? '';
    });
    return row;
  });
}

importsRouter.get('/jobs', requirePermission('imports:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const r = await db.query(
      'SELECT * FROM import_jobs WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 50',
      [req.user!.organizationId]
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

importsRouter.post('/preview', requirePermission('imports:write'), async (req, res, next) => {
  try {
    const { csvText, fileName } = z.object({
      csvText: z.string().min(1),
      fileName: z.string().default('leads.csv'),
    }).parse(req.body);

    const rows = parseCsvText(csvText);
    if (rows.length === 0) {
      throw new AppError(400, 'EMPTY_CSV', 'CSV file is empty or missing data rows.');
    }

    const headers = Object.keys(rows[0]);
    const validationErrors: Array<{ row: number; error: string }> = [];
    rows.forEach((row, idx) => {
      if (!row.first_name && !row.firstName && !row.email) {
        validationErrors.push({ row: idx + 2, error: 'Missing required first_name or email' });
      }
      const em = row.email || row.Email;
      if (em && !normalizeEmail(em)) {
        validationErrors.push({ row: idx + 2, error: `Malformed email: ${em}` });
      }
    });

    res.json({
      fileName,
      headers,
      totalRows: rows.length,
      previewRows: rows.slice(0, 10),
      validationErrors,
    });
  } catch (err) {
    next(err);
  }
});

importsRouter.post('/execute', requirePermission('imports:write'), async (req, res, next) => {
  try {
    const body = z.object({
      fileName: z.string().default('leads.csv'),
      csvText: z.string().min(1),
      columnMapping: z.record(z.string()).default({}),
      idempotencyKey: z.string().max(160).optional(),
    }).parse(req.body);

    const db = await getDb();
    const orgId = req.user!.organizationId;
    const rows = parseCsvText(body.csvText);
    if (rows.length === 0) throw new AppError(400, 'EMPTY_CSV', 'CSV contains no data rows.');

    const fileHash = crypto.createHash('sha256').update(body.csvText).digest('hex');
    const idemKey = body.idempotencyKey || `${fileHash.slice(0, 24)}:${body.fileName}`;

    // Idempotent check: prevent duplicate import job replays
    const existingJob = await db.query(
      'SELECT * FROM import_jobs WHERE organization_id = $1 AND idempotency_key = $2',
      [orgId, idemKey]
    );
    if (existingJob.rows.length > 0) {
      return res.status(200).json({ data: existingJob.rows[0], idempotentReplay: true });
    }

    const jobRes = await db.query<{ id: string }>(
      `INSERT INTO import_jobs (organization_id, created_by, entity_type, file_name, file_hash, column_mapping, status, total_rows, idempotency_key, started_at)
       VALUES ($1,$2,'lead',$3,$4,$5::jsonb,'processing',$6,$7,NOW()) RETURNING id`,
      [orgId, req.user!.userId, body.fileName, fileHash, JSON.stringify(body.columnMapping), rows.length, idemKey]
    );
    const jobId = jobRes.rows[0].id;

    let importedRows = 0;
    let duplicateRows = 0;
    let errorRows = 0;
    const seenEmailsInBatch = new Set<string>();

    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i];
      const getVal = (field: string, fallbackKeys: string[]) => {
        const mapped = body.columnMapping[field];
        if (mapped && raw[mapped] !== undefined) return raw[mapped];
        for (const k of [field, ...fallbackKeys]) {
          if (raw[k] !== undefined) return raw[k];
        }
        return '';
      };

      const firstName = getVal('first_name', ['firstName', 'First Name']).trim();
      const lastName = getVal('last_name', ['lastName', 'Last Name']).trim() || 'Unknown';
      const rawEmail = getVal('email', ['Email', 'work_email']).trim();
      const rawPhone = getVal('phone', ['Phone', 'mobile']).trim();
      const companyName = getVal('company_name', ['company', 'Company']).trim() || null;
      const companyDomain = getVal('company_domain', ['domain', 'website']).trim() || null;
      const jobTitle = getVal('job_title', ['title', 'Title']).trim() || null;
      const source = getVal('source', ['Source']).trim() || 'csv_import';
      const estimatedValue = Number(getVal('estimated_value', ['value', 'deal_size']) || 0) || null;

      const errors: string[] = [];
      if (!firstName) errors.push('Missing first_name');
      const normEmail = rawEmail ? normalizeEmail(rawEmail) : null;
      if (rawEmail && !normEmail) errors.push(`Invalid email format: ${rawEmail}`);

      if (errors.length > 0) {
        errorRows++;
        await db.query(
          `INSERT INTO import_records (organization_id, import_job_id, row_number, raw_data, status, error_messages)
           VALUES ($1,$2,$3,$4::jsonb,'error',$5::jsonb)`,
          [orgId, jobId, i + 2, JSON.stringify(raw), JSON.stringify(errors)]
        );
        continue;
      }

      const normPhone = normalizePhone(rawPhone);
      const normName = normalizeName(firstName, lastName);
      const normDomain = normalizeDomain(companyDomain || (normEmail ? normEmail.split('@')[1] : null));

      // Duplicate detection against existing leads + current batch
      let duplicateLeadId: string | null = null;
      if (normEmail) {
        if (seenEmailsInBatch.has(normEmail)) {
          duplicateRows++;
          await db.query(
            `INSERT INTO import_records (organization_id, import_job_id, row_number, raw_data, status, error_messages)
             VALUES ($1,$2,$3,$4::jsonb,'duplicate','["Duplicate email within CSV batch"]'::jsonb)`,
            [orgId, jobId, i + 2, JSON.stringify(raw)]
          );
          continue;
        }
        seenEmailsInBatch.add(normEmail);
        const dup = await db.query<{ id: string }>(
          'SELECT id FROM leads WHERE organization_id = $1 AND normalized_email = $2 AND deleted_at IS NULL LIMIT 1',
          [orgId, normEmail]
        );
        if (dup.rows.length > 0) duplicateLeadId = dup.rows[0].id;
      }

      if (!duplicateLeadId && normPhone) {
        const dupP = await db.query<{ id: string }>(
          'SELECT id FROM leads WHERE organization_id = $1 AND normalized_phone = $2 AND deleted_at IS NULL LIMIT 1',
          [orgId, normPhone]
        );
        if (dupP.rows.length > 0) duplicateLeadId = dupP.rows[0].id;
      }

      if (duplicateLeadId) {
        duplicateRows++;
        await db.query(
          `INSERT INTO import_records (organization_id, import_job_id, row_number, raw_data, status, error_messages, created_entity_id)
           VALUES ($1,$2,$3,$4::jsonb,'duplicate','["Matched existing lead by email/phone"]'::jsonb,$5)`,
          [orgId, jobId, i + 2, JSON.stringify(raw), duplicateLeadId]
        );
        continue;
      }

      const scored = computeLeadScore({
        email: normEmail,
        phone: normPhone,
        company_name: companyName,
        job_title: jobTitle,
        source,
        estimated_value: estimatedValue,
      });

      const inserted = await db.query<{ id: string }>(
        `INSERT INTO leads (
          organization_id, first_name, last_name, normalized_name, email, normalized_email,
          phone, normalized_phone, company_name, company_domain, normalized_domain,
          job_title, status, source, score, score_factors, estimated_value, owner_id, team_id
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'new',$13,$14,$15::jsonb,$16,$17,$18) RETURNING id`,
        [
          orgId, firstName, lastName, normName, rawEmail || null, normEmail,
          rawPhone || null, normPhone, companyName, companyDomain, normDomain,
          jobTitle, source, scored.score, JSON.stringify(scored.factors), estimatedValue,
          req.user!.userId, req.user!.teamIds[0] || null,
        ]
      );
      importedRows++;
      await db.query(
        `INSERT INTO import_records (organization_id, import_job_id, row_number, raw_data, normalized_data, status, created_entity_id)
         VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,'imported',$6)`,
        [orgId, jobId, i + 2, JSON.stringify(raw), JSON.stringify({ normEmail, normPhone, score: scored.score }), inserted.rows[0].id]
      );
    }

    const finalStatus = errorRows > 0 && importedRows > 0 ? 'completed_with_errors' : errorRows === rows.length ? 'failed' : 'completed';
    const doneJob = await db.query(
      `UPDATE import_jobs
       SET status = $2, processed_rows = $3, imported_rows = $4, duplicate_rows = $5, error_rows = $6,
           validation_report = $7::jsonb, completed_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        jobId, finalStatus, rows.length, importedRows, duplicateRows, errorRows,
        JSON.stringify({ importedRows, duplicateRows, errorRows, totalRows: rows.length }),
      ]
    );

    await recordAuditLog({
      organizationId: orgId,
      actorId: req.user!.userId,
      actorRole: req.user!.roleCode,
      action: 'import.executed',
      resourceType: 'import_job',
      resourceId: jobId,
      correlationId: req.correlationId,
      changes: { importedRows, duplicateRows, errorRows },
    });

    res.status(201).json({ data: doneJob.rows[0] });
  } catch (err) {
    next(err);
  }
});

// Duplicate Management Endpoints
importsRouter.get('/duplicates', requirePermission('duplicates:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const orgId = req.user!.organizationId;
    const r = await db.query(
      `SELECT dc.*,
              l1.first_name AS primary_first_name, l1.last_name AS primary_last_name, l1.email AS primary_email, l1.company_name AS primary_company,
              l2.first_name AS dup_first_name, l2.last_name AS dup_last_name, l2.email AS dup_email, l2.company_name AS dup_company
       FROM duplicate_candidates dc
       LEFT JOIN leads l1 ON dc.entity_type = 'lead' AND l1.id = dc.primary_entity_id
       LEFT JOIN leads l2 ON dc.entity_type = 'lead' AND l2.id = dc.duplicate_entity_id
       WHERE dc.organization_id = $1
       ORDER BY dc.status ASC, dc.confidence_score DESC`,
      [orgId]
    );
    res.json({ data: r.rows });
  } catch (err) {
    next(err);
  }
});

importsRouter.post('/duplicates/:id/resolve', requirePermission('duplicates:resolve'), async (req, res, next) => {
  try {
    const { action } = z.object({ action: z.enum(['merge', 'dismiss']) }).parse(req.body);
    const db = await getDb();
    const orgId = req.user!.organizationId;

    const updated = await db.transaction(async (tx) => {
      const dcRes = await tx.query<{
        id: string;
        entity_type: string;
        primary_entity_id: string;
        duplicate_entity_id: string;
        status: string;
      }>('SELECT * FROM duplicate_candidates WHERE id = $1 AND organization_id = $2', [req.params.id, orgId]);

      if (dcRes.rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Duplicate candidate not found.');
      const dc = dcRes.rows[0];
      if (dc.status !== 'open') throw new AppError(409, 'ALREADY_RESOLVED', 'Duplicate candidate is already resolved.');

      if (action === 'merge' && dc.entity_type === 'lead') {
        // Re-link activities & notes from duplicate lead to primary lead, then soft-delete duplicate
        await tx.query('UPDATE activities SET lead_id = $1 WHERE lead_id = $2 AND organization_id = $3', [dc.primary_entity_id, dc.duplicate_entity_id, orgId]);
        await tx.query("UPDATE notes SET entity_id = $1 WHERE entity_type = 'lead' AND entity_id = $2 AND organization_id = $3", [dc.primary_entity_id, dc.duplicate_entity_id, orgId]);
        await tx.query('UPDATE leads SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND organization_id = $2', [dc.duplicate_entity_id, orgId]);
      }

      const r = await tx.query(
        `UPDATE duplicate_candidates SET status = $1, resolved_by = $2, resolved_at = NOW()
         WHERE id = $3 AND organization_id = $4 RETURNING *`,
        [action === 'merge' ? 'merged' : 'dismissed', req.user!.userId, req.params.id, orgId]
      );
      return r.rows[0];
    });

    await recordAuditLog({
      organizationId: orgId,
      actorId: req.user!.userId,
      actorRole: req.user!.roleCode,
      action: `duplicate.${action}`,
      resourceType: 'duplicate_candidate',
      resourceId: req.params.id,
      correlationId: req.correlationId,
    });

    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});
