import { Router } from 'express';
import { getDb } from '../../db/client.js';
import { AuthUser, requireAuth, requirePermission } from '../../middleware/auth.js';

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);

type DashboardScope = 'organization' | 'team' | 'personal' | 'marketing';

function getScopeForUser(user: AuthUser): DashboardScope {
  if (user.roleCode === 'crm_admin') return 'organization';
  if (user.roleCode === 'sales_manager') return 'team';
  if (user.roleCode === 'marketing_user') return 'marketing';
  return 'personal';
}

function buildLeadScope(user: AuthUser, alias = 'l'): { clause: string; params: unknown[] } {
  const params: unknown[] = [user.organizationId];
  const base = `${alias}.organization_id = $1 AND ${alias}.deleted_at IS NULL`;
  if (user.roleCode === 'crm_admin' || user.roleCode === 'marketing_user') {
    return { clause: base, params };
  }
  params.push(user.userId);
  if (user.roleCode === 'sales_manager' && user.teamIds.length > 0) {
    params.push(user.teamIds);
    return {
      clause: `${base} AND (${alias}.owner_id = $2 OR ${alias}.team_id = ANY($3::uuid[]))`,
      params,
    };
  }
  return { clause: `${base} AND ${alias}.owner_id = $2`, params };
}

function buildOpportunityScope(user: AuthUser, alias = 'o'): { clause: string; params: unknown[] } {
  const params: unknown[] = [user.organizationId];
  const base = `${alias}.organization_id = $1 AND ${alias}.deleted_at IS NULL`;
  if (user.roleCode === 'crm_admin') {
    return { clause: base, params };
  }
  if (user.roleCode === 'marketing_user') {
    return { clause: `${base} AND FALSE`, params };
  }
  params.push(user.userId);
  const otmExists = `EXISTS (SELECT 1 FROM opportunity_team_members otm WHERE otm.opportunity_id = ${alias}.id AND otm.user_id = $2 AND otm.organization_id = ${alias}.organization_id)`;
  if (user.roleCode === 'sales_manager' && user.teamIds.length > 0) {
    params.push(user.teamIds);
    return {
      clause: `${base} AND (${alias}.owner_id = $2 OR ${alias}.team_id = ANY($3::uuid[]) OR ${otmExists})`,
      params,
    };
  }
  return {
    clause: `${base} AND (${alias}.owner_id = $2 OR ${otmExists})`,
    params,
  };
}

function buildActivityScope(user: AuthUser, alias = 'a'): { clause: string; params: unknown[] } {
  const params: unknown[] = [user.organizationId];
  const base = `${alias}.organization_id = $1`;
  if (user.roleCode === 'crm_admin') {
    return { clause: base, params };
  }
  params.push(user.userId);
  if (user.roleCode === 'sales_manager' && user.teamIds.length > 0) {
    params.push(user.teamIds);
    return {
      clause: `${base} AND (${alias}.assigned_to = $2 OR ${alias}.assigned_to IN (SELECT tm.user_id FROM team_memberships tm WHERE tm.organization_id = $1 AND tm.team_id = ANY($3::uuid[])))`,
      params,
    };
  }
  return { clause: `${base} AND ${alias}.assigned_to = $2`, params };
}

analyticsRouter.get('/dashboard', requirePermission('analytics:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const user = req.user!;
    const orgId = user.organizationId;
    const scope = getScopeForUser(user);

    const leadScope = buildLeadScope(user, 'l');
    const oppScope = buildOpportunityScope(user, 'o');
    const actScope = buildActivityScope(user, 'a');

    // Rep performance query is role-scoped:
    // - crm_admin: all active org users
    // - sales_manager: manager + members of their managed/assigned teams
    // - sales_rep / marketing_user: empty (never expose other reps' figures)
    const repPerfPromise =
      scope === 'organization'
        ? db.query(
            `SELECT u.id, u.first_name || ' ' || u.last_name AS name,
                    COUNT(o.id) FILTER (WHERE o.status = 'won')::int AS won_deals,
                    COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'won'), 0)::float AS won_revenue,
                    COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'open'), 0)::float AS open_pipeline,
                    COALESCE(SUM(o.amount * o.probability / 100.0) FILTER (WHERE o.status = 'open'), 0)::float AS weighted_pipeline
             FROM users u
             LEFT JOIN opportunities o ON o.owner_id = u.id AND o.organization_id = $1 AND o.deleted_at IS NULL
             WHERE u.organization_id = $1 AND u.is_active = TRUE
             GROUP BY u.id, u.first_name, u.last_name
             ORDER BY won_revenue DESC, open_pipeline DESC`,
            [orgId]
          )
        : scope === 'team'
          ? user.teamIds.length > 0
            ? db.query(
                `SELECT u.id, u.first_name || ' ' || u.last_name AS name,
                        COUNT(o.id) FILTER (WHERE o.status = 'won')::int AS won_deals,
                        COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'won'), 0)::float AS won_revenue,
                        COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'open'), 0)::float AS open_pipeline,
                        COALESCE(SUM(o.amount * o.probability / 100.0) FILTER (WHERE o.status = 'open'), 0)::float AS weighted_pipeline
                 FROM users u
                 LEFT JOIN opportunities o ON o.owner_id = u.id AND o.organization_id = $1 AND o.deleted_at IS NULL
                 WHERE u.organization_id = $1 AND u.is_active = TRUE
                   AND (u.id = $2 OR EXISTS (
                     SELECT 1 FROM team_memberships tm
                     WHERE tm.user_id = u.id AND tm.organization_id = $1 AND tm.team_id = ANY($3::uuid[])
                   ))
                 GROUP BY u.id, u.first_name, u.last_name
                 ORDER BY won_revenue DESC, open_pipeline DESC`,
                [orgId, user.userId, user.teamIds]
              )
            : db.query(
                `SELECT u.id, u.first_name || ' ' || u.last_name AS name,
                        COUNT(o.id) FILTER (WHERE o.status = 'won')::int AS won_deals,
                        COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'won'), 0)::float AS won_revenue,
                        COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'open'), 0)::float AS open_pipeline,
                        COALESCE(SUM(o.amount * o.probability / 100.0) FILTER (WHERE o.status = 'open'), 0)::float AS weighted_pipeline
                 FROM users u
                 LEFT JOIN opportunities o ON o.owner_id = u.id AND o.organization_id = $1 AND o.deleted_at IS NULL
                 WHERE u.organization_id = $1 AND u.is_active = TRUE AND u.id = $2
                 GROUP BY u.id, u.first_name, u.last_name`,
                [orgId, user.userId]
              )
          : Promise.resolve({ rows: [] as Record<string, unknown>[] });

    // Organization-wide entity summary (CRM Admin only)
    const orgSummaryPromise =
      scope === 'organization'
        ? db.query<{
            total_contacts: string;
            total_companies: string;
            active_users: string;
            total_teams: string;
          }>(
            `SELECT
               (SELECT COUNT(*) FROM contacts WHERE organization_id = $1 AND deleted_at IS NULL)::text AS total_contacts,
               (SELECT COUNT(*) FROM companies WHERE organization_id = $1 AND deleted_at IS NULL)::text AS total_companies,
               (SELECT COUNT(*) FROM users WHERE organization_id = $1 AND is_active = TRUE)::text AS active_users,
               (SELECT COUNT(*) FROM teams WHERE organization_id = $1)::text AS total_teams`,
            [orgId]
          )
        : Promise.resolve(null);

    const [
      leadStats,
      oppStats,
      stageDist,
      leadSources,
      repPerf,
      activityStats,
      monthlyTrends,
      upcomingActivities,
      recentActivities,
      orgSummaryRes,
    ] = await Promise.all([
      db.query<{ total: string; new_count: string; qualified: string; converted: string }>(
        `SELECT COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE l.status = 'new')::text AS new_count,
                COUNT(*) FILTER (WHERE l.status = 'qualified')::text AS qualified,
                COUNT(*) FILTER (WHERE l.status = 'converted')::text AS converted
         FROM leads l WHERE ${leadScope.clause}`,
        leadScope.params
      ),
      db.query<{
        total_opps: string;
        open_pipeline: string;
        weighted_pipeline: string;
        won_revenue: string;
        won_count: string;
        lost_count: string;
        avg_deal_size: string;
      }>(
        `SELECT COUNT(*)::text AS total_opps,
                COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'open'), 0)::text AS open_pipeline,
                COALESCE(SUM(o.amount * o.probability / 100.0) FILTER (WHERE o.status = 'open'), 0)::text AS weighted_pipeline,
                COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'won'), 0)::text AS won_revenue,
                COUNT(*) FILTER (WHERE o.status = 'won')::text AS won_count,
                COUNT(*) FILTER (WHERE o.status = 'lost')::text AS lost_count,
                COALESCE(AVG(o.amount) FILTER (WHERE o.status = 'won'), COALESCE(AVG(o.amount), 0))::text AS avg_deal_size
         FROM opportunities o WHERE ${oppScope.clause}`,
        oppScope.params
      ),
      db.query(
        `SELECT ps.name AS stage, ps.code, ps.color, ps.sort_order,
                COUNT(o.id)::int AS count,
                COALESCE(SUM(o.amount), 0)::float AS total_value,
                COALESCE(SUM(o.amount * o.probability / 100.0), 0)::float AS weighted_value
         FROM pipeline_stages ps
         JOIN pipelines p ON p.id = ps.pipeline_id AND p.is_default = TRUE
         LEFT JOIN opportunities o ON o.stage_id = ps.id AND ${oppScope.clause}
         WHERE ps.organization_id = $1
         GROUP BY ps.id, ps.name, ps.code, ps.color, ps.sort_order
         ORDER BY ps.sort_order ASC`,
        oppScope.params
      ),
      db.query(
        `SELECT l.source, COUNT(*)::int AS count, COALESCE(AVG(l.score), 0)::float AS avg_score
         FROM leads l WHERE ${leadScope.clause}
         GROUP BY l.source ORDER BY count DESC`,
        leadScope.params
      ),
      repPerfPromise,
      db.query<{ overdue_tasks: string; upcoming_followups: string; upcoming_meetings: string }>(
        `SELECT COUNT(*) FILTER (WHERE a.status = 'overdue' OR (a.status = 'pending' AND a.due_at < NOW()))::text AS overdue_tasks,
                COUNT(*) FILTER (WHERE a.activity_type = 'followup' AND a.status = 'pending' AND a.due_at >= NOW())::text AS upcoming_followups,
                COUNT(*) FILTER (WHERE a.activity_type = 'meeting' AND a.status = 'pending' AND a.due_at >= NOW())::text AS upcoming_meetings
         FROM activities a WHERE ${actScope.clause}`,
        actScope.params
      ),
      db.query(
        `SELECT TO_CHAR(COALESCE(o.actual_close_date, o.expected_close_date, o.created_at::date), 'YYYY-MM') AS month,
                COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'won'), 0)::float AS actual_revenue,
                COALESCE(SUM(o.amount * o.probability / 100.0) FILTER (WHERE o.status = 'open'), 0)::float AS weighted_forecast
         FROM opportunities o
         WHERE ${oppScope.clause}
         GROUP BY 1
         ORDER BY 1 ASC`,
        oppScope.params
      ),
      db.query(
        `SELECT a.id, a.activity_type, a.subject, a.status, a.priority, a.due_at,
                u.first_name || ' ' || u.last_name AS assignee_name
         FROM activities a
         LEFT JOIN users u ON u.id = a.assigned_to
         WHERE ${actScope.clause} AND a.status IN ('pending', 'overdue')
         ORDER BY a.due_at ASC NULLS LAST
         LIMIT 6`,
        actScope.params
      ),
      db.query(
        `SELECT a.id, a.activity_type, a.subject, a.status, a.priority, a.due_at, a.completed_at, a.updated_at,
                u.first_name || ' ' || u.last_name AS assignee_name
         FROM activities a
         LEFT JOIN users u ON u.id = a.assigned_to
         WHERE ${actScope.clause}
         ORDER BY a.updated_at DESC
         LIMIT 6`,
        actScope.params
      ),
      orgSummaryPromise,
    ]);

    const l = leadStats.rows[0];
    const o = oppStats.rows[0];
    const a = activityStats.rows[0];

    const totalLeads = Number(l.total);
    const qualifiedLeads = Number(l.qualified);
    const convertedLeads = Number(l.converted);
    const wonCount = Number(o.won_count);
    const lostCount = Number(o.lost_count);
    const closedTotal = wonCount + lostCount;
    const winRate = closedTotal > 0 ? wonCount / closedTotal : 0.35;
    const avgDealSize = Number(o.avg_deal_size);
    const openPipeline = Number(o.open_pipeline);
    const weightedPipeline = Number(o.weighted_pipeline);
    const wonRevenue = Number(o.won_revenue);

    // Sales Velocity = (Qualified Open Opportunities * Avg Deal Value * Win Rate) / Avg Sales Cycle Days (baseline 30d)
    const openCount = Math.max(0, Number(o.total_opps) - closedTotal);
    const avgSalesCycleDays = 30;
    const salesVelocityDaily = Number(((openCount * avgDealSize * winRate) / avgSalesCycleDays).toFixed(2));
    // Transparent Baseline Forecast = Actual Won + Weighted Open Pipeline * historical realization factor (0.92)
    const predictedRevenue = Number((wonRevenue + weightedPipeline * 0.92).toFixed(2));

    const orgSummary = orgSummaryRes
      ? {
          totalContacts: Number(orgSummaryRes.rows[0].total_contacts),
          totalCompanies: Number(orgSummaryRes.rows[0].total_companies),
          activeUsers: Number(orgSummaryRes.rows[0].active_users),
          totalTeams: Number(orgSummaryRes.rows[0].total_teams),
        }
      : null;

    res.json({
      scope,
      roleCode: user.roleCode,
      orgSummary,
      kpis: {
        totalLeads,
        newLeads: Number(l.new_count),
        qualifiedLeads,
        conversionRate: totalLeads > 0 ? Number((((qualifiedLeads + convertedLeads) / totalLeads) * 100).toFixed(1)) : 0,
        totalOpportunities: Number(o.total_opps),
        pipelineValue: Number(openPipeline.toFixed(2)),
        weightedPipeline: Number(weightedPipeline.toFixed(2)),
        wonRevenue: Number(wonRevenue.toFixed(2)),
        lostOpportunities: lostCount,
        averageDealSize: Number(avgDealSize.toFixed(2)),
        winRatePercent: Number((winRate * 100).toFixed(1)),
        salesVelocityDaily,
        forecastedRevenue: predictedRevenue,
        overdueTasks: Number(a.overdue_tasks),
        upcomingFollowups: Number(a.upcoming_followups),
        upcomingMeetings: Number(a.upcoming_meetings),
      },
      charts: {
        stageDistribution: stageDist.rows,
        leadSources: leadSources.rows,
        repPerformance: repPerf.rows,
        revenueTrends: monthlyTrends.rows,
      },
      activities: {
        upcoming: upcomingActivities.rows,
        recent: recentActivities.rows,
      },
      assumptions: {
        salesVelocityFormula: '(Open Opportunities * Average Deal Size * Win Rate) / Avg Sales Cycle (30d)',
        forecastMethod: 'Actual Closed Won + (Weighted Open Pipeline * 0.92 historical realization factor)',
        disclaimer: 'Forecasted revenue is a probabilistic estimate, not guaranteed revenue.',
      },
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/forecast', requirePermission('forecast:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const user = req.user!;
    const scope = getScopeForUser(user);
    const oppScope = buildOpportunityScope(user, 'o');

    const byCategory = await db.query(
      `SELECT o.forecast_category,
              COUNT(*)::int AS deal_count,
              COALESCE(SUM(o.amount), 0)::float AS total_amount,
              COALESCE(SUM(o.amount * o.probability / 100.0), 0)::float AS weighted_amount
       FROM opportunities o
       WHERE ${oppScope.clause}
       GROUP BY o.forecast_category`,
      oppScope.params
    );

    const deals = await db.query(
      `SELECT o.id, o.name, o.amount::float, o.probability, o.status, o.forecast_category,
              o.expected_close_date, ps.name AS stage_name, co.name AS company_name,
              u.first_name || ' ' || u.last_name AS owner_name
       FROM opportunities o
       JOIN pipeline_stages ps ON ps.id = o.stage_id
       LEFT JOIN companies co ON co.id = o.company_id
       LEFT JOIN users u ON u.id = o.owner_id
       WHERE ${oppScope.clause} AND o.status != 'lost'
       ORDER BY o.expected_close_date ASC NULLS LAST`,
      oppScope.params
    );

    const actualWon = deals.rows
      .filter((d) => d.status === 'won')
      .reduce((s, d) => s + Number(d.amount), 0);
    const weightedOpen = deals.rows
      .filter((d) => d.status === 'open')
      .reduce((s, d) => s + Number(d.amount) * (Number(d.probability) / 100), 0);

    res.json({
      scope,
      roleCode: user.roleCode,
      summary: {
        actualClosedRevenue: Number(actualWon.toFixed(2)),
        weightedOpenPipeline: Number(weightedOpen.toFixed(2)),
        predictedTotalRevenue: Number((actualWon + weightedOpen * 0.92).toFixed(2)),
        bestCaseRevenue: Number((actualWon + weightedOpen * 1.15).toFixed(2)),
        conservativeRevenue: Number((actualWon + weightedOpen * 0.78).toFixed(2)),
      },
      categories: byCategory.rows,
      deals: deals.rows,
      disclaimer: 'Predicted figures are baseline estimates separated from verified actual closed revenue.',
    });
  } catch (err) {
    next(err);
  }
});
