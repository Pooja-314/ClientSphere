from typing import Any, Dict, List
from app.schemas.contracts import AnalyticsRequest, OpportunityInput


def compute_sales_intelligence(req: AnalyticsRequest) -> Dict[str, Any]:
    opps = req.opportunities
    open_opps = [o for o in opps if o.status == "open"]
    won_opps = [o for o in opps if o.status == "won"]
    lost_opps = [o for o in opps if o.status == "lost"]

    actual_won_revenue = sum(o.amount for o in won_opps)
    open_pipeline_value = sum(o.amount for o in open_opps)
    weighted_pipeline = sum(o.amount * (o.probability / 100.0) for o in open_opps)

    closed_count = len(won_opps) + len(lost_opps)
    win_rate = (len(won_opps) / closed_count) if closed_count > 0 else 0.0
    avg_deal_value = (
        (actual_won_revenue / len(won_opps))
        if won_opps
        else (open_pipeline_value / len(open_opps) if open_opps else 0.0)
    )

    # Sales Velocity = (Qualified Open Opportunities * Avg Deal Value * Win Rate) / Avg Sales Cycle Days
    sales_velocity_daily = (
        (len(open_opps) * avg_deal_value * win_rate) / req.avg_sales_cycle_days
        if req.avg_sales_cycle_days > 0
        else 0.0
    )

    # Transparent baseline forecast (explicitly separated from actual closed revenue)
    predicted_open_revenue = weighted_pipeline * req.historical_realization_factor
    predicted_total_revenue = actual_won_revenue + predicted_open_revenue

    # Pipeline stage conversion rates
    stage_conversions: List[Dict[str, Any]] = []
    for st in req.stages:
        conv_rate = (st.advanced_count / st.entered_count) if st.entered_count > 0 else 0.0
        stage_conversions.append(
            {
                "stage_code": st.stage_code,
                "stage_name": st.stage_name,
                "entered_count": st.entered_count,
                "advanced_count": st.advanced_count,
                "conversion_rate": round(conv_rate, 4),
                "weighted_value": round(st.total_value * (st.default_probability / 100.0), 2),
            }
        )

    # Opportunity Win Probability & Health Scoring
    opportunity_scores: List[Dict[str, Any]] = []
    at_risk_count = 0
    for o in open_opps:
        adj_prob = _estimate_win_probability(o)
        risk_level = "high" if (o.age_days > 45 or (o.amount >= 100000 and not o.has_executive_sponsor)) else "normal"
        if risk_level == "high":
            at_risk_count += 1
        opportunity_scores.append(
            {
                "id": o.id,
                "name": o.name,
                "stage_probability": o.probability,
                "estimated_win_probability": adj_prob,
                "risk_level": risk_level,
            }
        )

    health_score = max(0, min(100, int(100 - (at_risk_count * 15) + (win_rate * 20))))

    return {
        "organization_id": req.organization_id,
        "revenue_summary": {
            "actual_closed_revenue": round(actual_won_revenue, 2),
            "open_pipeline_value": round(open_pipeline_value, 2),
            "weighted_pipeline_value": round(weighted_pipeline, 2),
            "predicted_open_revenue": round(predicted_open_revenue, 2),
            "predicted_total_revenue": round(predicted_total_revenue, 2),
            "is_estimate_disclaimer": "Predicted revenue is a probabilistic baseline estimate, not guaranteed revenue.",
        },
        "velocity": {
            "qualified_open_opportunities": len(open_opps),
            "average_deal_value": round(avg_deal_value, 2),
            "win_rate": round(win_rate, 4),
            "avg_sales_cycle_days": req.avg_sales_cycle_days,
            "sales_velocity_per_day": round(sales_velocity_daily, 2),
            "sales_velocity_per_month": round(sales_velocity_daily * 30.0, 2),
        },
        "pipeline_conversion": stage_conversions,
        "opportunity_win_probabilities": opportunity_scores,
        "pipeline_health": {
            "score": health_score,
            "at_risk_opportunities": at_risk_count,
            "open_opportunities": len(open_opps),
            "won_opportunities": len(won_opps),
            "lost_opportunities": len(lost_opps),
        },
        "formulas": {
            "pipeline_conversion_rate": "advanced_count / entered_count",
            "weighted_pipeline": "sum(opportunity.amount * opportunity.probability / 100)",
            "sales_velocity": "(qualified_open_opportunities * avg_deal_value * win_rate) / avg_sales_cycle_days",
            "baseline_forecast": "actual_closed_revenue + (weighted_pipeline * historical_realization_factor)",
        },
    }


def _estimate_win_probability(opp: OpportunityInput) -> float:
    base = opp.probability
    if opp.has_executive_sponsor:
        base += 8.0
    if opp.activities_count >= 4:
        base += 5.0
    if opp.age_days > 60:
        base -= 12.0
    return round(max(1.0, min(99.0, base)), 1)
