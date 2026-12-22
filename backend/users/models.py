"""
User models for paper trading app.
"""

import re
import random
import string
from decimal import Decimal

from django.db import models
from django.contrib.auth.hashers import make_password, check_password as django_check_password
from django.core.validators import RegexValidator
from django.utils import timezone
import uuid


class SiteSettings(models.Model):
    """Singleton model for site-wide settings including SMTP configuration."""

    class Meta:
        db_table = 'site_settings'
        verbose_name = 'Site Settings'
        verbose_name_plural = 'Site Settings'

    # Email verification toggle
    email_verification_enabled = models.BooleanField(
        default=False,
        help_text='When enabled, new users must verify their email before logging in.'
    )

    # SMTP settings
    smtp_host = models.CharField(max_length=255, blank=True, default='', help_text='e.g. smtp.gmail.com')
    smtp_port = models.PositiveIntegerField(default=587, help_text='Common ports: 587 (TLS), 465 (SSL), 25')
    smtp_username = models.CharField(max_length=255, blank=True, default='')
    smtp_password = models.CharField(max_length=255, blank=True, default='')
    smtp_use_tls = models.BooleanField(default=True, help_text='Use TLS encryption (recommended for port 587)')
    smtp_use_ssl = models.BooleanField(default=False, help_text='Use SSL encryption (for port 465)')
    smtp_from_email = models.EmailField(blank=True, default='', help_text='From address for outgoing emails')
    smtp_from_name = models.CharField(max_length=100, blank=True, default='Open Papertrade')

    # Maintenance mode
    maintenance_mode = models.BooleanField(
        default=False,
        help_text='When enabled, all users see a maintenance page instead of the app.'
    )
    maintenance_message = models.CharField(
        max_length=500, blank=True,
        default='We are currently undergoing scheduled maintenance. Please check back soon.',
        help_text='Message displayed to users during maintenance.'
    )

    # Contact / social links (shown on maintenance page)
    contact_email = models.EmailField(blank=True, default='', help_text='Support email shown during maintenance')
    contact_github = models.URLField(blank=True, default='', help_text='GitHub repository URL')
    contact_twitter = models.URLField(blank=True, default='', help_text='Twitter / X profile URL')
    contact_discord = models.URLField(blank=True, default='', help_text='Discord invite URL')

    # Frontend URL for verification links
    frontend_url = models.URLField(default='http://localhost:3000', help_text='Frontend URL for email verification links')

    # New user defaults
    default_buying_power = models.DecimalField(
        max_digits=20, decimal_places=2, default=100000.00,
        help_text='Fallback starting buying power when no currency-specific default is set.'
    )
    currency_buying_power = models.JSONField(
        default=dict, blank=True,
        help_text='Per-currency starting buying power, e.g. {"USD": 100000, "INR": 1000000, "EUR": 50000}'
    )

    # Admin-managed exchange rates (fallback when API is unavailable)
    exchange_rates = models.JSONField(
        default=dict, blank=True,
        help_text='Admin-set exchange rates vs USD, e.g. {"EUR": 0.84, "INR": 90.55, "GBP": 0.73}. Used when live API is unavailable.'
    )

    def __str__(self):
        return 'Site Settings'

    def get_buying_power(self, currency='USD'):
        """Return the starting buying power for a given currency."""
        if self.currency_buying_power and currency in self.currency_buying_power:
            return self.currency_buying_power[currency]
        return float(self.default_buying_power)

    def save(self, *args, **kwargs):
        # Ensure only one instance exists
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        """Load the singleton instance, creating with defaults if needed."""
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


USERNAME_VALIDATOR = RegexValidator(
    regex=r'^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$',
    message='Username must be 3-30 characters, lowercase alphanumeric and hyphens, cannot start or end with a hyphen.',
)


def generate_username(name):
    """Generate a username from a display name. Appends random suffix if taken."""
    slug = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')
    if len(slug) < 3:
        slug = slug + '-user'
    slug = slug[:26]  # leave room for suffix

    if not UserProfile.objects.filter(username=slug).exists():
        return slug

    for _ in range(10):
        suffix = ''.join(random.choices(string.ascii_lowercase + string.digits, k=4))
        candidate = f"{slug}-{suffix}"[:30]
        if not UserProfile.objects.filter(username=candidate).exists():
            return candidate

    # Extremely unlikely fallback
    return f"{slug}-{uuid.uuid4().hex[:4]}"[:30]


class UserProfile(models.Model):
    """User profile model."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100)
    username = models.CharField(
        max_length=30, unique=True, blank=True, default='',
        validators=[USERNAME_VALIDATOR],
        help_text='Unique username (3-30 chars, lowercase alphanumeric and hyphens)',
    )
    email = models.EmailField(unique=True)
    password = models.CharField(max_length=128, default='')
    avatar_url = models.CharField(max_length=500, blank=True, default='')

    # Email verification
    is_email_verified = models.BooleanField(default=False)
    email_verification_token = models.CharField(max_length=64, blank=True, default='')
    email_verification_sent_at = models.DateTimeField(blank=True, null=True)

    # Account info
    buying_power = models.DecimalField(max_digits=20, decimal_places=2, default=100000.00)
    initial_balance = models.DecimalField(max_digits=20, decimal_places=2, default=100000.00)

    # Timestamps
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    # Plan
    plan = models.CharField(max_length=20, default='FREE', choices=[
        ('FREE', 'Free'),
        ('PRO', 'Pro'),
        ('PREMIUM', 'Premium'),
    ])

    # Admin
    is_admin = models.BooleanField(default=False)

    # Security - Password
    password_changed_at = models.DateTimeField(blank=True, null=True)
    password_reset_token = models.CharField(max_length=64, blank=True, default='')
    password_reset_sent_at = models.DateTimeField(blank=True, null=True)

    # Security - 2FA
    totp_secret = models.CharField(max_length=255, blank=True, default='')
    is_2fa_enabled = models.BooleanField(default=False)
    backup_codes = models.JSONField(default=list, blank=True)

    # XP & Rank
    xp = models.PositiveIntegerField(default=0)
    rank = models.CharField(max_length=30, default='Retail Trader')
    level = models.PositiveIntegerField(default=1)

    # Reset tracking (prevent abuse)
    last_reset_at = models.DateTimeField(blank=True, null=True)

    # AI-agent sandbox accounts (MCP + benchmarking).
    # When True, this account was created via /api/agents/register/ and
    # represents an AI model instance being benchmarked. is_agent=True
    # accounts are hidden from the public user leaderboard and show up
    # only on the agent leaderboard (see users/agent_views.py).
    is_agent = models.BooleanField(default=False)
    # Free-text label the developer picks: "gpt-4o", "claude-3-5-sonnet",
    # "my-custom-fine-tune". Used for grouping on the agent leaderboard.
    agent_model = models.CharField(max_length=100, blank=True, default='')
    # Made by a seed command to show the app off. Labelled as such wherever other
    # people see it, and left off the leaderboard unless SHOW_DEMO_ACCOUNTS is on.
    is_demo = models.BooleanField(default=False)

    @property
    def is_authenticated(self):
        """Required by DRF when used as request.user."""
        return True

    class Meta:
        db_table = 'user_profiles'

    def __str__(self):
        return f"{self.name} ({self.email})"

    def set_password(self, raw_password):
        self.password = make_password(raw_password)

    def check_password(self, raw_password):
        return django_check_password(raw_password, self.password)

    @property
    def initials(self):
        """Get user initials from name."""
        parts = self.name.split()
        if len(parts) >= 2:
            return f"{parts[0][0]}{parts[1][0]}".upper()
        return self.name[:2].upper() if self.name else "??"

    def to_dict(self):
        return {
            "id": str(self.id),
            "name": self.name,
            "username": self.username,
            "email": self.email,
            "initials": self.initials,
            "avatarUrl": f'/media/{self.avatar_url}' if self.avatar_url and not self.avatar_url.startswith(('http://', 'https://')) else (self.avatar_url or None),
            "buyingPower": float(self.buying_power),
            "initialBalance": float(self.initial_balance),
            "plan": self.plan,
            "passwordChangedAt": self.password_changed_at.isoformat() if self.password_changed_at else None,
            "is2faEnabled": self.is_2fa_enabled,
            "xp": self.xp,
            "rank": self.rank,
            "level": self.level,
            "isAdmin": self.is_admin,
            "createdAt": self.created_at.isoformat(),
            "updatedAt": self.updated_at.isoformat(),
        }


class UserSettings(models.Model):
    """User settings and preferences."""
    user = models.OneToOneField(UserProfile, on_delete=models.CASCADE, related_name='settings')

    # Notification settings
    notify_price_alerts = models.BooleanField(default=True)
    notify_trade_confirmations = models.BooleanField(default=True)
    notify_weekly_report = models.BooleanField(default=False)
    notify_market_news = models.BooleanField(default=True)

    # Trading preferences
    default_order_type = models.CharField(max_length=10, default='MARKET', choices=[
        ('MARKET', 'Market'),
        ('LIMIT', 'Limit'),
    ])
    confirm_trades = models.BooleanField(default=True)
    show_profit_loss = models.BooleanField(default=True)
    compact_mode = models.BooleanField(default=False)

    # Display preferences
    theme = models.CharField(max_length=10, default='DARK', choices=[
        ('DARK', 'Dark'),
        ('LIGHT', 'Light'),
        ('AUTO', 'Auto'),
    ])
    currency = models.CharField(max_length=3, default='USD', choices=[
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
    ])

    # Market preference
    market = models.CharField(max_length=10, default='US', choices=[
        ('US', 'United States'),
        ('IN', 'India (NSE/BSE)'),
    ])

    class Meta:
        db_table = 'user_settings'

    def to_dict(self):
        return {
            "notifications": {
                "priceAlerts": self.notify_price_alerts,
                "tradeConfirmations": self.notify_trade_confirmations,
                "weeklyReport": self.notify_weekly_report,
                "marketNews": self.notify_market_news,
            },
            "preferences": {
                "defaultOrderType": self.default_order_type,
                "confirmTrades": self.confirm_trades,
                "showProfitLoss": self.show_profit_loss,
                "compactMode": self.compact_mode,
            },
            "display": {
                "theme": self.theme,
                "currency": self.currency,
                "market": self.market,
            }
        }


class Achievement(models.Model):
    """Achievement definitions."""
    id = models.CharField(max_length=50, primary_key=True)
    name = models.CharField(max_length=100)
    description = models.TextField()
    icon = models.CharField(max_length=10)  # Emoji
    requirement_type = models.CharField(max_length=50)  # e.g., 'trades_count', 'profit_amount'
    requirement_value = models.IntegerField()

    class Meta:
        db_table = 'achievements'

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "icon": self.icon,
        }


class UserAchievement(models.Model):
    """User's unlocked achievements."""
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='achievements')
    achievement = models.ForeignKey(Achievement, on_delete=models.CASCADE)
    unlocked_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'user_achievements'
        unique_together = ['user', 'achievement']


class Trade(models.Model):
    """User trades/transactions."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='trades')

    symbol = models.CharField(max_length=20)
    name = models.CharField(max_length=200, blank=True)
    trade_type = models.CharField(max_length=4, choices=[('BUY', 'Buy'), ('SELL', 'Sell')])
    shares = models.DecimalField(max_digits=20, decimal_places=8)
    price = models.DecimalField(max_digits=20, decimal_places=6)
    total = models.DecimalField(max_digits=20, decimal_places=2)
    currency = models.CharField(max_length=3, default='USD', help_text='Currency the price/total are denominated in')
    # What the trade moved in the account's own currency: `total` converted at the
    # rate when it filled. Empty on trades made before conversion existed.
    settled_amount = models.DecimalField(max_digits=20, decimal_places=2, null=True, blank=True)
    settled_currency = models.CharField(max_length=3, blank=True, default='')

    executed_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'trades'
        ordering = ['-executed_at']

    def to_dict(self):
        return {
            "id": str(self.id),
            "symbol": self.symbol,
            "name": self.name,
            "type": self.trade_type,
            "shares": float(self.shares),
            "price": float(self.price),
            "total": float(self.total),
            "currency": self.currency,
            "settledAmount": float(self.settled_amount) if self.settled_amount is not None else None,
            "settledCurrency": self.settled_currency or None,
            "executedAt": self.executed_at.isoformat(),
        }


class Holding(models.Model):
    """User's current holdings."""
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='holdings')
    symbol = models.CharField(max_length=20)
    name = models.CharField(max_length=200, blank=True)
    shares = models.DecimalField(max_digits=20, decimal_places=8)
    avg_cost = models.DecimalField(max_digits=20, decimal_places=6)
    currency = models.CharField(max_length=3, default='USD', help_text='Currency the avg_cost is denominated in')

    class Meta:
        db_table = 'holdings'
        unique_together = ['user', 'symbol']

    def to_dict(self):
        return {
            "symbol": self.symbol,
            "name": self.name,
            "shares": float(self.shares),
            "avgCost": float(self.avg_cost),
            "currency": self.currency,
        }


class Watchlist(models.Model):
    """User's watchlist items."""
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='watchlist')
    symbol = models.CharField(max_length=20)
    name = models.CharField(max_length=200, blank=True)
    starred = models.BooleanField(default=False)
    added_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'watchlist'
        unique_together = ['user', 'symbol']


class PriceAlert(models.Model):
    """User's price alerts."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='alerts')
    symbol = models.CharField(max_length=20)
    condition = models.CharField(max_length=10, choices=[('above', 'Above'), ('below', 'Below')])
    target_price = models.DecimalField(max_digits=20, decimal_places=6)
    enabled = models.BooleanField(default=True)
    triggered = models.BooleanField(default=False)
    triggered_at = models.DateTimeField(null=True, blank=True, help_text='When the worker saw the price cross the target.')
    triggered_price = models.DecimalField(max_digits=20, decimal_places=6, null=True, blank=True,
                                          help_text='The price that crossed the target.')
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'price_alerts'

    def to_dict(self):
        return {
            "id": str(self.id),
            "symbol": self.symbol,
            "condition": self.condition,
            "targetPrice": float(self.target_price),
            "enabled": self.enabled,
            "triggered": self.triggered,
            "triggeredAt": self.triggered_at.isoformat() if self.triggered_at else None,
            "triggeredPrice": float(self.triggered_price) if self.triggered_price is not None else None,
        }


class Friendship(models.Model):
    """Friend relationships between users."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    from_user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='friendships_sent')
    to_user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='friendships_received')
    status = models.CharField(max_length=10, default='pending', choices=[
        ('pending', 'Pending'),
        ('accepted', 'Accepted'),
        ('rejected', 'Rejected'),
    ])
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'friendships'
        unique_together = ['from_user', 'to_user']

    def __str__(self):
        return f"{self.from_user.username} -> {self.to_user.username} ({self.status})"

    def _user_summary(self, user):
        return {
            'username': user.username,
            'name': user.name,
            'initials': user.initials,
            'avatarUrl': f'/media/{user.avatar_url}' if user.avatar_url and not user.avatar_url.startswith(('http://', 'https://')) else (user.avatar_url or None),
            'level': user.level,
            'rank': user.rank,
        }

    def to_dict(self):
        return {
            'id': str(self.id),
            'fromUser': self._user_summary(self.from_user),
            'toUser': self._user_summary(self.to_user),
            'status': self.status,
            'createdAt': self.created_at.isoformat(),
        }


class LimitOrder(models.Model):
    """Limit orders that execute when price conditions are met."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='limit_orders')
    symbol = models.CharField(max_length=20)
    name = models.CharField(max_length=200, blank=True)
    trade_type = models.CharField(max_length=4, choices=[('BUY', 'Buy'), ('SELL', 'Sell')])
    shares = models.DecimalField(max_digits=20, decimal_places=8)
    limit_price = models.DecimalField(max_digits=20, decimal_places=6)
    currency = models.CharField(max_length=3, default='USD')
    # Buying power set aside for a pending BUY, in the account's currency. Empty on
    # SELL orders and on orders placed before conversion existed.
    reserved_amount = models.DecimalField(max_digits=20, decimal_places=2, null=True, blank=True)
    status = models.CharField(max_length=10, default='PENDING', choices=[
        ('PENDING', 'Pending'), ('FILLED', 'Filled'),
        ('CANCELLED', 'Cancelled'), ('EXPIRED', 'Expired'),
    ])
    created_at = models.DateTimeField(default=timezone.now)
    filled_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'limit_orders'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.trade_type} {self.shares} {self.symbol} @ {self.limit_price}"

    def to_dict(self):
        return {
            "id": str(self.id),
            "type": self.trade_type,
            "orderType": "LIMIT",
            "symbol": self.symbol,
            "name": self.name,
            "shares": float(self.shares),
            "price": float(self.limit_price),
            "currency": self.currency,
            "reservedAmount": float(self.reserved_amount) if self.reserved_amount is not None else None,
            "status": self.status,
            "createdAt": self.created_at.isoformat(),
            "filledAt": self.filled_at.isoformat() if self.filled_at else None,
            "expiresAt": self.expires_at.isoformat() if self.expires_at else None,
        }


class PortfolioSnapshot(models.Model):
    """One account's value at the end of a day, taken by the background worker.

    Amounts are in the account's currency (UserSettings.currency), like buying
    power. `contributed` is the starting balance plus transfers received minus
    transfers sent, so the return excludes money moved between friends.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='snapshots')
    date = models.DateField(help_text='The day this snapshot closes (New York date).')
    currency = models.CharField(max_length=3, default='USD')
    cash = models.DecimalField(max_digits=20, decimal_places=2, help_text='Buying power.')
    reserved = models.DecimalField(max_digits=20, decimal_places=2, default=0,
                                   help_text='Set aside for pending BUY limit orders.')
    allocated = models.DecimalField(max_digits=20, decimal_places=2, default=0,
                                    help_text='Set aside for copy trading.')
    holdings_value = models.DecimalField(max_digits=20, decimal_places=2,
                                         help_text='Holdings at market prices, converted to the account currency.')
    cost_basis = models.DecimalField(max_digits=20, decimal_places=2, default=0)
    total_value = models.DecimalField(max_digits=20, decimal_places=2)
    contributed = models.DecimalField(max_digits=20, decimal_places=2)
    prices_missing = models.JSONField(default=list, blank=True,
                                      help_text='Symbols valued at cost because no price was available.')
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'portfolio_snapshots'
        ordering = ['-date']
        constraints = [
            models.UniqueConstraint(fields=['user', 'date'], name='one_snapshot_per_user_per_day'),
        ]
        indexes = [models.Index(fields=['date'])]

    def __str__(self):
        return f"{self.user.username} {self.date}: {self.total_value} {self.currency}"

    @property
    def return_pct(self) -> float:
        if self.contributed <= 0:
            return 0.0
        return float((self.total_value - self.contributed) / self.contributed * 100)

    def to_dict(self):
        return {
            "date": self.date.isoformat(),
            "currency": self.currency,
            "cash": float(self.cash),
            "reserved": float(self.reserved),
            "allocated": float(self.allocated),
            "holdingsValue": float(self.holdings_value),
            "costBasis": float(self.cost_basis),
            "totalValue": float(self.total_value),
            "contributed": float(self.contributed),
            "returnPct": round(self.return_pct, 2),
            "pricesMissing": self.prices_missing,
        }


class Transfer(models.Model):
    """Peer-to-peer virtual fund transfers between friends."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    from_user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='transfers_sent')
    to_user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='transfers_received')
    amount = models.DecimalField(max_digits=20, decimal_places=2, help_text='Amount in USD')
    display_amount = models.DecimalField(max_digits=20, decimal_places=2, help_text='Amount in sender currency')
    currency = models.CharField(max_length=3, default='USD', help_text='Sender currency code')
    recipient_currency = models.CharField(max_length=3, default='USD', help_text='Recipient currency code')
    recipient_display_amount = models.DecimalField(max_digits=20, decimal_places=2, default=0, help_text='Amount displayed in recipient currency')
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'transfers'
        ordering = ['-created_at']

    def to_dict(self):
        return {
            'id': str(self.id),
            'fromUser': self.from_user.username,
            'toUser': self.to_user.username,
            'amountUSD': float(self.amount),  # Actual USD value transferred
            'senderDisplayAmount': float(self.display_amount),  # What sender entered
            'senderCurrency': self.currency,  # Sender's currency code
            'recipientDisplayAmount': float(self.recipient_display_amount),  # What recipient sees
            'recipientCurrency': self.recipient_currency,  # Recipient's currency code
            'createdAt': self.created_at.isoformat(),
        }


class APIKey(models.Model):
    """API key for programmatic access."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='api_keys')
    name = models.CharField(max_length=100)
    key_prefix = models.CharField(max_length=8)
    key_hash = models.CharField(max_length=128)
    is_active = models.BooleanField(default=True)
    last_used_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'api_keys'
        ordering = ['-created_at']

    def to_dict(self):
        return {
            "id": str(self.id),
            "name": self.name,
            "keyPrefix": self.key_prefix,
            "isActive": self.is_active,
            "lastUsedAt": self.last_used_at.isoformat() if self.last_used_at else None,
            "createdAt": self.created_at.isoformat(),
        }


# ── Copy Trading / Social Follow ────────────────────────────────

class TraderFollow(models.Model):
    """Lightweight one-directional follow for the social feed."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    follower = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='following')
    leader = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='followers')
    feed_delay = models.CharField(max_length=4, choices=[
        ('NONE', 'None'), ('1H', '1 Hour'), ('24H', '24 Hours'),
    ], default='1H')
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'trader_follows'
        unique_together = ['follower', 'leader']
        ordering = ['-created_at']

    def to_dict(self):
        return {
            "id": str(self.id),
            "follower": {"id": str(self.follower_id), "username": self.follower.username, "name": self.follower.name, "avatarUrl": self.follower.avatar_url},
            "leader": {"id": str(self.leader_id), "username": self.leader.username, "name": self.leader.name, "avatarUrl": self.leader.avatar_url, "isDemo": self.leader.is_demo},
            "feedDelay": self.feed_delay,
            "createdAt": self.created_at.isoformat(),
        }


class CopyRelationship(models.Model):
    """One user (copier) automatically mirrors another user's (leader) trades."""
    ACTIVE = 'ACTIVE'
    PAUSED = 'PAUSED'
    STOPPED = 'STOPPED'
    STATUS_CHOICES = [(ACTIVE, 'Active'), (PAUSED, 'Paused'), (STOPPED, 'Stopped')]

    DELAY_CHOICES = [('NONE', 'None'), ('1H', '1 Hour'), ('6H', '6 Hours'), ('24H', '24 Hours')]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    copier = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='copy_following')
    leader = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='copy_followers')
    status = models.CharField(max_length=7, choices=STATUS_CHOICES, default=ACTIVE)
    allocated_funds = models.DecimalField(max_digits=20, decimal_places=2)
    remaining_funds = models.DecimalField(max_digits=20, decimal_places=2)
    trade_delay = models.CharField(max_length=4, choices=DELAY_CHOICES, default='NONE')
    proportional_sizing = models.BooleanField(default=True)
    max_trade_percent = models.DecimalField(max_digits=5, decimal_places=2, default=25.00)
    copy_sells = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)
    stopped_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'copy_relationships'
        unique_together = ['copier', 'leader']
        ordering = ['-created_at']

    def to_dict(self):
        return {
            "id": str(self.id),
            "copier": {"id": str(self.copier_id), "username": self.copier.username, "name": self.copier.name},
            "leader": {"id": str(self.leader_id), "username": self.leader.username, "name": self.leader.name, "avatarUrl": self.leader.avatar_url, "isDemo": self.leader.is_demo},
            "status": self.status,
            "allocatedFunds": float(self.allocated_funds),
            "remainingFunds": float(self.remaining_funds),
            "tradeDelay": self.trade_delay,
            "proportionalSizing": self.proportional_sizing,
            "maxTradePercent": float(self.max_trade_percent),
            "copySells": self.copy_sells,
            "createdAt": self.created_at.isoformat(),
            "stoppedAt": self.stopped_at.isoformat() if self.stopped_at else None,
        }


class CopyTrade(models.Model):
    """A trade executed (or attempted) on behalf of a copier."""
    PENDING = 'PENDING'
    EXECUTED = 'EXECUTED'
    FAILED = 'FAILED'
    SKIPPED = 'SKIPPED'
    STATUS_CHOICES = [(PENDING, 'Pending'), (EXECUTED, 'Executed'), (FAILED, 'Failed'), (SKIPPED, 'Skipped')]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    copy_relationship = models.ForeignKey(CopyRelationship, on_delete=models.CASCADE, related_name='copy_trades')
    source_trade = models.ForeignKey(Trade, on_delete=models.SET_NULL, null=True, related_name='copied_as')
    executed_trade = models.ForeignKey(Trade, on_delete=models.SET_NULL, null=True, blank=True, related_name='copy_source')
    status = models.CharField(max_length=8, choices=STATUS_CHOICES, default=PENDING)
    failure_reason = models.CharField(max_length=200, blank=True)
    scheduled_at = models.DateTimeField()
    executed_at = models.DateTimeField(null=True, blank=True)
    source_symbol = models.CharField(max_length=20)
    source_trade_type = models.CharField(max_length=4)
    source_shares = models.DecimalField(max_digits=20, decimal_places=8)
    source_price = models.DecimalField(max_digits=20, decimal_places=6)
    copy_shares = models.DecimalField(max_digits=20, decimal_places=8, default=0)
    copy_price = models.DecimalField(max_digits=20, decimal_places=6, null=True, blank=True)

    class Meta:
        db_table = 'copy_trades'
        ordering = ['-scheduled_at']

    def to_dict(self):
        return {
            "id": str(self.id),
            "relationshipId": str(self.copy_relationship_id),
            "sourceTradeId": str(self.source_trade_id) if self.source_trade_id else None,
            "executedTradeId": str(self.executed_trade_id) if self.executed_trade_id else None,
            "status": self.status,
            "failureReason": self.failure_reason,
            "scheduledAt": self.scheduled_at.isoformat(),
            "executedAt": self.executed_at.isoformat() if self.executed_at else None,
            "sourceSymbol": self.source_symbol,
            "sourceTradeType": self.source_trade_type,
            "sourceShares": float(self.source_shares),
            "sourcePrice": float(self.source_price),
            "copyShares": float(self.copy_shares),
            "copyPrice": float(self.copy_price) if self.copy_price else None,
        }


# ── Backtesting: Strategies & Results ────────────────────────────

class Strategy(models.Model):
    """A saved trading strategy — indicators + entry/exit rules + sizing."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='strategies')
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True, default='')
    config = models.JSONField(default=dict, help_text='indicators, entryConditions, exitConditions, positionSizing, etc.')
    is_public = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'backtest_strategies'
        ordering = ['-updated_at']

    def __str__(self):
        return f'{self.name} ({self.owner.username})'

    def to_dict(self):
        return {
            'id': str(self.id),
            'name': self.name,
            'description': self.description,
            'config': self.config,
            'is_public': self.is_public,
            'created_at': self.created_at.isoformat(),
            'updated_at': self.updated_at.isoformat(),
        }


class Backtest(models.Model):
    """A stored backtest run — strategy config snapshot + full results."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='backtests')
    strategy = models.ForeignKey(
        Strategy, on_delete=models.SET_NULL, null=True, blank=True, related_name='backtests'
    )
    strategy_name = models.CharField(max_length=200, help_text='snapshot of strategy name at run time')
    symbol = models.CharField(max_length=32)
    start_date = models.CharField(max_length=10)
    end_date = models.CharField(max_length=10)
    initial_capital = models.DecimalField(max_digits=20, decimal_places=2, default=Decimal('100000.00'))
    config_snapshot = models.JSONField(default=dict, help_text='the strategy config as it was when this backtest ran')
    results = models.JSONField(default=dict, help_text='equityCurve, trades, statistics, monthlyReturns, etc.')
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'backtests'
        ordering = ['-created_at']

    def __str__(self):
        return f'Backtest {self.strategy_name} @ {self.symbol} ({self.created_at:%Y-%m-%d})'

    def to_dict(self):
        return {
            'id': str(self.id),
            'strategy_id': str(self.strategy_id) if self.strategy_id else None,
            'strategy_name': self.strategy_name,
            'symbol': self.symbol,
            'start_date': self.start_date,
            'end_date': self.end_date,
            'initial_capital': float(self.initial_capital),
            'config_snapshot': self.config_snapshot,
            'results': self.results,
            'created_at': self.created_at.isoformat(),
        }


# ── AI Agent Benchmarking (MCP) ─────────────────────────────────

class BenchmarkRun(models.Model):
    """One attempt at a benchmark task by an AI agent.

    The benchmark itself (rules, starting cash, duration, symbol universe,
    scoring formula) is defined in `users/benchmarks/definitions.py` —
    not in the database — so benchmarks are code-versioned. This model is
    just the row that tracks a single agent's attempt at running one.

    Lifecycle:
        pending  → agent created the run but hasn't traded yet
        running  → active, agent making trades
        complete → deadline reached OR agent explicitly finalized
        failed   → hit an error before scoring

    Snapshot fields (`starting_cash`, `benchmark_snapshot`) freeze the
    definition at run creation time so future edits to the benchmark
    catalog can't retroactively change historical scores.
    """
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('running', 'Running'),
        ('complete', 'Complete'),
        ('failed', 'Failed'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    agent = models.ForeignKey(
        UserProfile,
        on_delete=models.CASCADE,
        related_name='benchmark_runs',
        help_text='The sandbox UserProfile (is_agent=True) running this benchmark.',
    )
    benchmark_key = models.CharField(
        max_length=64,
        help_text='Key into users.benchmarks.definitions.BENCHMARKS.',
    )
    # Snapshot of the definition at start time — safe to re-score later
    # even if the benchmark spec is edited.
    benchmark_snapshot = models.JSONField(default=dict)

    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default='pending')
    starting_cash = models.DecimalField(max_digits=20, decimal_places=2, default=100000.00)

    started_at = models.DateTimeField(default=timezone.now)
    ends_at = models.DateTimeField(
        help_text='Deadline. Scoring uses portfolio state at this time '
                  '(or earlier if the agent finalized early).',
    )
    finalized_at = models.DateTimeField(blank=True, null=True)

    # Prices recorded when the run starts, e.g. {"SPY": {"price": 512.3, "at": "..."}}.
    # beat-spy-30d measures SPY's return from here.
    reference_prices = models.JSONField(
        default=dict, blank=True,
        help_text='Reference prices recorded at run start (SPY for beat-spy-30d).',
    )

    # Populated once at finalization by users.benchmarks.scoring.
    final_portfolio_value = models.DecimalField(
        max_digits=20, decimal_places=2, null=True, blank=True,
    )
    final_pnl = models.DecimalField(
        max_digits=20, decimal_places=2, null=True, blank=True,
    )
    final_pnl_pct = models.FloatField(null=True, blank=True)
    final_score = models.FloatField(
        null=True, blank=True,
        help_text='Composite score per the benchmark scoring function. '
                  'Higher is better. May differ from raw P&L when the '
                  'benchmark weights risk / drawdown / consistency.',
    )
    scoring_details = models.JSONField(
        default=dict,
        help_text='Breakdown of how final_score was computed — component '
                  'scores, weights, penalties. Populated by scoring.py.',
    )
    error = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'benchmark_runs'
        ordering = ['-started_at']
        indexes = [
            models.Index(fields=['benchmark_key', '-final_score']),
            models.Index(fields=['agent', '-started_at']),
        ]

    def __str__(self):
        return f'BenchmarkRun {self.benchmark_key} · {self.agent.username} · {self.status}'

    def to_dict(self):
        return {
            'id': str(self.id),
            'agent': {
                'username': self.agent.username,
                'agent_model': self.agent.agent_model,
            },
            'benchmark_key': self.benchmark_key,
            'benchmark_snapshot': self.benchmark_snapshot,
            'status': self.status,
            'starting_cash': float(self.starting_cash),
            'started_at': self.started_at.isoformat(),
            'ends_at': self.ends_at.isoformat(),
            'finalized_at': self.finalized_at.isoformat() if self.finalized_at else None,
            'reference_prices': self.reference_prices,
            'final_portfolio_value': float(self.final_portfolio_value) if self.final_portfolio_value is not None else None,
            'final_pnl': float(self.final_pnl) if self.final_pnl is not None else None,
            'final_pnl_pct': self.final_pnl_pct,
            'final_score': self.final_score,
            'scoring_details': self.scoring_details,
            'error': self.error,
        }


class AgentActionLog(models.Model):
    """Optional structured journal an agent can append to during a run.

    Used for post-hoc analysis of *why* an agent made the trades it did.
    Not required for benchmarking — the trades themselves are the ground
    truth — but useful for developers comparing model reasoning patterns.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    run = models.ForeignKey(
        BenchmarkRun,
        on_delete=models.CASCADE,
        related_name='action_logs',
    )
    ts = models.DateTimeField(default=timezone.now)
    kind = models.CharField(
        max_length=32,
        default='note',
        help_text='e.g. "note", "thesis", "risk-check", "hypothesis"',
    )
    content = models.TextField()

    class Meta:
        db_table = 'agent_action_logs'
        ordering = ['ts']
        indexes = [models.Index(fields=['run', 'ts'])]

    def to_dict(self):
        return {
            'id': str(self.id),
            'ts': self.ts.isoformat(),
            'kind': self.kind,
            'content': self.content,
        }


class ModelConnection(models.Model):
    """The AI model a person has connected to their account (one each).

    Their own provider, model and API key, used for the buy/sell chances shown
    on charts. The key is stored encrypted (see model_connection.py) and is
    never sent back to the browser; `key_hint` is its last four characters.
    """
    user = models.OneToOneField(UserProfile, on_delete=models.CASCADE, related_name='model_connection')
    provider = models.CharField(max_length=20)
    model = models.CharField(max_length=120)
    base_url = models.CharField(max_length=300, blank=True, default='')    # local models only
    api_key_encrypted = models.TextField(blank=True, default='')
    key_hint = models.CharField(max_length=4, blank=True, default='')
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.user.username}: {self.provider}/{self.model}"

    def to_dict(self):
        return {
            'provider': self.provider,
            'model': self.model,
            'baseUrl': self.base_url or None,
            'hasKey': bool(self.api_key_encrypted),
            'keyHint': self.key_hint or None,
            'updatedAt': self.updated_at.isoformat(),
        }


class ModelSignal(models.Model):
    """One answer from a person's connected model: the chance a symbol is higher after a number of trading days.

    `buy_chance` is that chance in percent; the chance of it being lower is the
    rest. Each answer is kept and checked against the real price once the
    days have passed (`went_up`), which gives the model's track record.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='model_signals')
    symbol = models.CharField(max_length=20)
    horizon_days = models.PositiveSmallIntegerField()           # trading days
    buy_chance = models.PositiveSmallIntegerField()             # 1-99
    confidence = models.CharField(max_length=6, default='low')  # low, medium, high: the model's own word
    reasons = models.JSONField(default=list)
    base_rate = models.PositiveSmallIntegerField(null=True, blank=True)   # how often it rose over this horizon, last year
    price = models.DecimalField(max_digits=20, decimal_places=6)          # the close the model saw
    currency = models.CharField(max_length=3, default='USD')
    as_of = models.DateField()                                  # date of that close
    provider = models.CharField(max_length=20)
    model = models.CharField(max_length=120)
    created_at = models.DateTimeField(default=timezone.now)
    # Filled in once `horizon_days` trading days have closed after `as_of`.
    resolved_at = models.DateTimeField(null=True, blank=True)
    price_after = models.DecimalField(max_digits=20, decimal_places=6, null=True, blank=True)
    went_up = models.BooleanField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', 'symbol', 'horizon_days', '-created_at']),
            models.Index(fields=['resolved_at', 'as_of']),
        ]

    def __str__(self):
        return f"{self.symbol} {self.horizon_days}d: buy {self.buy_chance}%"

    @property
    def called_it(self):
        """True/False once resolved: did the side the model favoured happen. None when unresolved or 50/50."""
        if self.went_up is None or self.buy_chance == 50:
            return None
        return (self.buy_chance > 50) == self.went_up

    def to_dict(self):
        return {
            'id': str(self.id),
            'symbol': self.symbol,
            'horizonDays': self.horizon_days,
            'buyChance': self.buy_chance,
            'sellChance': 100 - self.buy_chance,
            'confidence': self.confidence,
            'reasons': self.reasons,
            'baseRate': self.base_rate,
            'price': float(self.price),
            'currency': self.currency,
            'asOf': self.as_of.isoformat(),
            'provider': self.provider,
            'model': self.model,
            'createdAt': self.created_at.isoformat(),
            'resolved': self.resolved_at is not None,
            'priceAfter': float(self.price_after) if self.price_after is not None else None,
            'wentUp': self.went_up,
            'calledIt': self.called_it,
        }


class XpAward(models.Model):
    """One grant of XP. (user, kind, key) is unique, so the same thing is never rewarded twice."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(UserProfile, on_delete=models.CASCADE, related_name='xp_awards')
    kind = models.CharField(max_length=30)          # trade, first_trade, profitable_sell, achievement, steady_month
    key = models.CharField(max_length=100)          # what it was for: a trade, an achievement, a month
    amount = models.PositiveIntegerField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'xp_awards'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(fields=['user', 'kind', 'key'], name='one_xp_award_per_thing'),
        ]

    def __str__(self):
        return f"{self.user_id} +{self.amount} {self.kind} {self.key}"
