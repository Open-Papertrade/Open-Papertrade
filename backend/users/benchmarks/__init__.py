"""
Benchmark suite for AI-agent trading evaluation.

Public exports:
    BENCHMARKS              — dict of benchmark specs keyed by slug
    get_benchmark           — lookup helper with a clear error
    describe                — a spec as the API shows it, with its allowed symbols
    symbol_problem          — why a symbol can't be traded in a run, or None
    score_run               — compute final metrics for a run
    StockServiceMarketData  — live quotes and daily closes for scoring and trading
"""
from .definitions import BENCHMARKS, describe, get_benchmark, symbol_problem
from .market import StockServiceMarketData
from .scoring import score_run

__all__ = [
    'BENCHMARKS', 'get_benchmark', 'describe', 'symbol_problem', 'score_run',
    'StockServiceMarketData',
]
