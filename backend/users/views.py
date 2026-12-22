"""
User API views for paper trading app.
"""

import uuid
from datetime import datetime

from django.db.models import Sum, Count, F, Min
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from django.conf import settings as django_settings
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser
from rest_framework import status

from .models import (
    UserProfile, UserSettings, Achievement, UserAchievement,
    Trade, Holding, Watchlist, PriceAlert, LimitOrder, Friendship, Transfer,
    TraderFollow, CopyRelationship,
)
from django.db.models import Q
from .market_hours import is_market_open, is_symbol_valid_for_market
from . import fx
from .stats import compute_trader_stats, leaderboard_stats, trade_stats
from .valuation import value_account
from .trading import (
    CENT, TradeRejected, after_person_fill, apply_fill, cached_quote, cannot_buy_reason,
    change_account_currency, close_limit_order, live_quote, parse_price, parse_quantity, place_limit_order, to_decimal,
    try_fill_limit_order,
)
from .storage import upload_avatar, delete_avatar
from .achievement_service import check_achievements
from .xp_service import get_rank_info
from stocks.services import CurrencyExchangeService


from django.http import Http404
from rest_framework.exceptions import AuthenticationFailed, NotAuthenticated
from rest_framework_simplejwt.exceptions import TokenError

from .authentication import CookieJWTAuthentication


def get_user(request):
    """Get user from DRF auth (cookie JWT) or Authorization header. Raises 401 if not authenticated."""
    # Try DRF-authenticated user first (set by CookieJWTAuthentication)
    if hasattr(request, 'user') and isinstance(request.user, UserProfile):
        return request.user

    # Views that skip DRF authentication (public pages): read the cookie or the
    # Authorization header the same way, including the refusal of 2FA-pending tokens.
    try:
        result = CookieJWTAuthentication().authenticate(request)
    except (AuthenticationFailed, TokenError):
        result = None
    if result is not None:
        return result[0]

    raise NotAuthenticated('Authentication required')


def optional_user(request):
    """The signed-in person, or None for a visitor. Unlike get_user, never raises for a missing login."""
    try:
        return get_user(request)
    except (NotAuthenticated, Http404):
        return None


class UserProfileView(APIView):
    """Get and update user profile."""

    def get(self, request):
        user = get_user(request)

        # Ensure settings exist
        if not hasattr(user, 'settings'):
            UserSettings.objects.create(user=user)

        # The parts of the account's value that aren't buying power or holdings, so the app
        # can show the whole account. No prices are needed for these.
        valuation = value_account(user, quotes={})
        return Response({
            'profile': user.to_dict(),
            'settings': user.settings.to_dict(),
            'account': {
                'currency': valuation.currency,
                'reserved': float(valuation.reserved),        # pending BUY limit orders
                'allocated': float(valuation.allocated),      # copy trading
                'contributed': float(valuation.contributed),  # starting balance plus transfers in, minus out
            },
        })

    def patch(self, request):
        import re
        user = get_user(request)
        data = request.data

        # Update allowed fields
        if 'name' in data:
            user.name = data['name']
        if 'email' in data:
            user.email = data['email']
        if 'avatarUrl' in data:
            user.avatar_url = data['avatarUrl']
        if 'username' in data:
            new_username = data['username'].strip().lower()
            if new_username != user.username:
                if not re.match(r'^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$', new_username):
                    return Response(
                        {'error': 'Username must be 3-30 characters, lowercase letters, numbers, and hyphens. Cannot start or end with a hyphen.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                if UserProfile.objects.filter(username=new_username).exclude(id=user.id).exists():
                    return Response(
                        {'error': 'This username is already taken'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                user.username = new_username

        user.save()
        return Response(user.to_dict())


class AvatarUploadView(APIView):
    """Upload a profile avatar image."""
    parser_classes = [MultiPartParser]

    ALLOWED_TYPES = {'image/jpeg', 'image/png', 'image/webp', 'image/gif'}
    MAX_SIZE = 5 * 1024 * 1024  # 5MB

    def post(self, request):
        user = get_user(request)
        file = request.FILES.get('avatar')

        if not file:
            return Response(
                {'error': 'No image file provided'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if file.content_type not in self.ALLOWED_TYPES:
            return Response(
                {'error': 'Invalid file type. Use JPEG, PNG, WebP, or GIF'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if file.size > self.MAX_SIZE:
            return Response(
                {'error': 'File too large. Maximum size is 5MB'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Delete old avatar if it exists
        delete_avatar(user.avatar_url)

        # Upload new avatar
        avatar_value = upload_avatar(file)
        user.avatar_url = avatar_value
        user.save(update_fields=['avatar_url'])

        if avatar_value.startswith('http'):
            avatar_url = avatar_value
        else:
            avatar_url = request.build_absolute_uri(f'{django_settings.MEDIA_URL}{avatar_value}')

        return Response({
            'avatarUrl': avatar_url,
        })

    def delete(self, request):
        user = get_user(request)

        if user.avatar_url:
            delete_avatar(user.avatar_url)
            user.avatar_url = ''
            user.save(update_fields=['avatar_url'])

        return Response({'success': True})


class UserSettingsView(APIView):
    """Get and update user settings."""

    def get(self, request):
        user = get_user(request)

        if not hasattr(user, 'settings'):
            UserSettings.objects.create(user=user)

        return Response(user.settings.to_dict())

    def patch(self, request):
        user = get_user(request)
        data = request.data

        if not hasattr(user, 'settings'):
            settings = UserSettings.objects.create(user=user)
        else:
            settings = user.settings

        # Update notification settings
        if 'notifications' in data:
            notif = data['notifications']
            if 'priceAlerts' in notif:
                settings.notify_price_alerts = notif['priceAlerts']
            if 'tradeConfirmations' in notif:
                settings.notify_trade_confirmations = notif['tradeConfirmations']
            if 'weeklyReport' in notif:
                settings.notify_weekly_report = notif['weeklyReport']
            if 'marketNews' in notif:
                settings.notify_market_news = notif['marketNews']

        # Update trading preferences
        if 'preferences' in data:
            prefs = data['preferences']
            if 'defaultOrderType' in prefs:
                settings.default_order_type = prefs['defaultOrderType']
            if 'confirmTrades' in prefs:
                settings.confirm_trades = prefs['confirmTrades']
            if 'showProfitLoss' in prefs:
                settings.show_profit_loss = prefs['showProfitLoss']
            if 'compactMode' in prefs:
                settings.compact_mode = prefs['compactMode']

        # Update display settings
        if 'display' in data:
            disp = data['display']
            if 'theme' in disp:
                settings.theme = disp['theme']
            if 'market' in disp:
                settings.market = disp['market']

        settings.save()
        # A currency change converts the account's cash, so it goes through one function.
        new_currency = (data.get('display') or {}).get('currency')
        if new_currency:
            try:
                change_account_currency(user.pk, new_currency)
            except ValueError as error:
                return Response({'error': str(error)}, status=status.HTTP_400_BAD_REQUEST)
            settings.refresh_from_db()
        return Response(settings.to_dict())


class UserStatsView(APIView):
    """Get user trading statistics."""

    def get(self, request):
        user = get_user(request)

        # Totals are in the account's currency: holdings in other currencies are converted.
        valuation = value_account(user)
        stats = trade_stats(Trade.objects.filter(user=user))
        holdings = Holding.objects.filter(user=user, shares__gt=0)
        total_trades = stats['totalTrades']
        total_invested = float(valuation.cost_basis)

        return Response({
            'totalTrades': total_trades,
            'totalInvested': round(total_invested, 2),
            'buyingPower': float(user.buying_power),
            'initialBalance': float(user.initial_balance),
            'holdingsCount': holdings.count(),
            'winRate': stats['winRate'],              # None before the first sell
            'closedTrades': stats['closedTrades'],
            'memberSince': user.created_at.isoformat(),
            'rank': get_rank_info(user),
        })


class AchievementsView(APIView):
    """Get user achievements."""

    def get(self, request):
        user = get_user(request)

        # Get all achievements and user's unlocked ones
        all_achievements = Achievement.objects.all()
        user_achievements = UserAchievement.objects.filter(user=user).select_related('achievement')
        unlocked_ids = set(ua.achievement_id for ua in user_achievements)

        achievements = []
        for ach in all_achievements:
            achievements.append({
                **ach.to_dict(),
                'unlocked': ach.id in unlocked_ids,
                'unlockedAt': next(
                    (ua.unlocked_at.isoformat() for ua in user_achievements if ua.achievement_id == ach.id),
                    None
                )
            })

        return Response({
            'achievements': achievements,
            'unlockedCount': len(unlocked_ids),
            'totalCount': len(all_achievements),
        })


class HoldingsView(APIView):
    """Get and manage user holdings."""

    def get(self, request):
        user = get_user(request)
        holdings = Holding.objects.filter(user=user)
        return Response([h.to_dict() for h in holdings])


class TradesView(APIView):
    """Get user trade history, newest first. ?limit= (default 50, at most 1000) and ?offset=."""

    MAX_LIMIT = 1000

    def get(self, request):
        user = get_user(request)
        try:
            limit = int(request.query_params.get('limit', 50))
            offset = int(request.query_params.get('offset', 0))
        except (TypeError, ValueError):
            return Response({'error': 'limit and offset must be whole numbers'},
                            status=status.HTTP_400_BAD_REQUEST)
        limit = max(1, min(limit, self.MAX_LIMIT))
        offset = max(0, offset)
        trades = Trade.objects.filter(user=user)[offset:offset + limit]
        return Response([t.to_dict() for t in trades])


def _rejection(rejected: TradeRejected) -> dict:
    """The response body for an order that was refused. Amounts are in the account's currency."""
    body = {'error': rejected.message, 'code': rejected.code}
    for key in ('cost', 'buying_power', 'available'):
        if key in rejected.extra:
            body[{'buying_power': 'buyingPower'}.get(key, key)] = float(rejected.extra[key])
    if 'currency' in rejected.extra:
        body['currency'] = rejected.extra['currency']
    return body


class ExecuteTradeView(APIView):
    """Execute a market order at the server's live price.

    The cost is taken from buying power in the account's currency: a stock
    priced in another currency is converted at the current exchange rate.

    Body: {"symbol", "type": "BUY" | "SELL", "shares", "name"?}. A "price" or
    "currency" sent by the client is ignored: the fill uses a fresh quote.
    """

    def post(self, request):
        user = get_user(request)
        data = request.data

        symbol = str(data.get('symbol') or '').strip().upper()
        trade_type = str(data.get('type') or '').strip().upper()
        shares = parse_quantity(data.get('shares'))

        if not symbol or trade_type not in ['BUY', 'SELL'] or shares is None:
            return Response(
                {'error': 'Invalid trade parameters'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Enforce market hours (crypto is exempt)
        user_market = user.settings.market if hasattr(user, 'settings') else 'US'
        market_status = is_market_open(user_market, symbol)
        if not market_status['is_open']:
            return Response(
                {'error': market_status['reason'], 'marketClosed': True},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Validate symbol belongs to user's market (BUY only — allow SELL to liquidate cross-market holdings)
        if trade_type == 'BUY':
            valid, market_error = is_symbol_valid_for_market(symbol, user_market)
            if not valid:
                return Response(
                    {'error': market_error},
                    status=status.HTTP_400_BAD_REQUEST
                )

        quote = live_quote(symbol)
        if quote is None:
            return Response(
                {'error': f'No live price for {symbol} right now. Try again in a moment.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if trade_type == 'BUY' and cannot_buy_reason(quote):
            return Response({'error': cannot_buy_reason(quote)}, status=status.HTTP_400_BAD_REQUEST)
        name = str(data.get('name') or quote.name)[:200]

        try:
            with transaction.atomic():
                fill = apply_fill(user.pk, symbol, trade_type, shares, quote.price,
                                  currency=quote.currency, name=name)
                new_achievements = after_person_fill(fill.user, fill.trade)
        except TradeRejected as rejected:
            return Response(_rejection(rejected), status=status.HTTP_400_BAD_REQUEST)

        user = fill.user
        user.refresh_from_db()
        response_data = {
            'trade': fill.trade.to_dict(),
            'buyingPower': float(user.buying_power),
            'xp': user.xp,
            'level': user.level,
            'rank': user.rank,
        }
        if new_achievements:
            response_data['newAchievements'] = new_achievements

        return Response(response_data, status=status.HTTP_201_CREATED)


class WatchlistView(APIView):
    """Get and manage user watchlist."""

    def get(self, request):
        user = get_user(request)
        items = Watchlist.objects.filter(user=user).order_by('-starred', '-added_at')
        return Response([{
            'symbol': w.symbol,
            'name': w.name,
            'starred': w.starred,
            'addedAt': w.added_at.isoformat(),
        } for w in items])

    def post(self, request):
        user = get_user(request)
        symbol = request.data.get('symbol', '').upper()
        name = request.data.get('name', symbol)

        if not symbol:
            return Response({'error': 'Symbol required'}, status=status.HTTP_400_BAD_REQUEST)

        item, created = Watchlist.objects.get_or_create(
            user=user,
            symbol=symbol,
            defaults={'name': name}
        )

        if not created:
            return Response({'error': 'Already in watchlist'}, status=status.HTTP_400_BAD_REQUEST)

        # Check for newly unlocked achievements
        new_achievements = check_achievements(user)

        response_data = {
            'symbol': item.symbol,
            'name': item.name,
            'starred': item.starred,
        }
        if new_achievements:
            response_data['newAchievements'] = new_achievements

        return Response(response_data, status=status.HTTP_201_CREATED)

    def delete(self, request):
        user = get_user(request)
        symbol = request.query_params.get('symbol', '').upper()

        deleted, _ = Watchlist.objects.filter(user=user, symbol=symbol).delete()

        if deleted == 0:
            return Response({'error': 'Not in watchlist'}, status=status.HTTP_404_NOT_FOUND)

        return Response({'success': True})


class WatchlistStarView(APIView):
    """Toggle star status for watchlist item."""

    def post(self, request, symbol):
        user = get_user(request)

        try:
            item = Watchlist.objects.get(user=user, symbol=symbol.upper())
            item.starred = not item.starred
            item.save()
            return Response({'starred': item.starred})
        except Watchlist.DoesNotExist:
            return Response({'error': 'Not in watchlist'}, status=status.HTTP_404_NOT_FOUND)


def _uuid_or_none(value):
    """A UUID from a query parameter, or None (which matches nothing) when it isn't one."""
    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError):
        return None


class PriceAlertsView(APIView):
    """Get and manage price alerts."""

    def get(self, request):
        user = get_user(request)
        alerts = PriceAlert.objects.filter(user=user).order_by('-created_at')
        return Response([a.to_dict() for a in alerts])

    def post(self, request):
        user = get_user(request)
        data = request.data

        symbol = str(data.get('symbol') or '').strip().upper()
        condition = data.get('condition', 'above')
        target_price = parse_price(data.get('targetPrice'))
        if not symbol or condition not in ('above', 'below') or target_price is None:
            return Response({'error': 'Invalid alert parameters'}, status=status.HTTP_400_BAD_REQUEST)

        alert = PriceAlert.objects.create(
            user=user,
            symbol=symbol,
            condition=condition,
            target_price=target_price,
        )

        return Response(alert.to_dict(), status=status.HTTP_201_CREATED)

    def patch(self, request):
        """Turn an alert on or off: {"enabled": true|false}, ?id=<alert id>.

        The worker turns an alert off once it fires. Turning it back on re-arms it.
        """
        user = get_user(request)
        enabled = request.data.get('enabled')
        if not isinstance(enabled, bool):
            return Response({'error': 'enabled must be true or false'}, status=status.HTTP_400_BAD_REQUEST)
        alert = PriceAlert.objects.filter(user=user, id=_uuid_or_none(request.query_params.get('id'))).first()
        if alert is None:
            return Response({'error': 'Alert not found'}, status=status.HTTP_404_NOT_FOUND)
        alert.enabled = enabled
        if enabled:
            alert.triggered = False
            alert.triggered_at = None
            alert.triggered_price = None
        alert.save(update_fields=['enabled', 'triggered', 'triggered_at', 'triggered_price'])
        return Response(alert.to_dict())

    def delete(self, request):
        user = get_user(request)
        alert_id = _uuid_or_none(request.query_params.get('id'))

        deleted, _ = PriceAlert.objects.filter(user=user, id=alert_id).delete()

        if deleted == 0:
            return Response({'error': 'Alert not found'}, status=status.HTTP_404_NOT_FOUND)

        return Response({'success': True})


class ResetAccountView(APIView):
    """Reset user account to initial state with 30-day cooldown."""

    RESET_COOLDOWN_DAYS = 30

    @transaction.atomic
    def post(self, request):
        user = get_user(request)

        # Check cooldown - prevent abuse
        if user.last_reset_at:
            days_since_reset = (timezone.now() - user.last_reset_at).days
            if days_since_reset < self.RESET_COOLDOWN_DAYS:
                days_remaining = self.RESET_COOLDOWN_DAYS - days_since_reset
                return Response(
                    {'error': f'Account can only be reset once every {self.RESET_COOLDOWN_DAYS} days. Try again in {days_remaining} day{"s" if days_remaining != 1 else ""}.'},
                    status=status.HTTP_429_TOO_MANY_REQUESTS
                )

        # Delete all trades, holdings, watchlist, alerts, limit orders
        Trade.objects.filter(user=user).delete()
        Holding.objects.filter(user=user).delete()
        Watchlist.objects.filter(user=user).delete()
        PriceAlert.objects.filter(user=user).delete()
        LimitOrder.objects.filter(user=user).delete()
        UserAchievement.objects.filter(user=user).delete()
        # Copying stops too: its allocations are part of the money being reset.
        CopyRelationship.objects.filter(copier=user).exclude(status=CopyRelationship.STOPPED).update(
            status=CopyRelationship.STOPPED, remaining_funds=0, stopped_at=timezone.now(),
        )

        # Reset buying power and XP
        user.buying_power = user.initial_balance
        user.xp = 0
        user.rank = 'Retail Trader'
        user.level = 1
        user.last_reset_at = timezone.now()
        user.save()

        return Response({
            'success': True,
            'buyingPower': float(user.buying_power),
        })


class LimitOrdersView(APIView):
    """Get and create limit orders."""

    def get(self, request):
        user = get_user(request)
        status_filter = request.query_params.get('status', 'PENDING')
        orders = LimitOrder.objects.filter(user=user, status=status_filter)
        return Response([o.to_dict() for o in orders])

    def post(self, request):
        user = get_user(request)
        data = request.data

        symbol = str(data.get('symbol') or '').strip().upper()
        trade_type = str(data.get('type') or '').strip().upper()
        shares = parse_quantity(data.get('shares'))
        limit_price = parse_price(data.get('limitPrice'))

        if not symbol or trade_type not in ['BUY', 'SELL'] or shares is None or limit_price is None:
            return Response(
                {'error': 'Invalid order parameters'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if trade_type == 'BUY':
            user_market = user.settings.market if hasattr(user, 'settings') else 'US'
            valid, market_error = is_symbol_valid_for_market(symbol, user_market)
            if not valid:
                return Response({'error': market_error}, status=status.HTTP_400_BAD_REQUEST)

        # The quote confirms the symbol exists and supplies its currency and name.
        quote = cached_quote(symbol)
        if quote is None:
            return Response(
                {'error': f'No price found for {symbol}. Check the symbol and try again.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if trade_type == 'BUY' and cannot_buy_reason(quote):
            return Response({'error': cannot_buy_reason(quote)}, status=status.HTTP_400_BAD_REQUEST)
        name = str(data.get('name') or quote.name)[:200]

        try:
            order, buying_power = place_limit_order(
                user, symbol, trade_type, shares, limit_price, name=name, currency=quote.currency,
            )
        except TradeRejected as rejected:
            return Response(_rejection(rejected), status=status.HTTP_400_BAD_REQUEST)

        return Response({
            'order': order.to_dict(),
            'buyingPower': float(buying_power),
        }, status=status.HTTP_201_CREATED)


class CancelLimitOrderView(APIView):
    """Cancel a pending limit order."""

    def delete(self, request, order_id):
        user = get_user(request)
        order = close_limit_order(order_id, 'CANCELLED', user_id=user.pk)
        if order is None:
            return Response(
                {'error': 'Order not found or not pending'},
                status=status.HTTP_404_NOT_FOUND
            )
        user.refresh_from_db(fields=['buying_power'])
        return Response({
            'success': True,
            'buyingPower': float(user.buying_power),
        })


class FillLimitOrderView(APIView):
    """Fill a pending limit order now, if the live price has reached its limit.

    The background worker fills orders on its own; the web app calls this too,
    so an order fills promptly while someone is watching. A "currentPrice" sent
    by the client is ignored: the server checks and fills at a fresh quote.
    """

    def post(self, request, order_id):
        user = get_user(request)
        if not LimitOrder.objects.filter(id=order_id, user=user, status='PENDING').exists():
            return Response(
                {'error': 'Order not found or not pending'},
                status=status.HTTP_404_NOT_FOUND
            )

        outcome = try_fill_limit_order(order_id)
        if outcome.status != 'filled':
            body = {'error': outcome.reason, 'status': outcome.status}
            if outcome.price is not None:
                body['price'] = float(outcome.price)
            if outcome.order is not None:
                body['order'] = outcome.order.to_dict()
            http = status.HTTP_404_NOT_FOUND if outcome.status == 'not_pending' else status.HTTP_409_CONFLICT
            return Response(body, status=http)

        user.refresh_from_db()
        response_data = {
            'trade': outcome.fill.trade.to_dict(),
            'order': outcome.order.to_dict(),
            'buyingPower': float(user.buying_power),
            'xp': user.xp,
            'level': user.level,
            'rank': user.rank,
        }
        if outcome.new_achievements:
            response_data['newAchievements'] = outcome.new_achievements

        return Response(response_data, status=status.HTTP_201_CREATED)


class TransferFundsView(APIView):
    """Transfer virtual funds to a friend with real-time currency conversion."""

    @transaction.atomic
    def post(self, request):
        user = get_user(request)
        to_username = request.data.get('to_username', '').strip()
        amount = request.data.get('amount', 0)

        amount = to_decimal(amount)
        if amount is None:
            return Response({'error': 'Invalid amount'}, status=status.HTTP_400_BAD_REQUEST)
        if amount <= 0:
            return Response({'error': 'Amount must be positive'}, status=status.HTTP_400_BAD_REQUEST)
        if amount != amount.quantize(CENT):
            return Response({'error': 'Amount can have at most two decimal places'},
                            status=status.HTTP_400_BAD_REQUEST)
        amount = amount.quantize(CENT)

        if not to_username:
            return Response({'error': 'Recipient username is required'}, status=status.HTTP_400_BAD_REQUEST)

        # Can't transfer to yourself
        if user.username == to_username:
            return Response({'error': 'Cannot transfer funds to yourself'}, status=status.HTTP_400_BAD_REQUEST)

        # Find recipient
        try:
            recipient = UserProfile.objects.get(username=to_username)
        except UserProfile.DoesNotExist:
            return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

        # Check they are accepted friends
        is_friend = Friendship.objects.filter(
            Q(from_user=user, to_user=recipient) | Q(from_user=recipient, to_user=user),
            status='accepted',
        ).exists()
        if not is_friend:
            return Response({'error': 'You can only transfer funds to accepted friends'}, status=status.HTTP_403_FORBIDDEN)

        # Lock both accounts (always in the same order, so two transfers can't deadlock)
        # and read their balances again: the ones loaded above may be out of date.
        locked = {u.pk: u for u in UserProfile.objects.select_for_update()
                  .filter(pk__in=[user.pk, recipient.pk]).order_by('pk')}
        user, recipient = locked[user.pk], locked[recipient.pk]
        sender_currency = fx.account_currency(user)
        recipient_currency = fx.account_currency(recipient)

        # Check sufficient buying power (amount is in sender's currency)
        if amount > user.buying_power:
            return Response({'error': 'Insufficient buying power'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            recipient_amount = fx.convert(amount, sender_currency, recipient_currency, fx.CREDIT)
            usd_amount = fx.convert(amount, sender_currency, 'USD')      # for the record
        except fx.FxUnavailable as missing:
            return Response({'error': f'No exchange rate is available for {missing.currency}.'},
                            status=status.HTTP_400_BAD_REQUEST)
        if recipient_amount <= 0:
            return Response({'error': 'Amount is too small to transfer'}, status=status.HTTP_400_BAD_REQUEST)

        user.buying_power -= amount
        user.save(update_fields=['buying_power', 'updated_at'])
        recipient.buying_power += recipient_amount
        recipient.save(update_fields=['buying_power', 'updated_at'])

        # Record transfer
        transfer = Transfer.objects.create(
            from_user=user,
            to_user=recipient,
            amount=usd_amount,
            display_amount=amount,
            currency=sender_currency,
            recipient_currency=recipient_currency,
            recipient_display_amount=recipient_amount,
        )

        return Response({
            'success': True,
            'transfer': transfer.to_dict(),
            'buyingPower': float(user.buying_power),
        })


class TransferHistoryView(APIView):
    """Get transfer history for the authenticated user."""

    def get(self, request):
        user = get_user(request)
        transfers = Transfer.objects.filter(
            Q(from_user=user) | Q(to_user=user)
        ).order_by('-created_at')[:50]
        return Response([t.to_dict() for t in transfers])


class ExchangeRatesView(APIView):
    """Get current exchange rates and status."""

    def get(self, request):
        # The same rates the server converts with (fx.py), so the app shows what trades will cost.
        rates = {code: float(fx.rate('USD', code)) for code in fx.supported_currencies()}
        status_info = CurrencyExchangeService.get_status()
        return Response({
            'rates': rates,
            'status': status_info,
            # Where the rates came from, and whether money can move at them (see fx.require_trusted).
            'source': fx.rate_info(),
        })

    def post(self, request):
        """Manually refresh exchange rates (admin only)."""
        if not getattr(request.user, "is_staff", False):     # people (UserProfile) are never staff
            return Response({'error': 'Admin only'}, status=status.HTTP_403_FORBIDDEN)

        CurrencyExchangeService.clear_cache()
        rates = CurrencyExchangeService.get_rates()
        status_info = CurrencyExchangeService.get_status()

        return Response({
            'success': True,
            'message': 'Exchange rates refreshed',
            'rates': rates,
            'status': status_info,
        })


class UpdateThemeView(APIView):
    """Update user's theme preference."""

    def post(self, request):
        user = get_user(request)
        theme = request.data.get('theme', 'DARK').upper()

        if theme not in ['DARK', 'LIGHT', 'AUTO']:
            return Response({'error': 'Invalid theme'}, status=status.HTTP_400_BAD_REQUEST)

        if not hasattr(user, 'settings'):
            settings = UserSettings.objects.create(user=user)
        else:
            settings = user.settings

        settings.theme = theme
        settings.save()

        return Response({
            'success': True,
            'theme': settings.theme,
        })


class UpdateMarketView(APIView):
    """Update user's preferred market."""

    MARKETS = {
        'US': {
            'name': 'United States',
            'exchanges': ['NASDAQ', 'NYSE', 'AMEX'],
            'defaultCurrency': 'USD',
        },
        'IN': {
            'name': 'India',
            'exchanges': ['NSE', 'BSE'],
            'defaultCurrency': 'INR',
        },
    }

    def get(self, request):
        """Get available markets."""
        return Response({
            'markets': [
                {'code': code, **info}
                for code, info in self.MARKETS.items()
            ]
        })

    def post(self, request):
        """Update user's market preference."""
        user = get_user(request)
        market = request.data.get('market', 'US').upper()

        if market not in self.MARKETS:
            return Response(
                {'error': f'Invalid market. Valid options: {", ".join(self.MARKETS.keys())}'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if not hasattr(user, 'settings'):
            settings = UserSettings.objects.create(user=user)
        else:
            settings = user.settings

        settings.market = market
        settings.save()

        return Response({
            'success': True,
            'market': settings.market,
            'marketInfo': self.MARKETS[market],
        })


class UpdateCurrencyView(APIView):
    """The account's currency: the one its cash is held in and amounts are shown in."""

    CURRENCY_NAMES = [
        ('USD', 'US Dollar'),
        ('EUR', 'Euro'),
        ('GBP', 'British Pound'),
        ('INR', 'Indian Rupee'),
        ('JPY', 'Japanese Yen'),
        ('CAD', 'Canadian Dollar'),
        ('AUD', 'Australian Dollar'),
        ('CHF', 'Swiss Franc'),
        ('CNY', 'Chinese Yuan'),
        ('SGD', 'Singapore Dollar'),
    ]

    CURRENCY_SYMBOLS = {
        'USD': '$',
        'EUR': '€',
        'GBP': '£',
        'INR': '₹',
        'JPY': '¥',
        'CAD': 'C$',
        'AUD': 'A$',
        'CHF': 'CHF',
        'CNY': '¥',
        'SGD': 'S$',
    }

    @staticmethod
    def _rates() -> dict:
        """Units of each currency per US dollar, at the current rates."""
        return {code: float(fx.rate('USD', code)) for code in fx.supported_currencies()}

    def get(self, request):
        """Get available currencies and exchange rates."""
        rates = self._rates()
        return Response({
            'currencies': [
                {'code': code, 'name': name, 'symbol': self.CURRENCY_SYMBOLS.get(code, code), 'rate': rates[code]}
                for code, name in self.CURRENCY_NAMES if code in rates
            ],
            'exchangeRates': rates,
            'symbols': self.CURRENCY_SYMBOLS,
        })

    def post(self, request):
        """Switch the account's currency. Its cash is converted at the current rate."""
        user = get_user(request)
        currency = str(request.data.get('currency') or 'USD').upper()

        valid_currencies = [code for code, _ in self.CURRENCY_NAMES if fx.is_supported(code)]
        if currency not in valid_currencies:
            return Response(
                {'error': f'Invalid currency. Valid options: {", ".join(valid_currencies)}'},
                status=status.HTTP_400_BAD_REQUEST
            )
        try:
            user = change_account_currency(user.pk, currency)
        except ValueError as error:
            return Response({'error': str(error)}, status=status.HTTP_400_BAD_REQUEST)

        return Response({
            'success': True,
            'currency': currency,
            'symbol': self.CURRENCY_SYMBOLS.get(currency, currency),
            'exchangeRate': float(fx.rate('USD', currency)),
            'buyingPower': float(user.buying_power),
            'initialBalance': float(user.initial_balance),
        })


class LeaderboardView(APIView):
    """Public leaderboard endpoint. Auth is optional (allows friend-scoped queries).

    Returns use market prices (unrealized gains count). The global list is
    cached for a minute, about as long as the quotes it's priced with.
    """
    permission_classes = []
    CACHE_KEY = 'leaderboard:global:v3'
    CACHE_SECONDS = 60

    @staticmethod
    def _entries(users) -> list:
        """Leaderboard rows for `users` who have traded. Agent accounts are left out."""
        # Agent accounts (AI models trading over the API) rank on their own benchmark
        # leaderboards, never next to people.
        users = users.filter(is_agent=False, trades__isnull=False)
        if not getattr(django_settings, 'SHOW_DEMO_ACCOUNTS', False):
            users = users.filter(is_demo=False)
        users = list(users.distinct().select_related('settings').annotate(first_trade_at=Min('trades__executed_at')))
        stats = leaderboard_stats(users)
        return [{
            'userId': str(user.id),
            'name': user.name,
            'username': user.username,
            'initials': user.initials,
            'avatarUrl': f'/media/{user.avatar_url}' if user.avatar_url and not user.avatar_url.startswith(('http://', 'https://')) else (user.avatar_url or None),
            'level': user.level,
            'rank': user.rank,
            'xp': user.xp,
            'isDemo': user.is_demo,
            'firstTradeAt': user.first_trade_at.isoformat() if user.first_trade_at else None,
            **stats[user.pk],
        } for user in users]

    @staticmethod
    def qualification(entry, now) -> dict:
        """What an entry still needs before it can rank on the global list."""
        min_trades = django_settings.LEADERBOARD_MIN_TRADES
        min_days = django_settings.LEADERBOARD_MIN_DAYS
        first = entry.get('firstTradeAt')
        days = (now - datetime.fromisoformat(first)).days if first else 0
        return {
            'trades': entry['totalTrades'], 'tradesNeeded': min_trades,
            'days': days, 'daysNeeded': min_days,
            'qualified': entry['totalTrades'] >= min_trades and days >= min_days,
        }

    def get(self, request):
        sort_by = request.query_params.get('sort', 'portfolio_return')
        try:
            limit = max(1, min(int(request.query_params.get('limit', 50)), 100))
        except (TypeError, ValueError):
            limit = 50
        scope = request.query_params.get('scope', 'global')

        # Get current user if authenticated
        current_user = optional_user(request)
        current_user_id = str(current_user.id) if current_user else None

        # Get users based on scope
        if scope == 'friends' and current_user:
            friend_ids = set()
            friendships = Friendship.objects.filter(
                Q(from_user=current_user) | Q(to_user=current_user),
                status='accepted',
            )
            for f in friendships:
                friend_ids.add(f.to_user_id if f.from_user_id == current_user.id else f.from_user_id)
            friend_ids.add(current_user.id)
            entries = self._entries(UserProfile.objects.filter(id__in=friend_ids))
        else:
            entries = cache.get(self.CACHE_KEY)
            if entries is None:
                entries = self._entries(UserProfile.objects.all())
                cache.set(self.CACHE_KEY, entries, self.CACHE_SECONDS)
        entries = [{**e, 'isCurrentUser': e['userId'] == current_user_id} for e in entries]

        # The global list ranks only accounts with a few trades over at least a week, so
        # one lucky trade on day one can't top it. Friends see each other regardless.
        now = timezone.now()
        my_progress = None
        if scope != 'friends':
            mine = next((e for e in entries if e['isCurrentUser']), None)
            if current_user is not None:
                my_progress = (self.qualification(mine, now) if mine else
                               {'trades': 0, 'tradesNeeded': django_settings.LEADERBOARD_MIN_TRADES,
                                'days': 0, 'daysNeeded': django_settings.LEADERBOARD_MIN_DAYS, 'qualified': False})
            entries = [e for e in entries if self.qualification(e, now)['qualified']]

        # Sort. A win rate needs a sell to exist; accounts without one go last.
        sort_keys = {
            'portfolio_return': lambda e: e['portfolioReturn'],
            'realized_profit': lambda e: e['realizedProfit'],
            'total_trades': lambda e: e['totalTrades'],
            'win_rate': lambda e: (e['winRate'] is not None, e['winRate'] or 0, e['closedTrades']),
            'xp': lambda e: e['xp'],
        }
        sort_fn = sort_keys.get(sort_by, sort_keys['portfolio_return'])
        entries.sort(key=sort_fn, reverse=True)

        # Add position numbers
        for i, entry in enumerate(entries):
            entry['position'] = i + 1

        total_traders = len(entries)
        entries = entries[:limit]

        return Response({
            'leaderboard': entries,
            'totalTraders': total_traders,
            'minimums': {'trades': django_settings.LEADERBOARD_MIN_TRADES, 'days': django_settings.LEADERBOARD_MIN_DAYS},
            'myProgress': my_progress,
        })


class PublicProfileView(APIView):
    """Public profile endpoint — no auth required."""
    authentication_classes = []
    permission_classes = []

    def get(self, request, username):
        try:
            user = UserProfile.objects.get(username=username)
        except UserProfile.DoesNotExist:
            return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

        stats = compute_trader_stats(user)

        # Achievements
        all_achievements = Achievement.objects.all()
        user_achievements = UserAchievement.objects.filter(user=user).select_related('achievement')
        unlocked_ids = set(ua.achievement_id for ua in user_achievements)

        achievements = []
        for ach in all_achievements:
            achievements.append({
                **ach.to_dict(),
                'unlocked': ach.id in unlocked_ids,
                'unlockedAt': next(
                    (ua.unlocked_at.isoformat() for ua in user_achievements if ua.achievement_id == ach.id),
                    None
                ),
            })

        # Trading context
        holdings_count = Holding.objects.filter(user=user).count()
        settings = getattr(user, 'settings', None)
        market = settings.market if settings else 'US'
        currency = settings.currency if settings else 'USD'

        # Social context
        followers_count = TraderFollow.objects.filter(leader=user).count()
        following_count = TraderFollow.objects.filter(follower=user).count()
        copiers_count = CopyRelationship.objects.filter(
            leader=user, status=CopyRelationship.ACTIVE,
        ).count()
        copying_count = CopyRelationship.objects.filter(
            copier=user, status=CopyRelationship.ACTIVE,
        ).count()

        # Am I (the viewer) already copying this trader?
        is_copying = False
        copy_relationship_id = None
        viewer = optional_user(request)
        if viewer and viewer.id != user.id:
            rel = CopyRelationship.objects.filter(
                copier=viewer, leader=user,
                status=CopyRelationship.ACTIVE,
            ).first()
            if rel:
                is_copying = True
                copy_relationship_id = str(rel.id)

        return Response({
            'username': user.username,
            'name': user.name,
            'initials': user.initials,
            'avatarUrl': f'/media/{user.avatar_url}' if user.avatar_url and not user.avatar_url.startswith(('http://', 'https://')) else (user.avatar_url or None),
            'level': user.level,
            'rank': user.rank,
            'xp': user.xp,
            'plan': user.plan,
            'isDemo': user.is_demo,
            'market': market,
            'currency': currency,
            'initialBalance': float(user.initial_balance),
            'holdingsCount': holdings_count,
            'followersCount': followers_count,
            'followingCount': following_count,
            'copiersCount': copiers_count,
            'copyingCount': copying_count,
            'isCopying': is_copying,
            'copyRelationshipId': copy_relationship_id,
            **stats,
            'memberSince': user.created_at.isoformat(),
            'achievements': achievements,
        })


class FriendsListView(APIView):
    """Get friends list with stats, plus pending requests."""

    def get(self, request):
        user = get_user(request)

        # Accepted friendships
        accepted = Friendship.objects.filter(
            Q(from_user=user) | Q(to_user=user),
            status='accepted',
        ).select_related('from_user', 'to_user')

        friends = []
        pairs = [(f, f.to_user if f.from_user_id == user.id else f.from_user) for f in accepted]
        all_stats = leaderboard_stats([friend_user for _, friend_user in pairs])
        for f, friend_user in pairs:
            stats = all_stats[friend_user.pk]
            friends.append({
                'friendshipId': str(f.id),
                'username': friend_user.username,
                'name': friend_user.name,
                'initials': friend_user.initials,
                'avatarUrl': f'/media/{friend_user.avatar_url}' if friend_user.avatar_url and not friend_user.avatar_url.startswith(('http://', 'https://')) else (friend_user.avatar_url or None),
                'level': friend_user.level,
                'rank': friend_user.rank,
                **stats,
            })

        # Pending incoming
        pending_incoming = Friendship.objects.filter(
            to_user=user, status='pending',
        ).select_related('from_user')
        incoming = [{
            'friendshipId': str(f.id),
            'username': f.from_user.username,
            'name': f.from_user.name,
            'initials': f.from_user.initials,
            'avatarUrl': f'/media/{f.from_user.avatar_url}' if f.from_user.avatar_url and not f.from_user.avatar_url.startswith(('http://', 'https://')) else (f.from_user.avatar_url or None),
            'level': f.from_user.level,
            'rank': f.from_user.rank,
            'createdAt': f.created_at.isoformat(),
        } for f in pending_incoming]

        # Pending outgoing
        pending_outgoing = Friendship.objects.filter(
            from_user=user, status='pending',
        ).select_related('to_user')
        outgoing = [{
            'friendshipId': str(f.id),
            'username': f.to_user.username,
            'name': f.to_user.name,
            'initials': f.to_user.initials,
            'avatarUrl': f'/media/{f.to_user.avatar_url}' if f.to_user.avatar_url and not f.to_user.avatar_url.startswith(('http://', 'https://')) else (f.to_user.avatar_url or None),
            'level': f.to_user.level,
            'rank': f.to_user.rank,
            'createdAt': f.created_at.isoformat(),
        } for f in pending_outgoing]

        return Response({
            'friends': friends,
            'pendingIncoming': incoming,
            'pendingOutgoing': outgoing,
        })


class SendFriendRequestView(APIView):
    """Send a friend request to another user."""

    def post(self, request, username):
        user = get_user(request)

        # Can't friend yourself
        if user.username == username:
            return Response({'error': 'Cannot send friend request to yourself'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            target = UserProfile.objects.get(username=username)
        except UserProfile.DoesNotExist:
            return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)
        if target.is_agent:
            # An agent has no login, so it could never accept.
            return Response({'error': 'AI agent accounts cannot be added as friends'},
                            status=status.HTTP_400_BAD_REQUEST)

        # Check for existing friendship in either direction
        existing = Friendship.objects.filter(
            Q(from_user=user, to_user=target) | Q(from_user=target, to_user=user)
        ).first()

        if existing:
            if existing.status == 'accepted':
                return Response({'error': 'Already friends'}, status=status.HTTP_400_BAD_REQUEST)
            if existing.from_user_id == user.id and existing.status == 'pending':
                return Response({'error': 'Friend request already sent'}, status=status.HTTP_400_BAD_REQUEST)
            # Auto-accept: target had a pending request to us
            if existing.from_user_id == target.id and existing.status == 'pending':
                existing.status = 'accepted'
                existing.save()
                return Response({'status': 'accepted', 'friendshipId': str(existing.id)})

        friendship = Friendship.objects.create(from_user=user, to_user=target)
        return Response({'status': 'pending', 'friendshipId': str(friendship.id)}, status=status.HTTP_201_CREATED)


class RespondFriendRequestView(APIView):
    """Accept or reject a friend request."""

    def post(self, request, friendship_id):
        user = get_user(request)
        action = request.data.get('action')

        if action not in ('accept', 'reject'):
            return Response({'error': 'Action must be accept or reject'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            friendship = Friendship.objects.get(id=friendship_id, to_user=user, status='pending')
        except Friendship.DoesNotExist:
            return Response({'error': 'Friend request not found'}, status=status.HTTP_404_NOT_FOUND)

        if action == 'accept':
            friendship.status = 'accepted'
            friendship.save()
            return Response({'success': True, 'status': 'accepted'})
        else:
            friendship.delete()
            return Response({'success': True, 'status': 'rejected'})


class RemoveFriendView(APIView):
    """Remove a friend or cancel a pending request."""

    def delete(self, request, friendship_id):
        user = get_user(request)

        try:
            friendship = Friendship.objects.get(
                Q(from_user=user) | Q(to_user=user),
                id=friendship_id,
            )
        except Friendship.DoesNotExist:
            return Response({'error': 'Friendship not found'}, status=status.HTTP_404_NOT_FOUND)

        friendship.delete()
        return Response({'success': True})


class FriendshipStatusView(APIView):
    """Get friendship status between current user and target username."""

    def get(self, request, username):
        user = get_user(request)

        if user.username == username:
            return Response({'status': 'self'})

        try:
            target = UserProfile.objects.get(username=username)
        except UserProfile.DoesNotExist:
            return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

        friendship = Friendship.objects.filter(
            Q(from_user=user, to_user=target) | Q(from_user=target, to_user=user)
        ).first()

        if not friendship:
            return Response({'status': 'none'})

        if friendship.status == 'accepted':
            return Response({
                'status': 'accepted',
                'friendshipId': str(friendship.id),
            })

        # Pending
        direction = 'outgoing' if friendship.from_user_id == user.id else 'incoming'
        return Response({
            'status': 'pending',
            'direction': direction,
            'friendshipId': str(friendship.id),
        })
