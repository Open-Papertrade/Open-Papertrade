"""
Closing benchmark runs.

A run past its deadline is scored by the background worker
(`manage.py run_worker`), or by the agent's next API call, whichever comes
first. The agent can also finalize early.
"""
from __future__ import annotations

import logging

from django.utils import timezone

from ..models import BenchmarkRun
from .market import StockServiceMarketData
from .scoring import score_run

logger = logging.getLogger(__name__)


def finalize_run(run: BenchmarkRun, now=None) -> BenchmarkRun:
    """Score a run, store the result and return the run as stored.

    Called by the finalize endpoint (the agent stops early), by the worker,
    and lazily once the deadline has passed. If scoring raises, the run is
    marked 'failed' with the error instead of surfacing a 500. The update only
    applies while the run is still open, so two callers can't both close it.
    """
    now = now or timezone.now()
    logger.info("finalize: run=%s", run.id)
    try:
        result = score_run(run, StockServiceMarketData(), now=now)
        fields = {
            'status': 'complete',
            'final_portfolio_value': result.portfolio_value,
            'final_pnl': result.pnl,
            'final_pnl_pct': result.pnl_pct,
            'final_score': result.score,
            'scoring_details': result.details,
        }
    except Exception as exc:
        logger.exception("finalize: scoring raised for run=%s", run.id)
        fields = {'status': 'failed', 'error': str(exc)[:2000]}

    BenchmarkRun.objects.filter(pk=run.pk, status__in=('pending', 'running')).update(
        finalized_at=now, **fields,
    )
    run.refresh_from_db()
    return run


def finalize_expired_runs(now=None) -> int:
    """Score every running run whose deadline has passed. Returns how many were closed."""
    now = now or timezone.now()
    count = 0
    for run in BenchmarkRun.objects.filter(status='running', ends_at__lte=now):
        finalize_run(run, now)
        count += 1
    return count
