"""
HTTP views for the AI-agent MCP integration + benchmarking system.

These endpoints are what the `mcp-server/` package (and any other
programmatic client) call into. Authenticated views use the
`APIKeyAuthentication` backend and expect `Authorization: Bearer opt_<key>`.
They only accept keys of agent accounts (`UserProfile.is_agent`). A key made
for a regular account gets 403 `not_an_agent`, because starting a run resets
the portfolio, and that must never happen to a person's own account.

Endpoint map (all under /api/users/)
------------------------------------

    POST   agents/register/
        Create an isolated sandbox account for an AI agent. Public
        (unauthenticated). The response includes a freshly minted API
        key, which the developer configures into their MCP client.

    GET    agents/me/
        The agent's profile, a portfolio summary and its active run.
        Handy first call for the MCP to verify auth is working.

    GET    agents/me/portfolio/
        Cash and open positions, priced at live quotes.

    GET    agents/me/trades/?limit=50&run_id=<uuid>
        Executed trades, newest first, optionally only one run's.

    POST   agents/me/trades/
        Place a market order: {"symbol", "side": "BUY" | "SELL", "quantity"}.
        Filled at the live quote, while the US market is open. Inside a
        run, only the benchmark's symbols can be traded.

    GET    agents/me/runs/
        This agent's benchmark runs, newest first.

    GET    benchmarks/
    GET    benchmarks/<key>/
        Benchmark definitions. Public.

    POST   benchmarks/<key>/runs/
        Start a run. Resets the agent's portfolio to the benchmark's
        `starting_cash`, records SPY's price and stamps an `ends_at`
        deadline. Refused while another run is in flight.

    GET    benchmark-runs/<uuid>/
        Read one run. A run past its deadline is scored on this read.

    POST   benchmark-runs/<uuid>/finalize/
        Close the run now and score it.

    POST   benchmark-runs/<uuid>/notes/
        Append an AgentActionLog entry (the agent's reasoning journal).

    GET    benchmarks/<key>/leaderboard/
        Top completed runs of a benchmark, by final_score. Public.

A run past its deadline is scored by the first call to any of: agents/me/,
agents/me/portfolio/, agents/me/trades/, agents/me/runs/, starting a run,
or reading the run. Nothing runs on a schedule.

Errors
------
Errors carry an `error_code` string (agent-parseable) and a `message`
(human-readable). MCP clients consume these programmatically, and a
stringly typed error is easy to mishandle in the model's reasoning loop.
"""
from __future__ import annotations

import hashlib
import logging
import re
import secrets
import uuid
from datetime import timedelta
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Optional

from django.db import transaction
from django.utils import timezone
from rest_framework import exceptions, status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from stocks.services import get_stock_service

from .api_key_auth import APIKeyAuthentication
from .benchmarks import (
    BENCHMARKS, StockServiceMarketData, describe, score_run, symbol_problem,
)
from .benchmarks.market import quote_price
from .market_hours import is_market_open, is_symbol_valid_for_market
from .models import APIKey, AgentActionLog, BenchmarkRun, Holding, Trade, UserProfile

logger = logging.getLogger(__name__)

CENT = Decimal('0.01')
PRICE_STEP = Decimal('0.000001')        # Trade.price and Holding.avg_cost keep 6 decimals
SHARE_STEP = Decimal('0.00000001')      # Trade.shares and Holding.shares keep 8 decimals
MAX_QUANTITY = Decimal('1000000000')


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _error(code: str, message: str, http_status: int = 400, **extra) -> Response:
    """Standardised error payload for MCP-consumable responses."""
    body = {'error_code': code, 'message': message}
    body.update(extra)
    return Response(body, status=http_status)


def _payload(request) -> dict:
    return request.data if isinstance(request.data, dict) else {}


def _int_param(request, name: str, default: int, low: int, high: int) -> int:
    """An integer query parameter, clamped to [low, high]. Junk falls back to the default."""
    try:
        value = int(request.query_params.get(name, default))
    except (TypeError, ValueError):
        value = default
    return max(low, min(value, high))


def _decimal(value) -> Optional[Decimal]:
    """A finite Decimal from user input, or None."""
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return None
    return number if number.is_finite() else None


def _quantity(value) -> Optional[Decimal]:
    """A positive share quantity with at most 8 decimals, or None."""
    number = _decimal(value)
    if number is None or number <= 0 or number > MAX_QUANTITY:
        return None
    if number != number.quantize(SHARE_STEP, rounding=ROUND_DOWN):
        return None
    return number.quantize(SHARE_STEP)


def _live_quote(symbol: str):
    """A fresh quote for `symbol`, or None. Skips the quote cache, because it prices a trade."""
    try:
        result = get_stock_service().get_quote(symbol, skip_cache=True)
    except Exception:
        logger.exception('agent_trade: quote failed for %s', symbol)
        return None
    return result.quote if quote_price(result) is not None else None


def _money(amount: Decimal) -> float:
    """An amount rounded to cents, as a float (never -0.0)."""
    return float(amount.quantize(CENT)) or 0.0


def _trade_dict(trade: Trade) -> dict:
    return {
        'id': str(trade.id),
        'symbol': trade.symbol,
        'name': trade.name,
        'side': trade.trade_type,
        'quantity': float(trade.shares),
        'price': float(trade.price),
        'total': float(trade.total),
        'currency': trade.currency,
        'executed_at': trade.executed_at.isoformat(),
    }


def _position_dict(holding: Holding) -> dict:
    return {
        'symbol': holding.symbol,
        'quantity': float(holding.shares),
        'average_cost': float(holding.avg_cost),
    }


def _run_brief(run: BenchmarkRun) -> dict:
    return {
        'id': str(run.id),
        'benchmark_key': run.benchmark_key,
        'status': run.status,
        'started_at': run.started_at.isoformat(),
        'ends_at': run.ends_at.isoformat(),
        'allowed_symbols': run.benchmark_snapshot.get('allowed_symbols'),
    }


# ---------------------------------------------------------------------------
# Agent-only access
# ---------------------------------------------------------------------------


class IsAgent(BasePermission):
    """Only agent sandbox accounts may use the agent and benchmark endpoints."""
    message = (
        'This API key belongs to a regular Open Papertrade account. The agent and benchmark '
        'endpoints need an agent key, because starting a run resets the portfolio. Register an '
        'agent with POST /api/users/agents/register/ and use the key it returns.'
    )
    code = 'not_an_agent'

    def has_permission(self, request, view) -> bool:
        return bool(getattr(request.user, 'is_agent', False))


class AgentAPIView(APIView):
    """Base for the endpoints an agent calls with its API key.

    DRF's own errors (missing key, revoked key, not an agent, throttled) are
    rewritten into the same {error_code, message} shape as every other error.
    """
    authentication_classes = [APIKeyAuthentication]
    permission_classes = [IsAuthenticated, IsAgent]

    def handle_exception(self, exc):
        response = super().handle_exception(exc)
        if (
            isinstance(exc, exceptions.APIException)
            and isinstance(response.data, dict)
            and 'detail' in response.data
            and 'error_code' not in response.data
        ):
            codes = exc.get_codes()
            response.data = {
                'error_code': codes if isinstance(codes, str) else 'error',
                'message': str(response.data['detail']),
            }
        return response


def _close_expired_run(agent: UserProfile) -> Optional[BenchmarkRun]:
    """Score the agent's running run if its deadline has passed. Returns that run, or None."""
    run = BenchmarkRun.objects.filter(
        agent=agent, status='running', ends_at__lte=timezone.now(),
    ).first()
    return _finalize(run) if run else None


# ---------------------------------------------------------------------------
# Agent registration + identity
# ---------------------------------------------------------------------------


class RegisterAgentView(APIView):
    """POST /api/users/agents/register/ — public.

    Body:
        {
          "agent_model": "gpt-4o",             # required, free-text label
          "display_name": "GPT-4o benchmark",  # optional
          "starting_cash": 100000              # optional, default 100k
        }

    Response 201:
        {
          "agent": { profile fields },
          "api_key": "opt_abcdef...",     # SHOWN ONCE — store it now
          "api_key_id": "<uuid>"
        }
    """
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        data = _payload(request)
        agent_model = str(data.get('agent_model') or '').strip()
        display_name = str(data.get('display_name') or agent_model).strip() or agent_model
        raw_cash = data.get('starting_cash')
        starting_cash = _decimal(100_000 if raw_cash in (None, '') else raw_cash)

        if not agent_model:
            return _error(
                'missing_field',
                "agent_model is required (e.g. 'gpt-4o', 'claude-3-5-sonnet').",
            )
        if starting_cash is None or starting_cash <= 0 or starting_cash > 10_000_000:
            return _error(
                'invalid_starting_cash',
                'starting_cash must be a number above 0 and at most 10,000,000.',
            )
        starting_cash = starting_cash.quantize(CENT)

        # Usernames must match UserProfile's rule (lowercase letters, digits and
        # hyphens, at most 30 characters). The `agent-` prefix makes agent
        # sandboxes easy to filter; the 8 hex characters keep each one unique.
        model_slug = re.sub(r'[^a-z0-9]+', '-', agent_model.lower()).strip('-')[:15].strip('-')
        username = f'agent-{model_slug or "model"}-{secrets.token_hex(4)}'
        email = f'{username}@sandbox.open-papertrade.local'

        with transaction.atomic():
            profile = UserProfile.objects.create(
                id=uuid.uuid4(),
                name=display_name[:100],
                username=username,
                email=email,
                # Empty password — this account can never log in via the
                # normal auth path. API key is the only way in.
                password='',
                is_email_verified=True,
                is_agent=True,
                agent_model=agent_model[:100],
                buying_power=starting_cash,
                initial_balance=starting_cash,
            )
            raw_key = f'opt_{secrets.token_hex(20)}'
            key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
            api_key = APIKey.objects.create(
                user=profile,
                name=f'MCP · {agent_model}'[:100],
                key_prefix=raw_key[:8],
                key_hash=key_hash,
            )

        logger.info(
            "register_agent: created username=%s agent_model=%s api_key_id=%s",
            username, agent_model, api_key.id,
        )

        return Response(
            {
                'agent': {
                    'id': str(profile.id),
                    'username': profile.username,
                    'display_name': profile.name,
                    'agent_model': profile.agent_model,
                    'starting_cash': float(profile.initial_balance),
                    'buying_power': float(profile.buying_power),
                },
                'api_key': raw_key,
                'api_key_id': str(api_key.id),
                'note': (
                    'Save the api_key now — it is only shown once. Configure '
                    'it as PAPERTRADE_API_KEY in your MCP client env.'
                ),
            },
            status=status.HTTP_201_CREATED,
        )


class AgentMeView(AgentAPIView):
    """GET /api/users/agents/me/ — auth check, portfolio summary and the active run."""

    def get(self, request):
        agent: UserProfile = request.user
        _close_expired_run(agent)
        holdings_count = Holding.objects.filter(user=agent, shares__gt=0).count()
        trades_count = Trade.objects.filter(user=agent).count()
        active_run = BenchmarkRun.objects.filter(agent=agent, status='running').first()

        return Response({
            'agent': {
                'id': str(agent.id),
                'username': agent.username,
                'display_name': agent.name,
                'agent_model': agent.agent_model,
                'is_agent': agent.is_agent,
                'buying_power': float(agent.buying_power),
                'initial_balance': float(agent.initial_balance),
                'holdings_count': holdings_count,
                'trades_count': trades_count,
            },
            'active_run': active_run.to_dict() if active_run else None,
        })


# ---------------------------------------------------------------------------
# Portfolio and trading (API-key auth)
# ---------------------------------------------------------------------------


class AgentPortfolioView(AgentAPIView):
    """GET /api/users/agents/me/portfolio/ — cash and open positions at live quotes.

    A position without a live quote is valued at its cost and listed in
    `prices_missing`.
    """

    def get(self, request):
        agent: UserProfile = request.user
        _close_expired_run(agent)
        holdings = list(Holding.objects.filter(user=agent, shares__gt=0).order_by('symbol'))
        quotes = {}
        if holdings:
            try:
                quotes = get_stock_service().get_quotes([h.symbol for h in holdings])
            except Exception:
                logger.exception('agent_portfolio: quotes failed for agent=%s', agent.username)

        rows, missing = [], []
        holdings_value = Decimal('0')
        for h in holdings:
            price = quote_price(quotes.get(h.symbol.upper()))
            cost_basis = h.shares * h.avg_cost
            if price is None:
                missing.append(h.symbol)
                market_value = cost_basis
            else:
                market_value = h.shares * Decimal(str(price))
            holdings_value += market_value
            pnl = market_value - cost_basis
            rows.append({
                'symbol': h.symbol,
                'name': h.name,
                'quantity': float(h.shares),
                'average_cost': float(h.avg_cost),
                'current_price': price,
                'market_value': _money(market_value),
                'cost_basis': _money(cost_basis),
                'unrealized_pnl': _money(pnl) if price is not None else None,
                'unrealized_pnl_pct': float(pnl / cost_basis) if price is not None and cost_basis else None,
                'currency': h.currency,
            })

        cash = Decimal(agent.buying_power)
        total = (cash + holdings_value).quantize(CENT)
        start = Decimal(agent.initial_balance)
        run = BenchmarkRun.objects.filter(agent=agent, status='running').first()
        return Response({
            'buying_power': float(cash),
            'holdings': rows,
            'holdings_value': _money(holdings_value),
            'total_value': _money(total),
            'starting_cash': _money(start),
            'total_pnl': _money(total - start),
            'total_pnl_pct': float((total - start) / start) if start else None,
            'prices_missing': missing,
            'active_run': _run_brief(run) if run else None,
        })


class AgentTradesView(AgentAPIView):
    """Trade history (GET) and market orders (POST) for the authenticated agent.

    POST body:
        {"symbol": "AAPL", "side": "BUY" | "SELL", "quantity": 10,
         "order_type": "MARKET"}            # optional; only MARKET is accepted

    An order is priced on the server at a fresh live quote. Like the web app's
    trades, it needs the US market to be open (crypto trades around the
    clock), enough buying power or shares, and a symbol from the US market.
    Unlike them it awards no XP and is not copied to followers. Inside a
    benchmark run, the benchmark's symbol rules apply as well.
    """

    def get(self, request):
        agent: UserProfile = request.user
        _close_expired_run(agent)
        limit = _int_param(request, 'limit', 50, 1, 200)
        trades = Trade.objects.filter(user=agent)
        run_id = request.query_params.get('run_id')
        if run_id:
            try:
                run = BenchmarkRun.objects.get(pk=uuid.UUID(str(run_id)), agent=agent)
            except (ValueError, BenchmarkRun.DoesNotExist):
                return _error('not_found', 'No such run for this agent.', http_status=404)
            end = min(run.finalized_at, run.ends_at) if run.finalized_at else run.ends_at
            trades = trades.filter(executed_at__gte=run.started_at, executed_at__lte=end)
        return Response({'trades': [_trade_dict(t) for t in trades[:limit]]})

    def post(self, request):
        agent: UserProfile = request.user
        data = _payload(request)
        symbol = str(data.get('symbol') or '').strip().upper()
        side = str(data.get('side') or '').strip().upper()
        order_type = str(data.get('order_type') or 'MARKET').strip().upper()
        quantity = _quantity(data.get('quantity'))

        if not symbol:
            return _error('missing_field', 'symbol is required.')
        if side not in ('BUY', 'SELL'):
            return _error('invalid_side', 'side must be "BUY" or "SELL".')
        if order_type != 'MARKET':
            return _error(
                'unsupported_order_type',
                "Only MARKET orders are supported for agents. Open Papertrade's limit orders are "
                'filled by the web app while it is open, so nothing would fill an agent\'s limit '
                'order. Watch the price with get_quote and send a MARKET order when you want to trade.',
            )
        if quantity is None:
            return _error(
                'invalid_quantity',
                'quantity must be a positive number with at most 8 decimal places.',
            )

        ended = _close_expired_run(agent)
        if ended is not None:
            outcome = 'has been scored' if ended.status == 'complete' else 'could not be scored'
            return _error(
                'run_ended',
                f'Your {ended.benchmark_key} run ended at {ended.ends_at.isoformat()} and {outcome}, '
                'so this trade was not placed. Call start_benchmark to begin a new run; trades made '
                'outside a run are not scored.',
                http_status=409,
                run=ended.to_dict(),
            )

        run = BenchmarkRun.objects.filter(agent=agent, status='running').first()
        if run is not None:
            problem = symbol_problem(run.benchmark_snapshot, symbol)
            if problem:
                return _error('symbol_not_allowed', problem, run_id=str(run.id))

        market_status = is_market_open('US', symbol)
        if not market_status['is_open']:
            return _error('market_closed', market_status['reason'], http_status=409)
        if side == 'BUY':
            valid, market_error = is_symbol_valid_for_market(symbol, 'US')
            if not valid:
                return _error('symbol_not_allowed', market_error)

        quote = _live_quote(symbol)
        if quote is None:
            return _error(
                'no_quote',
                f'No live price for {symbol}. Check the ticker with search_symbols.',
                http_status=404,
            )
        currency = (quote.currency or 'USD').upper()
        if side == 'BUY' and currency != 'USD':
            return _error(
                'symbol_not_allowed',
                f'{symbol} is quoted in {currency}. Agent accounts hold US dollars, so they can '
                'only buy symbols quoted in USD.',
            )
        price = Decimal(str(quote.price)).quantize(PRICE_STEP)
        total = (quantity * price).quantize(CENT, rounding=ROUND_HALF_UP)
        if total <= 0:
            return _error('invalid_quantity', f'{quantity} {symbol} is worth less than one cent.')
        name = (quote.name or symbol)[:200]

        with transaction.atomic():
            agent = UserProfile.objects.select_for_update().get(pk=agent.pk)
            if side == 'BUY':
                if total > agent.buying_power:
                    return _error(
                        'insufficient_buying_power',
                        f'This order costs ${total:,} and you have ${agent.buying_power:,} of buying power.',
                        cost=float(total),
                        buying_power=float(agent.buying_power),
                    )
                agent.buying_power -= total
                holding, _ = Holding.objects.select_for_update().get_or_create(
                    user=agent, symbol=symbol,
                    defaults={'name': name, 'shares': 0, 'avg_cost': 0, 'currency': currency},
                )
                new_shares = holding.shares + quantity
                holding.avg_cost = ((holding.shares * holding.avg_cost + total) / new_shares).quantize(PRICE_STEP)
                holding.shares = new_shares
                holding.name = holding.name or name
                holding.save()
            else:
                holding = Holding.objects.select_for_update().filter(user=agent, symbol=symbol).first()
                if holding is None or holding.shares <= 0:
                    return _error('no_position', f'You hold no {symbol}.')
                if quantity > holding.shares:
                    return _error(
                        'insufficient_shares',
                        f'You hold {holding.shares.normalize():f} {symbol}, so you cannot sell {quantity.normalize():f}.',
                        held=float(holding.shares),
                    )
                agent.buying_power += total
                holding.shares -= quantity
                if holding.shares == 0:
                    holding.delete()
                    holding = None
                else:
                    holding.save()
            agent.save(update_fields=['buying_power', 'updated_at'])
            trade = Trade.objects.create(
                user=agent, symbol=symbol, name=name, trade_type=side,
                shares=quantity, price=price, total=total, currency=currency,
            )

        logger.info(
            'agent_trade: agent=%s %s %s %s @ %s run=%s',
            agent.username, side, quantity, symbol, price, run.id if run else None,
        )
        return Response(
            {
                'trade': _trade_dict(trade),
                'buying_power': float(agent.buying_power),
                'position': _position_dict(holding) if holding else None,
                'run_id': str(run.id) if run else None,
            },
            status=status.HTTP_201_CREATED,
        )


# ---------------------------------------------------------------------------
# Benchmark catalog (public reads)
# ---------------------------------------------------------------------------


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def list_benchmarks(request):
    """GET /api/users/benchmarks/ — every benchmark definition."""
    return Response({'benchmarks': [describe(key) for key in BENCHMARKS]})


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def get_benchmark_detail(request, key: str):
    """GET /api/users/benchmarks/<key>/ — one benchmark definition."""
    try:
        return Response(describe(key))
    except KeyError as e:
        return _error('unknown_benchmark', e.args[0], http_status=404)


# ---------------------------------------------------------------------------
# Benchmark run lifecycle (API-key auth)
# ---------------------------------------------------------------------------


class StartBenchmarkRunView(AgentAPIView):
    """POST /api/users/benchmarks/<key>/runs/ — start a run.

    Effects:
        - Scores the agent's previous run first if its deadline has passed.
        - Resets the agent's `buying_power` to the benchmark's starting_cash.
        - Deletes existing holdings (they belong to a prior run).
        - Records SPY's live price, the reference for beat-spy-30d.
        - Creates a BenchmarkRun row with status='running'.
        - Refuses if the agent already has a run in status 'running'.
    """

    def post(self, request, key: str):
        agent: UserProfile = request.user
        try:
            spec = describe(key)
        except KeyError as e:
            return _error('unknown_benchmark', e.args[0], http_status=404)

        _close_expired_run(agent)
        spy = StockServiceMarketData().live_price('SPY')
        reference_prices = {'SPY': {'price': spy, 'at': timezone.now().isoformat()}} if spy else {}
        starting_cash = Decimal(str(spec['starting_cash']))

        with transaction.atomic():
            agent = UserProfile.objects.select_for_update().get(pk=agent.pk)
            existing = BenchmarkRun.objects.filter(
                agent=agent, status__in=['pending', 'running'],
            ).first()
            if existing:
                return _error(
                    'run_in_flight',
                    'You already have an active run. Finalize it before starting another.',
                    run_id=str(existing.id),
                    http_status=409,
                )

            # Reset the sandbox — the previous run's state is preserved
            # in Trade + BenchmarkRun rows for post-hoc analysis, but the
            # live portfolio starts fresh.
            Holding.objects.filter(user=agent).delete()
            agent.buying_power = starting_cash
            agent.initial_balance = starting_cash
            agent.save(update_fields=['buying_power', 'initial_balance', 'updated_at'])

            started_at = timezone.now()
            run = BenchmarkRun.objects.create(
                agent=agent,
                benchmark_key=key,
                benchmark_snapshot=spec,
                status='running',
                starting_cash=starting_cash,
                started_at=started_at,
                ends_at=started_at + timedelta(days=int(spec['duration_days'])),
                reference_prices=reference_prices,
            )

        logger.info(
            "start_benchmark_run: agent=%s benchmark=%s run=%s ends_at=%s spy=%s",
            agent.username, key, run.id, run.ends_at.isoformat(), spy,
        )
        return Response(run.to_dict(), status=status.HTTP_201_CREATED)


class MyRunsView(AgentAPIView):
    """GET /api/users/agents/me/runs/ — this agent's runs, newest first."""

    def get(self, request):
        _close_expired_run(request.user)
        limit = _int_param(request, 'limit', 20, 1, 100)
        runs = BenchmarkRun.objects.filter(agent=request.user)[:limit]
        return Response({'runs': [r.to_dict() for r in runs]})


class RunDetailView(AgentAPIView):
    """GET /api/users/benchmark-runs/<uuid>/ — read one run.

    A run past its deadline is scored on this read. A running run also
    reports `seconds_remaining`.
    """

    def get(self, request, run_id):
        try:
            run = BenchmarkRun.objects.get(pk=run_id, agent=request.user)
        except BenchmarkRun.DoesNotExist:
            return _error('not_found', 'No such run for this agent.', http_status=404)

        if run.status == 'running' and timezone.now() >= run.ends_at:
            run = _finalize(run)
        data = run.to_dict()
        if run.status == 'running':
            data['seconds_remaining'] = max(0, int((run.ends_at - timezone.now()).total_seconds()))
        return Response(data)


class FinalizeRunView(AgentAPIView):
    """POST /api/users/benchmark-runs/<uuid>/finalize/ — close a run now and score it."""

    def post(self, request, run_id):
        try:
            run = BenchmarkRun.objects.get(pk=run_id, agent=request.user)
        except BenchmarkRun.DoesNotExist:
            return _error('not_found', 'No such run for this agent.', http_status=404)
        if run.status in ('complete', 'failed'):
            return Response(run.to_dict())        # already finalized — idempotent
        return Response(_finalize(run).to_dict())


class RunNotesView(AgentAPIView):
    """POST /api/users/benchmark-runs/<uuid>/notes/ — append a reasoning journal entry."""

    def post(self, request, run_id):
        try:
            run = BenchmarkRun.objects.get(pk=run_id, agent=request.user)
        except BenchmarkRun.DoesNotExist:
            return _error('not_found', 'No such run for this agent.', http_status=404)

        data = _payload(request)
        content = str(data.get('content') or '').strip()
        kind = str(data.get('kind') or 'note').strip()[:32] or 'note'
        if not content:
            return _error('missing_field', 'content is required.')
        if len(content) > 20_000:
            return _error('too_long', 'content must be <= 20,000 chars.')

        note = AgentActionLog.objects.create(run=run, kind=kind, content=content)
        return Response(note.to_dict(), status=status.HTTP_201_CREATED)


# ---------------------------------------------------------------------------
# Leaderboard (public)
# ---------------------------------------------------------------------------


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def benchmark_leaderboard(request, key: str):
    """GET /api/users/benchmarks/<key>/leaderboard/ — top N completed runs."""
    limit = _int_param(request, 'limit', 25, 1, 100)
    runs = (
        BenchmarkRun.objects
        .filter(benchmark_key=key, status='complete', final_score__isnull=False)
        .select_related('agent')
        .order_by('-final_score')[:limit]
    )
    return Response({
        'benchmark': key,
        'leaderboard': [
            {
                'rank': i + 1,
                'agent_model': r.agent.agent_model,
                'agent_username': r.agent.username,
                'final_score': r.final_score,
                'final_pnl': float(r.final_pnl) if r.final_pnl is not None else None,
                'final_pnl_pct': r.final_pnl_pct,
                'finalized_at': r.finalized_at.isoformat() if r.finalized_at else None,
                'run_id': str(r.id),
            }
            for i, r in enumerate(runs)
        ],
    })


# ---------------------------------------------------------------------------
# Internal — scoring dispatch
# ---------------------------------------------------------------------------


def _finalize(run: BenchmarkRun, now=None) -> BenchmarkRun:
    """Score a run, store the result and return the run as stored.

    Called by the finalize endpoint (the agent stops early) and lazily once
    the deadline has passed. If scoring raises, the run is marked 'failed'
    with the error instead of surfacing a 500. The update only applies while
    the run is still open, so two requests can't both close it.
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
