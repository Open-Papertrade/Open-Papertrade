"""
URL routes for user API endpoints.
"""

from django.urls import path
from . import views
from . import security_views
from . import report_views
from . import admin_report_views
from . import backtesting_views
from . import coaching_views
from . import copy_trading_views
from . import agent_views
from . import signal_views

app_name = 'users'

urlpatterns = [
    # The person's connected AI model and its buy/sell chances on charts
    path('model/', signal_views.ModelConnectionView.as_view(), name='model-connection'),
    path('model/test/', signal_views.ModelConnectionTestView.as_view(), name='model-connection-test'),
    path('signals/', signal_views.ModelSignalView.as_view(), name='model-signals'),

    # Profile
    path('profile/', views.UserProfileView.as_view(), name='profile'),
    path('profile/avatar/', views.AvatarUploadView.as_view(), name='avatar-upload'),
    path('profile/<str:username>/public/', views.PublicProfileView.as_view(), name='public-profile'),

    # Settings
    path('settings/', views.UserSettingsView.as_view(), name='settings'),

    # Stats
    path('stats/', views.UserStatsView.as_view(), name='stats'),

    # Reports
    path('reports/weekly/', report_views.WeeklyReportView.as_view(), name='report-weekly'),
    path('reports/monthly/', report_views.MonthlyReportView.as_view(), name='report-monthly'),
    path('reports/yearly/', report_views.YearlyReportView.as_view(), name='report-yearly'),

    # Admin Reports
    path('admin/reports/weekly/<str:username>/', admin_report_views.AdminWeeklyReportView.as_view(), name='admin-report-weekly'),
    path('admin/reports/monthly/<str:username>/', admin_report_views.AdminMonthlyReportView.as_view(), name='admin-report-monthly'),
    path('admin/reports/yearly/<str:username>/', admin_report_views.AdminYearlyReportView.as_view(), name='admin-report-yearly'),

    # Achievements
    path('achievements/', views.AchievementsView.as_view(), name='achievements'),

    # Holdings
    path('holdings/', views.HoldingsView.as_view(), name='holdings'),

    # Trades
    path('trades/', views.TradesView.as_view(), name='trades'),
    path('trades/execute/', views.ExecuteTradeView.as_view(), name='execute-trade'),

    # Limit Orders
    path('orders/', views.LimitOrdersView.as_view(), name='limit-orders'),
    path('orders/<uuid:order_id>/cancel/', views.CancelLimitOrderView.as_view(), name='cancel-limit-order'),
    path('orders/<uuid:order_id>/fill/', views.FillLimitOrderView.as_view(), name='fill-limit-order'),

    # Watchlist
    path('watchlist/', views.WatchlistView.as_view(), name='watchlist'),
    path('watchlist/<str:symbol>/star/', views.WatchlistStarView.as_view(), name='watchlist-star'),

    # Price alerts
    path('alerts/', views.PriceAlertsView.as_view(), name='alerts'),

    # Friends
    path('friends/', views.FriendsListView.as_view(), name='friends-list'),
    path('friends/request/<str:username>/', views.SendFriendRequestView.as_view(), name='send-friend-request'),
    path('friends/<uuid:friendship_id>/respond/', views.RespondFriendRequestView.as_view(), name='respond-friend-request'),
    path('friends/<uuid:friendship_id>/', views.RemoveFriendView.as_view(), name='remove-friend'),
    path('friends/status/<str:username>/', views.FriendshipStatusView.as_view(), name='friendship-status'),

    # Leaderboard
    path('leaderboard/', views.LeaderboardView.as_view(), name='leaderboard'),

    # Reset
    path('reset/', views.ResetAccountView.as_view(), name='reset'),

    # Transfers
    path('transfer/', views.TransferFundsView.as_view(), name='transfer-funds'),
    path('transfers/', views.TransferHistoryView.as_view(), name='transfer-history'),

    # Exchange rates
    path('exchange-rates/', views.ExchangeRatesView.as_view(), name='exchange-rates'),

    # Theme
    path('theme/', views.UpdateThemeView.as_view(), name='theme'),

    # Currency
    path('currency/', views.UpdateCurrencyView.as_view(), name='currency'),

    # Market
    path('market/', views.UpdateMarketView.as_view(), name='market'),

    # Security
    path('password/change/', security_views.ChangePasswordView.as_view(), name='password-change'),
    path('2fa/setup/', security_views.TwoFactorSetupView.as_view(), name='2fa-setup'),
    path('2fa/verify/', security_views.TwoFactorVerifyView.as_view(), name='2fa-verify'),
    path('2fa/disable/', security_views.TwoFactorDisableView.as_view(), name='2fa-disable'),
    path('api-keys/', security_views.APIKeyListCreateView.as_view(), name='api-keys'),
    path('api-keys/<uuid:key_id>/', security_views.APIKeyRevokeView.as_view(), name='api-key-revoke'),

    # Backtesting — runners
    path('backtesting/run/', backtesting_views.RunBacktestView.as_view(), name='backtest-run'),
    path('backtesting/compare/', backtesting_views.BacktestCompareView.as_view(), name='backtest-compare'),

    # Backtesting — strategies CRUD
    path('backtesting/strategies/', backtesting_views.StrategyListView.as_view(), name='backtest-strategies'),
    path('backtesting/strategies/<uuid:strategy_id>/', backtesting_views.StrategyDetailView.as_view(), name='backtest-strategy-detail'),

    # Backtesting — persisted results CRUD
    path('backtesting/backtests/', backtesting_views.BacktestListView.as_view(), name='backtest-list'),
    path('backtesting/backtests/<uuid:backtest_id>/', backtesting_views.BacktestDetailView.as_view(), name='backtest-detail'),

    # AI Trade Coach
    path('coaching/dashboard/', coaching_views.CoachDashboardView.as_view(), name='coach-dashboard'),
    path('coaching/trade/<uuid:trade_id>/', coaching_views.CoachTradeReviewView.as_view(), name='coach-trade-review'),
    path('coaching/patterns/', coaching_views.CoachPatternsView.as_view(), name='coach-patterns'),
    path('coaching/score/', coaching_views.CoachScoreView.as_view(), name='coach-score'),
    path('coaching/tips/', coaching_views.CoachTipsView.as_view(), name='coach-tips'),
    path('coaching/chat/', coaching_views.CoachChatView.as_view(), name='coach-chat'),
    path('coaching/session/', coaching_views.CoachSessionView.as_view(), name='coach-session'),

    # Copy Trading / Social
    path('copy-trading/', copy_trading_views.CopyTradingDashboardView.as_view(), name='copy-trading-dashboard'),
    path('copy-trading/follow/<str:username>/', copy_trading_views.FollowTraderView.as_view(), name='follow-trader'),
    # NOTE: uuid must come first — <str:username> matches anything (including UUIDs)
    # and would shadow the more-specific uuid pattern below.
    path('copy-trading/copy/<uuid:relationship_id>/', copy_trading_views.UpdateCopyRelationshipView.as_view(), name='update-copy-relationship'),
    path('copy-trading/copy/<str:username>/', copy_trading_views.StartCopyTradingView.as_view(), name='start-copy-trading'),
    path('copy-trading/stop/<uuid:relationship_id>/', copy_trading_views.StopCopyTradingView.as_view(), name='stop-copy-trading'),
    path('copy-trading/mirror/<str:username>/', copy_trading_views.MirrorPortfolioView.as_view(), name='mirror-portfolio'),
    path('copy-trading/feed/', copy_trading_views.SocialFeedView.as_view(), name='social-feed'),
    path('copy-trading/history/<uuid:relationship_id>/', copy_trading_views.CopyTradeHistoryView.as_view(), name='copy-trade-history'),
    path('copy-trading/performance/', copy_trading_views.CopyPerformanceView.as_view(), name='copy-performance'),
    path('copy-trading/process/', copy_trading_views.ProcessPendingView.as_view(), name='process-pending-copies'),
    path('copy-trading/followers/', copy_trading_views.MyFollowersView.as_view(), name='my-followers'),
    path('copy-trading/following/', copy_trading_views.MyFollowingView.as_view(), name='my-following'),

    # ── AI Agent MCP + Benchmarking ──
    # Public — no auth
    path('agents/register/', agent_views.RegisterAgentView.as_view(), name='agent-register'),
    path('benchmarks/', agent_views.list_benchmarks, name='benchmark-list'),
    path('benchmarks/<str:key>/', agent_views.get_benchmark_detail, name='benchmark-detail'),
    path('benchmarks/<str:key>/leaderboard/', agent_views.benchmark_leaderboard, name='benchmark-leaderboard'),

    # API-key authenticated, agent accounts only
    path('agents/me/', agent_views.AgentMeView.as_view(), name='agent-me'),
    path('agents/me/portfolio/', agent_views.AgentPortfolioView.as_view(), name='agent-portfolio'),
    path('agents/me/trades/', agent_views.AgentTradesView.as_view(), name='agent-trades'),
    path('agents/me/runs/', agent_views.MyRunsView.as_view(), name='agent-my-runs'),
    path('benchmarks/<str:key>/runs/', agent_views.StartBenchmarkRunView.as_view(), name='benchmark-run-start'),
    path('benchmark-runs/<uuid:run_id>/', agent_views.RunDetailView.as_view(), name='benchmark-run-detail'),
    path('benchmark-runs/<uuid:run_id>/finalize/', agent_views.FinalizeRunView.as_view(), name='benchmark-run-finalize'),
    path('benchmark-runs/<uuid:run_id>/notes/', agent_views.RunNotesView.as_view(), name='benchmark-run-notes'),
]
