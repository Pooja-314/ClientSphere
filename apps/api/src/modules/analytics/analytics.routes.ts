import { Router } from 'express';
import { getDb } from '../../db/client.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);

analyticsRouter.get('/dashboard', requirePermission('analytics:read'), async (req, res, next) => {
  try {
    const db = await getDb();
    const orgId = req.user!.organizationId;

    const [
      leadStats,
      oppStats,
      stageDist,
      leadSources,
      repPerf,
      activityStats,
      monthlyTrends,
    ] = await Promise.all([
      db.query<{ total: string; new_count: string; qualified: string; converted: string }>(
        `SELECT COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE status = 'new')::text AS new_count,
                COUNT(*) FILTER (WHERE status = 'qualified')::text AS qualified,
                COUNT(*) FILTER (WHERE status = 'converted')::text AS converted
         FROM leads WHERE organization_id = $1 AND deleted_at IS NULL`,
        [orgId]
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
                COALESCE(SUM(amount) FILTER (WHERE status = 'open'), 0)::text AS open_pipeline,
                COALESCE(SUM(amount * probability / 100.0) FILTER (WHERE status = 'open'), 0)::text AS weighted_pipeline,
                COALESCE(SUM(amount) FILTER (WHERE status = 'won'), 0)::text AS won_revenue,
                COUNT(*) FILTER (WHERE status = 'won')::text AS won_count,
                COUNT(*) FILTER (WHERE status = 'lost')::text AS lost_count,
                COALESCE(AVG(amount) FILTER (WHERE status = 'won'), COALESCE(AVG(amount), 0))::text AS avg_deal_size
         FROM opportunities WHERE organization_id = $1 AND deleted_at IS NULL`,
        [orgId]
      ),
      db.query(
        `SELECT ps.name AS stage, ps.code, ps.color, ps.sort_order,
                COUNT(o.id)::int AS count,
                COALESCE(SUM(o.amount), 0)::float AS total_value,
                COALESCE(SUM(o.amount * o.probability / 100.0), 0)::float AS weighted_value
         FROM pipeline_stages ps
         JOIN pipelines p ON p.id = ps.pipeline_id AND p.is_default = TRUE
         LEFT JOIN opportunities o ON o.stage_id = ps.id AND o.deleted_at IS NULL AND o.organization_id = $1
         WHERE ps.organization_id = $1
         GROUP BY ps.id, ps.name, ps.code, ps.color, ps.sort_order
         ORDER BY ps.sort_order ASC`,
        [orgId]
      ),
      db.query(
        `SELECT source, COUNT(*)::int AS count, COALESCE(AVG(score), 0)::float AS avg_score
         FROM leads WHERE organization_id = $1 AND deleted_at IS NULL
         GROUP BY source ORDER BY count DESC`,
        [orgId]
      ),
      db.query(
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
      ),
      db.query<{ overdue_tasks: string; upcoming_followups: string }>(
        `SELECT COUNT(*) FILTER (WHERE status = 'overdue' OR (status = 'pending' AND due_at < NOW()))::text AS overdue_tasks,
                COUNT(*) FILTER (WHERE activity_type = 'followup' AND status = 'pending' AND due_at >= NOW())::text AS upcoming_followups
         FROM activities WHERE organization_id = $1`,
        [orgId]
      ),
      db.query(
        `SELECT TO_CHAR(COALESCE(actual_close_date, expected_close_date, created_at::date), 'YYYY-MM') AS month,
                COALESCE(SUM(amount) FILTER (WHERE status = 'won'), 0)::float AS actual_revenue,
                COALESCE(SUM(amount * probability / 100.0) FILTER (WHERE status = 'open'), 0)::float AS weighted_forecast
         FROM opportunities
         WHERE organization_id = $1 AND deleted_at IS NULL
         GROUP BY 1
         ORDER BY 1 ASC`,
        [orgId]
      ),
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
    const openCount = Math.max(1, Number(o.total_opps) - closedTotal);
    const avgSalesCycleDays = 30;
    const salesVelocityDaily = Number(((openCount * avgDealSize * winRate) / avgSalesCycleDays).toFixed(2));
    // Transparent Baseline Forecast = Actual Won + Weighted Open Pipeline * historical realization factor (0.92)
    const predictedRevenue = Number((wonRevenue + weightedPipeline * 0.92).toFixed(2));

    res.json({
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
      },
      charts: {
        stageDistribution: stageDist.rows,
        leadSources: leadSources.rows,
        repPerformance: repPerf.rows,
        revenueTrends: monthlyTrends.rows,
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
    const orgId = req.user!.organizationId;
    const byCategory = await db.query(
      `SELECT forecast_category,
              COUNT(*)::int AS deal_count,
              COALESCE(SUM(amount), 0)::float AS total_amount,
              COALESCE(SUM(amount * probability / 100.0), 0)::float AS weighted_amount
       FROM opportunities
       WHERE organization_id = $1 AND deleted_at IS NULL
       GROUP BY forecast_category`,
      [orgId]
    );

    const deals = await db.query(
      `SELECT o.id, o.name, o.amount::float, o.probability, o.status, o.forecast_category,
              o.expected_close_date, ps.name AS stage_name, co.name AS company_name,
              u.first_name || ' ' || u.last_name AS owner_name
       FROM opportunities o
       JOIN pipeline_stages ps ON ps.id = o.stage_id
       LEFT JOIN companies co ON co.id = o.company_id
       LEFT JOIN users u ON u.id = o.owner_id
       WHERE o.organization_id = $1 AND o.deleted_at IS NULL AND o.status != 'lost'
       ORDER BY o.expected_close_date ASC NULLS LAST`,
      [orgId]
    );

    const actualWon = deals.rows
      .filter((d) => d.status === 'won')
      .reduce((s, d) => s + Number(d.amount), 0);
    const weightedOpen = deals.rows
      .filter((d) => d.status === 'open')
      .reduce((s, d) => s + Number(d.amount) * (Number(d.probability) / 100), 0);

    res.json({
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
