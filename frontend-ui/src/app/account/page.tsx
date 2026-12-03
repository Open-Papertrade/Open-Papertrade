"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  User,
  Mail,
  Shield,
  Palette,
  TrendingUp,
  LogOut,
  ChevronRight,
  Check,
  Camera,
  Edit2,
  Award,
  RotateCcw,
  AlertTriangle,
  Loader2,
  X,
  Sun,
  Moon,
  Monitor,
  Lock,
  Smartphone,
  Key,
  Copy,
  Plus,
  Trash2,
  Rocket,
  Flame,
  Briefcase,
  Gem,
  Sunrise,
  Layers,
  Activity,
  Crown,
} from "lucide-react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import { usePortfolio } from "@/context/PortfolioContext";
import { useAuth } from "@/context/AuthContext";
import { APP_CONFIG } from "@/config/app";
import { formatCurrency, formatPercent } from "@/lib/utils";
import {
  userAPI,
  API_HOST,
  type UserProfile,
  type UserSettings,
  type UserStats,
  type Achievement,
  type APIKeyInfo,
  type RankInfo,
} from "@/lib/api";

// Modal Component
function Modal({ isOpen, onClose, title, children }: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-(--z-modal) flex items-center justify-center">
      <div className="absolute inset-0 scrim" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="dialog shadow-none relative w-full max-w-md mx-4 max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-rule">
          <h3 className="text-base font-semibold text-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="btn btn-ghost btn-icon"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

// Available currencies for selection
const AVAILABLE_CURRENCIES = [
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'GBP', name: 'British Pound', symbol: '£' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$' },
];

// Available markets for selection
const AVAILABLE_MARKETS = [
  { code: 'US', name: 'United States', exchanges: ['NASDAQ', 'NYSE'], description: 'US stocks (AAPL, GOOGL, MSFT...)' },
  { code: 'IN', name: 'India', exchanges: ['NSE', 'BSE'], description: 'Indian stocks (RELIANCE, TCS, INFY...)' },
];

// One neutral icon per achievement; anything not listed falls back to the award icon.
const BADGE_ICONS: Record<string, React.ReactNode> = {
  first_trade: <Rocket size={18} />,
  trader_10: <Flame size={18} />,
  trader_50: <Briefcase size={18} />,
  trader_100: <Shield size={18} />,
  profit_1000: <Gem size={18} />,
  profit_10000: <Sunrise size={18} />,
  diversified_5: <Layers size={18} />,
  diversified_10: <TrendingUp size={18} />,
  watchlist_10: <Activity size={18} />,
  early_adopter: <Crown size={18} />,
};

export default function AccountPage() {
  const { refreshPrices, refreshUserData: refreshPortfolio, currency, currencySymbol, setCurrency, market, setMarket, totalPortfolioValue, totalReturns, returnsPercent, buyingPower, applyTheme, updateTradingSettings, updateNotificationSettings } = usePortfolio();
  const { logout } = useAuth();
  const router = useRouter();

  // Loading state
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // User data from API
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [achievementStats, setAchievementStats] = useState({ unlockedCount: 0, totalCount: 0 });

  // Edit state
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editUsername, setEditUsername] = useState("");
  const [usernameError, setUsernameError] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const avatarInputRef = useRef<HTMLInputElement>(null);

  // Modal states
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [showAppearanceModal, setShowAppearanceModal] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);

  // Security modal state
  const [securityView, setSecurityView] = useState<'overview' | 'password' | '2fa-setup' | '2fa-disable' | 'api-keys' | 'api-key-created'>('overview');
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [totpSecret, setTotpSecret] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [disablePassword, setDisablePassword] = useState("");
  const [apiKeys, setApiKeys] = useState<APIKeyInfo[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [createdKey, setCreatedKey] = useState("");
  const [keyCopied, setKeyCopied] = useState(false);

  // Fetch all user data
  const fetchUserData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [profileRes, statsRes, achievementsRes] = await Promise.all([
        userAPI.getProfile(),
        userAPI.getStats(),
        userAPI.getAchievements(),
      ]);

      setProfile(profileRes.profile);
      setSettings(profileRes.settings);
      setEditName(profileRes.profile.name);
      setEditUsername(profileRes.profile.username || '');
      setEditEmail(profileRes.profile.email);
      setStats(statsRes);
      setAchievements(achievementsRes.achievements);
      setAchievementStats({
        unlockedCount: achievementsRes.unlockedCount,
        totalCount: achievementsRes.totalCount,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load account data");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUserData();
  }, [fetchUserData]);

  // Show success message
  const showSuccess = (message: string) => {
    setSuccessMessage(message);
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  // Save profile changes
  const handleSaveProfile = async () => {
    if (!profile) return;

    // Validate username
    if (editUsername && !/^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])?$/.test(editUsername)) {
      setUsernameError("3-30 chars, lowercase letters, numbers, and hyphens only");
      return;
    }
    setUsernameError("");

    setIsSaving(true);
    try {
      const updated = await userAPI.updateProfile({
        name: editName,
        email: editEmail,
        ...(editUsername ? { username: editUsername } : {}),
      } as any);
      setProfile({ ...profile, ...updated });
      setIsEditing(false);
      showSuccess("Profile updated successfully");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setIsSaving(false);
    }
  };

  // Upload avatar
  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !profile) return;

    // Reset input so the same file can be re-selected
    e.target.value = "";

    setIsSaving(true);
    setError(null);
    try {
      const result = await userAPI.uploadAvatar(file);
      setProfile({ ...profile, avatarUrl: result.avatarUrl });
      await refreshPortfolio();
      showSuccess("Profile picture updated");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload image");
    } finally {
      setIsSaving(false);
    }
  };

  // Remove avatar
  const handleAvatarRemove = async () => {
    if (!profile || !profile.avatarUrl) return;

    setIsSaving(true);
    setError(null);
    try {
      await userAPI.removeAvatar();
      setProfile({ ...profile, avatarUrl: null });
      await refreshPortfolio();
      showSuccess("Profile picture removed");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove image");
    } finally {
      setIsSaving(false);
    }
  };

  const handleNotificationToggle = async (key: keyof UserSettings["notifications"]) => {
    if (!settings) return;
    const newValue = !settings.notifications[key];
    const newSettings = {
      ...settings,
      notifications: { ...settings.notifications, [key]: newValue },
    };

    // Sync tradeConfirmations with confirmTrades preference
    if (key === 'tradeConfirmations') {
      newSettings.preferences = { ...newSettings.preferences, confirmTrades: newValue };
    }

    setSettings(newSettings);
    updateNotificationSettings({ [key]: newValue });

    // Also sync confirmTrades preference when tradeConfirmations changes
    if (key === 'tradeConfirmations') {
      updateTradingSettings({ confirmTrades: newValue });
    }

    try {
      const updates: Record<string, unknown> = { notifications: { [key]: newValue } };
      if (key === 'tradeConfirmations') {
        updates.preferences = { confirmTrades: newValue };
      }
      await userAPI.updateSettings(updates as any);
    } catch (err) {
      setSettings(settings);
      updateNotificationSettings({ [key]: settings.notifications[key] });
      if (key === 'tradeConfirmations') {
        updateTradingSettings({ confirmTrades: settings.preferences.confirmTrades });
      }
      setError(err instanceof Error ? err.message : "Failed to update settings");
    }
  };

  // Update preference settings
  const handlePreferenceToggle = async (key: keyof UserSettings["preferences"]) => {
    if (!settings) return;
    const newValue = !settings.preferences[key];
    const newSettings = {
      ...settings,
      preferences: { ...settings.preferences, [key]: newValue },
    };

    // Sync confirmTrades with tradeConfirmations notification
    if (key === 'confirmTrades') {
      newSettings.notifications = { ...newSettings.notifications, tradeConfirmations: newValue as boolean };
    }

    setSettings(newSettings);
    updateTradingSettings({ [key]: newValue });

    if (key === 'confirmTrades') {
      updateNotificationSettings({ tradeConfirmations: newValue as boolean });
    }

    try {
      const updates: Record<string, unknown> = { preferences: { [key]: newValue } };
      if (key === 'confirmTrades') {
        updates.notifications = { tradeConfirmations: newValue };
      }
      await userAPI.updateSettings(updates as any);
    } catch (err) {
      setSettings(settings);
      updateTradingSettings({ [key]: settings.preferences[key] });
      if (key === 'confirmTrades') {
        updateNotificationSettings({ tradeConfirmations: settings.notifications.tradeConfirmations });
      }
      setError(err instanceof Error ? err.message : "Failed to update settings");
    }
  };

  // Update default order type
  const handleOrderTypeChange = async (type: string) => {
    if (!settings) return;
    const newSettings = {
      ...settings,
      preferences: { ...settings.preferences, defaultOrderType: type },
    };
    setSettings(newSettings);
    updateTradingSettings({ defaultOrderType: type });

    try {
      await userAPI.updateSettings({ preferences: { defaultOrderType: type } } as any);
    } catch (err) {
      setSettings(settings);
      updateTradingSettings({ defaultOrderType: settings.preferences.defaultOrderType });
      setError(err instanceof Error ? err.message : "Failed to update settings");
    }
  };

  // Reset account
  const handleResetAccount = async () => {
    setShowResetModal(false);
    setIsSaving(true);
    try {
      await userAPI.resetAccount();
      await fetchUserData();
      refreshPrices();
      refreshPortfolio();
      showSuccess("Account reset successfully");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset account");
    } finally {
      setIsSaving(false);
    }
  };

  // Update theme
  const handleThemeChange = async (theme: 'DARK' | 'LIGHT' | 'AUTO') => {
    if (!settings) return;

    const newSettings = {
      ...settings,
      display: { ...settings.display, theme },
    };
    setSettings(newSettings);
    applyTheme(theme);

    try {
      await userAPI.updateTheme(theme);
      showSuccess(`Theme changed to ${theme.toLowerCase()}`);
    } catch (err) {
      setSettings(settings);
      setError(err instanceof Error ? err.message : "Failed to update theme");
    }
  };

  // Update currency
  const handleCurrencyChange = async (newCurrency: string) => {
    if (!settings) return;

    const oldCurrency = settings.display.currency;
    const newSettings = {
      ...settings,
      display: { ...settings.display, currency: newCurrency },
    };
    setSettings(newSettings);

    try {
      await setCurrency(newCurrency);
      const currencyInfo = AVAILABLE_CURRENCIES.find(c => c.code === newCurrency);
      showSuccess(`Currency changed to ${currencyInfo?.name || newCurrency}`);
    } catch (err) {
      setSettings({ ...settings, display: { ...settings.display, currency: oldCurrency } });
      setError(err instanceof Error ? err.message : "Failed to update currency");
    }
  };

  // Update market
  const handleMarketChange = async (newMarket: string) => {
    if (!settings) return;

    const oldMarket = settings.display.market;
    const newSettings = {
      ...settings,
      display: { ...settings.display, market: newMarket },
    };
    setSettings(newSettings);

    try {
      await setMarket(newMarket);
      const marketInfo = AVAILABLE_MARKETS.find(m => m.code === newMarket);
      showSuccess(`Market changed to ${marketInfo?.name || newMarket}`);
    } catch (err) {
      setSettings({ ...settings, display: { ...settings.display, market: oldMarket } });
      setError(err instanceof Error ? err.message : "Failed to update market");
    }
  };

  // Sign out
  const handleSignOut = async () => {
    await logout();
    router.push("/login");
  };

  // Security handlers
  const resetSecurityState = () => {
    setSecurityView('overview');
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setQrCode("");
    setTotpSecret("");
    setTotpCode("");
    setBackupCodes([]);
    setDisablePassword("");
    setNewKeyName("");
    setCreatedKey("");
    setKeyCopied(false);
  };

  const handleChangePassword = async () => {
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const result = await userAPI.changePassword(currentPassword, newPassword);
      if (profile) {
        setProfile({ ...profile, passwordChangedAt: result.passwordChangedAt });
      }
      setSecurityView('overview');
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showSuccess("Password changed successfully");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change password");
    } finally {
      setIsSaving(false);
    }
  };

  const handleStart2FASetup = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const result = await userAPI.setup2FA();
      setQrCode(result.qrCode);
      setTotpSecret(result.secret);
      setSecurityView('2fa-setup');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start 2FA setup");
    } finally {
      setIsSaving(false);
    }
  };

  const handleVerify2FA = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const result = await userAPI.verify2FA(totpCode);
      setBackupCodes(result.backupCodes);
      if (profile) {
        setProfile({ ...profile, is2faEnabled: true });
      }
      setTotpCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to verify 2FA code");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDisable2FA = async () => {
    setIsSaving(true);
    setError(null);
    try {
      await userAPI.disable2FA(disablePassword);
      if (profile) {
        setProfile({ ...profile, is2faEnabled: false });
      }
      setSecurityView('overview');
      setDisablePassword("");
      showSuccess("Two-factor authentication disabled");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to disable 2FA");
    } finally {
      setIsSaving(false);
    }
  };

  const handleLoadAPIKeys = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const result = await userAPI.getAPIKeys();
      setApiKeys(result.keys);
      setSecurityView('api-keys');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load API keys");
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateAPIKey = async () => {
    if (!newKeyName.trim()) {
      setError("API key name is required");
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const result = await userAPI.createAPIKey(newKeyName.trim());
      setCreatedKey(result.fullKey || "");
      setNewKeyName("");
      setSecurityView('api-key-created');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create API key");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRevokeAPIKey = async (keyId: string) => {
    if (!confirm("Are you sure you want to revoke this API key?")) return;
    setError(null);
    try {
      await userAPI.revokeAPIKey(keyId);
      setApiKeys(apiKeys.filter(k => k.id !== keyId));
      showSuccess("API key revoked");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke API key");
    }
  };

  const handleCopyKey = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setKeyCopied(true);
    setTimeout(() => setKeyCopied(false), 2000);
  };

  // Format account age
  const formatAccountAge = (dateString: string) => {
    const created = new Date(dateString);
    const now = new Date();
    const days = Math.floor((now.getTime() - created.getTime()) / (1000 * 60 * 60 * 24));
    if (days < 1) return "Today";
    if (days === 1) return "1 day";
    if (days < 30) return `${days} days`;
    const months = Math.floor(days / 30);
    return months === 1 ? "1 month" : `${months} months`;
  };

  // Format member since date
  const formatMemberSince = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  };

  if (isLoading) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main items-center justify-center">
          <span role="status" aria-label="Loading account">
            <Loader2 aria-hidden="true" className="w-8 h-8 animate-spin text-accent" />
          </span>
        </main>
      </div>
    );
  }

  if (!profile || !settings || !stats) {
    return (
      <div className="app-shell">
        <Sidebar />
        <main className="app-main items-center justify-center">
          <div className="empty" role="alert">
            <AlertTriangle size={28} aria-hidden="true" className="text-muted mb-1" />
            <p className="empty-title">{error || "Failed to load account data"}</p>
            <button
              type="button"
              onClick={fetchUserData}
              className="btn btn-primary mt-3"
            >
              Retry
            </button>
          </div>
        </main>
      </div>
    );
  }

  // Share of the way to the next rank, for the progress bar.
  const rankPercent = stats.rank?.nextRank
    ? Math.min(100, (stats.rank.xp / stats.rank.nextRank.xpRequired) * 100)
    : 100;

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Account"
          subtitle="Manage your profile and preferences"
        />

        {/* Success Message */}
        {successMessage && (
          <div className="notice notice-success items-center" role="status">
            <Check size={16} aria-hidden="true" className="text-success shrink-0" />
            <span className="font-medium">{successMessage}</span>
          </div>
        )}

        {/* Error Message */}
        {error && (
          <div className="notice notice-error items-center" role="alert">
            <span className="flex-1 min-w-0">{error}</span>
            <button type="button" onClick={() => setError(null)} className="btn btn-ghost btn-sm shrink-0">Dismiss</button>
          </div>
        )}

        <div className="flex flex-col xl:flex-row gap-6">
          {/* Left Column - Profile & Stats */}
          <div className="flex-1 min-w-0 flex flex-col gap-5">
            {/* Profile Card */}
            <section className="panel" aria-labelledby="acct-profile">
              <div className="panel-head px-5">
                <h2 id="acct-profile" className="panel-title">
                  Profile
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditing(!isEditing);
                    if (!isEditing) {
                      setEditName(profile.name);
                      setEditUsername(profile.username || '');
                      setEditEmail(profile.email);
                      setUsernameError("");
                    }
                  }}
                  className="btn btn-secondary btn-sm"
                >
                  <Edit2 size={13} aria-hidden="true" />
                  {isEditing ? "Cancel" : "Edit"}
                </button>
              </div>

              <div className="p-5 flex flex-col sm:flex-row items-start gap-6">
                {/* Avatar */}
                <div className="relative group/avatar shrink-0">
                  {profile.avatarUrl ? (
                    <img
                      src={profile.avatarUrl.startsWith('http') ? profile.avatarUrl : `${API_HOST}${profile.avatarUrl}`}
                      alt={profile.name}
                      className="w-24 h-24 rounded-full object-cover"
                    />
                  ) : (
                    <div className="avatar w-24 h-24 text-2xl">
                      {profile.initials}
                    </div>
                  )}
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={handleAvatarUpload}
                  />
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={isSaving}
                    aria-label="Change profile picture"
                    className="btn btn-secondary btn-icon absolute bottom-0 right-0 rounded-full bg-paper-2 hover:bg-paper-3"
                  >
                    <Camera size={14} aria-hidden="true" />
                  </button>
                  {profile.avatarUrl && (
                    <button
                      type="button"
                      onClick={handleAvatarRemove}
                      disabled={isSaving}
                      className="btn btn-danger btn-icon absolute top-0 right-0 w-6 h-6 min-h-6 rounded-full bg-paper-2 opacity-0 group-hover/avatar:opacity-100 group-focus-within/avatar:opacity-100 transition-opacity disabled:opacity-50"
                      title="Remove profile picture"
                      aria-label="Remove profile picture"
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Profile Info */}
                <div className="flex-1 min-w-0 w-full">
                  {isEditing ? (
                    <div className="flex flex-col gap-4">
                      <div>
                        <label htmlFor="acct-name" className="field-label">
                          Full Name
                        </label>
                        <input
                          id="acct-name"
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="field"
                        />
                      </div>
                      <div>
                        <label htmlFor="acct-username" className="field-label">
                          Username
                        </label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted" aria-hidden="true">@</span>
                          <input
                            id="acct-username"
                            type="text"
                            value={editUsername}
                            onChange={(e) => {
                              setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                              setUsernameError("");
                            }}
                            maxLength={30}
                            aria-invalid={usernameError ? true : undefined}
                            aria-describedby={usernameError ? "acct-username-error" : undefined}
                            className="field pl-7"
                          />
                        </div>
                        {usernameError && (
                          <p id="acct-username-error" className="field-error">{usernameError}</p>
                        )}
                      </div>
                      <div>
                        <label htmlFor="acct-email" className="field-label">
                          Email
                        </label>
                        <input
                          id="acct-email"
                          type="email"
                          value={editEmail}
                          onChange={(e) => setEditEmail(e.target.value)}
                          className="field"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleSaveProfile}
                        disabled={isSaving}
                        className="btn btn-primary self-start"
                      >
                        {isSaving ? "Saving..." : "Save Changes"}
                      </button>
                    </div>
                  ) : (
                    <div>
                      <h3 className="text-xl font-semibold text-ink">
                        {profile.name}
                      </h3>
                      {profile.username && (
                        <p className="text-sm text-muted mt-0.5">
                          @{profile.username}
                        </p>
                      )}
                      <p className="text-sm text-muted mt-1 break-words">
                        {profile.email}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-3">
                        <span className="tag tabular-nums">
                          Lv.{profile.level} {profile.rank}
                        </span>
                        <span className="tag tabular-nums">
                          Member since {formatMemberSince(profile.createdAt)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Rank Progress */}
            {stats?.rank && (
              <section className="panel" aria-labelledby="acct-rank">
                <div className="panel-head px-5">
                  <h2 id="acct-rank" className="panel-title">Rank Progress</h2>
                </div>
                <div className="p-5 flex items-center gap-6">
                  <div className="flex flex-col items-center gap-1 shrink-0">
                    <span className="figure-lg">
                      {stats.rank.level}
                    </span>
                    <span className="text-xs font-medium text-ink-2">
                      {stats.rank.rank}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-2">
                      <span className="text-xs text-muted tabular-nums">
                        {stats.rank.xp.toLocaleString()} XP
                      </span>
                      <span className="text-xs text-muted tabular-nums">
                        {stats.rank.nextRank
                          ? `${stats.rank.nextRank.xpRequired.toLocaleString()} XP for ${stats.rank.nextRank.rank}`
                          : 'Max Rank'}
                      </span>
                    </div>
                    <div
                      className="w-full h-2 rounded-full bg-rule overflow-hidden"
                      role="progressbar"
                      aria-label="Rank progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(rankPercent)}
                    >
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${rankPercent}%` }}
                      />
                    </div>
                    {stats.rank.nextRank && (
                      <span className="text-xs text-muted mt-1.5 block tabular-nums">
                        {stats.rank.nextRank.xpRemaining.toLocaleString()} XP to next rank
                      </span>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Account Stats */}
            <section className="panel" aria-labelledby="acct-overview">
              <div className="panel-head px-5">
                <h2 id="acct-overview" className="panel-title">
                  Account Overview
                </h2>
              </div>

              <div>
                <div className="tile-grid grid-cols-1 sm:grid-cols-2">
                  <div className="p-5 flex flex-col gap-2">
                    <span className="label">Portfolio Value</span>
                    <span className="figure-lg">
                      {formatCurrency(totalPortfolioValue)}
                    </span>
                  </div>

                  <div className="p-5 flex flex-col gap-2">
                    <span className="label">Total Returns</span>
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className={`figure-lg ${totalReturns >= 0 ? "up" : "down"}`}>
                        {totalReturns >= 0 ? "+" : ""}{formatCurrency(totalReturns)}
                      </span>
                      <span className="text-xs text-muted tabular-nums">
                        ({formatPercent(returnsPercent)})
                      </span>
                    </span>
                  </div>

                  <div className="p-5 flex flex-col gap-2">
                    <span className="label">Buying Power</span>
                    <span className="figure-lg">
                      {formatCurrency(buyingPower, false, { convertFromUSD: false })}
                    </span>
                  </div>

                  <div className="p-5 flex flex-col gap-2">
                    <span className="label">Total Trades</span>
                    <span className="figure-lg">
                      {stats.totalTrades}
                    </span>
                  </div>
                </div>

                {/* Achievement Stats */}
                <div className="tile-grid grid-cols-2 sm:grid-cols-4 border-t border-rule">
                  <div className="px-5 py-4 flex flex-col gap-1">
                    <span className="label">Holdings</span>
                    <span className="tabular-nums text-lg font-semibold text-ink">
                      {stats.holdingsCount}
                    </span>
                  </div>
                  <div className="px-5 py-4 flex flex-col gap-1">
                    <span className="label">Account Age</span>
                    <span className="tabular-nums text-lg font-semibold text-ink">
                      {formatAccountAge(stats.memberSince)}
                    </span>
                  </div>
                  <div className="px-5 py-4 flex flex-col gap-1">
                    <span className="label">Win Rate</span>
                    <span className="tabular-nums text-lg font-semibold text-ink">
                      {stats.winRate}%
                    </span>
                  </div>
                  <div className="px-5 py-4 flex flex-col gap-1">
                    <span className="label">XP</span>
                    <span className="tabular-nums text-lg font-semibold text-ink">
                      {stats.rank?.xp?.toLocaleString() ?? 0}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Achievements */}
            <section className="panel" aria-labelledby="acct-achievements">
              {/* Header */}
              <div className="panel-head px-5">
                <h2 id="acct-achievements" className="panel-title">
                  Achievements
                </h2>
                <span className="text-xs tabular-nums text-muted">
                  {achievementStats.unlockedCount}/{achievementStats.totalCount} unlocked
                </span>
              </div>

              {/* Badge Grid */}
              <ul className="tile-grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]">
                {achievements.slice(0, 10).map((achievement) => (
                  <li
                    key={achievement.id}
                    title={achievement.description}
                    className="flex flex-col items-center gap-3 px-3 py-5 text-center"
                  >
                    <span aria-hidden="true" className={achievement.unlocked ? "text-ink" : "text-muted"}>
                      {BADGE_ICONS[achievement.id] ?? <Award size={18} />}
                    </span>

                    {/* Info */}
                    <span className="flex flex-col items-center gap-1">
                      <span className={`text-sm font-semibold leading-tight ${achievement.unlocked ? "text-ink" : "text-ink-2"}`}>
                        {achievement.name}
                      </span>
                      <span className="text-xs text-muted leading-snug">
                        {achievement.description}
                      </span>
                    </span>

                    {achievement.unlocked ? (
                      <span className="tag tag-accent mt-auto">Unlocked</span>
                    ) : (
                      <span className="tag mt-auto">
                        <Lock size={11} aria-hidden="true" />
                        Locked
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Right Column - Settings */}
          <div className="w-full xl:w-[380px] xl:shrink-0 flex flex-col gap-5">
            {/* Notifications */}
            <section className="panel" aria-labelledby="acct-notifications">
              <div className="panel-head px-5">
                <h2 id="acct-notifications" className="panel-title">
                  Notifications
                </h2>
              </div>

              <div className="p-5 flex flex-col gap-4">
                {[
                  { key: "priceAlerts" as const, label: "Price Alerts", desc: "Get notified when prices hit your targets" },
                  { key: "tradeConfirmations" as const, label: "Trade Confirmations", desc: "Confirm before executing trades" },
                  { key: "weeklyReport" as const, label: "Weekly Report", desc: "Receive weekly performance summary" },
                  { key: "marketNews" as const, label: "Market News", desc: "Breaking news and market updates" },
                ].map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <span className="text-sm text-ink">{item.label}</span>
                      <p className="text-xs text-muted">{item.desc}</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.notifications[item.key]}
                      aria-label={item.label}
                      onClick={() => handleNotificationToggle(item.key)}
                      className={`relative w-11 h-6 shrink-0 rounded-full transition-colors ${
                        settings.notifications[item.key]
                          ? "bg-accent"
                          : "bg-rule-2"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-chalk transition-transform motion-reduce:transition-none ${
                          settings.notifications[item.key]
                            ? "translate-x-5"
                            : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Trading Preferences */}
            <section className="panel" aria-labelledby="acct-trading">
              <div className="panel-head px-5">
                <h2 id="acct-trading" className="panel-title">
                  Trading Preferences
                </h2>
              </div>

              <div className="p-5 flex flex-col gap-4">
                <div>
                  <span id="acct-order-type" className="field-label">
                    Default Order Type
                  </span>
                  <div role="group" aria-labelledby="acct-order-type" className="seg w-full">
                    <div className="relative flex-1 group/market">
                      <button
                        type="button"
                        onClick={() => handleOrderTypeChange("MARKET")}
                        aria-pressed={settings.preferences.defaultOrderType === "MARKET"}
                        aria-describedby="acct-tip-market"
                        className={`seg-item w-full ${
                          settings.preferences.defaultOrderType === "MARKET" ? "is-active" : ""
                        }`}
                      >
                        Market
                      </button>
                      <div id="acct-tip-market" role="tooltip" className="popover absolute top-full left-0 mt-2 w-56 px-3 py-2 text-xs text-ink-2 opacity-0 invisible group-hover/market:opacity-100 group-hover/market:visible group-focus-within/market:opacity-100 group-focus-within/market:visible pointer-events-none transition-opacity duration-150 z-50">
                        Executes immediately at the current market price. Guaranteed to fill.
                      </div>
                    </div>
                    <div className="relative flex-1 group/limit">
                      <button
                        type="button"
                        onClick={() => handleOrderTypeChange("LIMIT")}
                        aria-pressed={settings.preferences.defaultOrderType === "LIMIT"}
                        aria-describedby="acct-tip-limit"
                        className={`seg-item w-full ${
                          settings.preferences.defaultOrderType === "LIMIT" ? "is-active" : ""
                        }`}
                      >
                        Limit
                      </button>
                      <div id="acct-tip-limit" role="tooltip" className="popover absolute top-full right-0 mt-2 w-56 px-3 py-2 text-xs text-ink-2 opacity-0 invisible group-hover/limit:opacity-100 group-hover/limit:visible group-focus-within/limit:opacity-100 group-focus-within/limit:visible pointer-events-none transition-opacity duration-150 z-50">
                        Executes only when the price reaches your specified limit. May not fill if the price doesn&apos;t reach your target.
                      </div>
                    </div>
                  </div>
                </div>

                {[
                  { key: "confirmTrades" as const, label: "Confirm before trading" },
                  { key: "showProfitLoss" as const, label: "Show profit/loss on holdings" },
                  { key: "compactMode" as const, label: "Compact view mode" },
                ].map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-4">
                    <span className="text-sm text-ink min-w-0">{item.label}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.preferences[item.key]}
                      aria-label={item.label}
                      onClick={() => handlePreferenceToggle(item.key)}
                      className={`relative w-11 h-6 shrink-0 rounded-full transition-colors ${
                        settings.preferences[item.key]
                          ? "bg-accent"
                          : "bg-rule-2"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-chalk transition-transform motion-reduce:transition-none ${
                          settings.preferences[item.key]
                            ? "translate-x-5"
                            : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Quick Links */}
            <div className="panel overflow-hidden">
              <button
                type="button"
                onClick={() => setShowSecurityModal(true)}
                aria-haspopup="dialog"
                className="list-row w-full justify-between px-5 py-4 text-left"
              >
                <span className="flex items-center gap-3">
                  <Shield size={16} aria-hidden="true" className="text-muted" />
                  <span className="text-sm text-ink">Security Settings</span>
                </span>
                <ChevronRight size={16} aria-hidden="true" className="text-muted" />
              </button>

              <button
                type="button"
                onClick={() => setShowAppearanceModal(true)}
                aria-haspopup="dialog"
                className="list-row w-full justify-between px-5 py-4 text-left"
              >
                <span className="flex items-center gap-3">
                  <Palette size={16} aria-hidden="true" className="text-muted" />
                  <span className="text-sm text-ink">Appearance</span>
                </span>
                <ChevronRight size={16} aria-hidden="true" className="text-muted" />
              </button>
            </div>

            {/* Danger Zone */}
            <section className="panel overflow-hidden" aria-labelledby="acct-danger">
              <div className="panel-head px-5">
                <h2 id="acct-danger" className="panel-title">Danger Zone</h2>
              </div>

              <div className="list-row justify-between gap-4 px-5 py-4">
                <span className="text-sm text-ink-2 min-w-0">
                  Clear all trades, holdings, and alerts
                </span>
                <button
                  type="button"
                  onClick={() => setShowResetModal(true)}
                  disabled={isSaving}
                  aria-haspopup="dialog"
                  className="btn btn-danger btn-sm shrink-0"
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  {isSaving ? "Resetting..." : "Reset Account"}
                </button>
              </div>

              <div className="list-row justify-between gap-4 px-5 py-4">
                <span className="text-sm text-ink-2 min-w-0">
                  End your current session
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="btn btn-secondary btn-sm shrink-0"
                >
                  <LogOut size={14} aria-hidden="true" />
                  Sign Out
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Security Settings Modal */}
      <Modal
        isOpen={showSecurityModal}
        onClose={() => {
          setShowSecurityModal(false);
          resetSecurityState();
        }}
        title="Security Settings"
      >
        <div className="flex flex-col gap-4">
          {securityView === 'overview' && (
            <>
              <div className="well flex items-center gap-4 p-4">
                <Lock size={16} aria-hidden="true" className="text-muted shrink-0" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-ink">Password</span>
                  <p className="text-xs text-muted">
                    {profile?.passwordChangedAt
                      ? `Last changed ${Math.floor((Date.now() - new Date(profile.passwordChangedAt).getTime()) / (1000 * 60 * 60 * 24))} days ago`
                      : "Never changed"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSecurityView('password')}
                  className="btn btn-secondary btn-sm shrink-0"
                >
                  Change
                </button>
              </div>

              <div className="well flex items-center gap-4 p-4">
                <Smartphone size={16} aria-hidden="true" className="text-muted shrink-0" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-ink">Two-Factor Auth</span>
                  <p className="text-xs text-muted">
                    {profile?.is2faEnabled ? "Enabled" : "Not enabled"}
                  </p>
                </div>
                {profile?.is2faEnabled ? (
                  <button
                    type="button"
                    onClick={() => setSecurityView('2fa-disable')}
                    className="btn btn-danger btn-sm shrink-0"
                  >
                    Disable
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStart2FASetup}
                    disabled={isSaving}
                    className="btn btn-primary btn-sm shrink-0"
                  >
                    {isSaving ? "..." : "Enable"}
                  </button>
                )}
              </div>

              <div className="well flex items-center gap-4 p-4">
                <Key size={16} aria-hidden="true" className="text-muted shrink-0" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-ink">API Keys</span>
                  <p className="text-xs text-muted">Manage API access</p>
                </div>
                <button
                  type="button"
                  onClick={handleLoadAPIKeys}
                  disabled={isSaving}
                  className="btn btn-secondary btn-sm shrink-0"
                >
                  Manage
                </button>
              </div>
            </>
          )}

          {securityView === 'password' && (
            <div className="flex flex-col gap-4">
              <div>
                <label htmlFor="acct-current-password" className="field-label">Current Password</label>
                <input
                  id="acct-current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="acct-new-password" className="field-label">New Password</label>
                <input
                  id="acct-new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 8 characters"
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="acct-confirm-password" className="field-label">Confirm New Password</label>
                <input
                  id="acct-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="field"
                />
              </div>
              <button
                type="button"
                onClick={handleChangePassword}
                disabled={isSaving || !currentPassword || !newPassword || !confirmPassword}
                className="btn btn-primary btn-block"
              >
                {isSaving ? "Changing..." : "Change Password"}
              </button>
              <button
                type="button"
                onClick={() => { setSecurityView('overview'); setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); setError(null); }}
                className="btn btn-ghost btn-block"
              >
                Back
              </button>
            </div>
          )}

          {securityView === '2fa-setup' && (
            <div className="flex flex-col gap-4">
              {backupCodes.length === 0 ? (
                <>
                  <p className="text-sm text-muted">
                    Scan this QR code with your authenticator app (Google Authenticator, Authy, etc.)
                  </p>
                  {qrCode && (
                    <div className="flex justify-center p-4 bg-chalk rounded-md">
                      <img src={qrCode} alt="2FA QR Code" className="w-48 h-48" />
                    </div>
                  )}
                  <div className="well p-3">
                    <span className="label block mb-1">Manual entry key</span>
                    <code className="font-sans text-xs tabular-nums text-ink break-all">{totpSecret}</code>
                  </div>
                  <div>
                    <label htmlFor="acct-totp" className="field-label">Enter 6-digit code</label>
                    <input
                      id="acct-totp"
                      type="text"
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      maxLength={6}
                      placeholder="000000"
                      className="field text-center text-lg tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleVerify2FA}
                    disabled={isSaving || totpCode.length !== 6}
                    className="btn btn-primary btn-block"
                  >
                    {isSaving ? "Verifying..." : "Verify & Enable"}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSecurityView('overview'); setQrCode(""); setTotpSecret(""); setTotpCode(""); setError(null); }}
                    className="btn btn-ghost btn-block"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2" role="status">
                    <Check size={16} aria-hidden="true" className="text-success shrink-0" />
                    <span className="text-sm font-medium text-ink">Two-factor authentication enabled</span>
                  </div>
                  <p className="text-sm text-muted">
                    Save these backup codes in a safe place. Each code can only be used once.
                  </p>
                  <div className="well grid grid-cols-2 gap-2 p-4">
                    {backupCodes.map((code, i) => (
                      <code key={i} className="font-sans text-xs tabular-nums text-ink text-center py-1">{code}</code>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyKey(backupCodes.join('\n'))}
                    className="btn btn-secondary btn-block"
                  >
                    <Copy size={14} aria-hidden="true" />
                    {keyCopied ? "Copied!" : "Copy All"}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSecurityView('overview'); setBackupCodes([]); setQrCode(""); setTotpSecret(""); }}
                    className="btn btn-primary btn-block"
                  >
                    Done
                  </button>
                </>
              )}
            </div>
          )}

          {securityView === '2fa-disable' && (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted">
                Enter your password to disable two-factor authentication.
              </p>
              <div>
                <label htmlFor="acct-disable-password" className="field-label">Password</label>
                <input
                  id="acct-disable-password"
                  type="password"
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  className="field"
                />
              </div>
              <button
                type="button"
                onClick={handleDisable2FA}
                disabled={isSaving || !disablePassword}
                className="btn btn-danger btn-block"
              >
                {isSaving ? "Disabling..." : "Disable 2FA"}
              </button>
              <button
                type="button"
                onClick={() => { setSecurityView('overview'); setDisablePassword(""); setError(null); }}
                className="btn btn-ghost btn-block"
              >
                Cancel
              </button>
            </div>
          )}

          {securityView === 'api-keys' && (
            <div className="flex flex-col gap-4">
              {apiKeys.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {apiKeys.map((key) => (
                    <div key={key.id} className="well flex items-center justify-between gap-3 p-3">
                      <div className="min-w-0">
                        <span className="text-sm font-medium text-ink">{key.name}</span>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                          <code className="font-sans text-xs tabular-nums text-muted">{key.keyPrefix}...</code>
                          <span className="text-xs text-muted tabular-nums">
                            Created {new Date(key.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevokeAPIKey(key.id)}
                        aria-label={`Revoke ${key.name}`}
                        className="btn btn-ghost btn-icon shrink-0 hover:text-down"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="empty py-6">No API keys yet</p>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Key name (e.g. Trading Bot)"
                  aria-label="Key name"
                  className="field flex-1 min-w-0"
                />
                <button
                  type="button"
                  onClick={handleCreateAPIKey}
                  disabled={isSaving || !newKeyName.trim()}
                  className="btn btn-primary shrink-0"
                >
                  <Plus size={14} aria-hidden="true" />
                  Create
                </button>
              </div>

              <button
                type="button"
                onClick={() => { setSecurityView('overview'); setError(null); }}
                className="btn btn-ghost btn-block"
              >
                Back
              </button>
            </div>
          )}

          {securityView === 'api-key-created' && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2" role="status">
                <Check size={16} aria-hidden="true" className="text-success shrink-0" />
                <span className="text-sm font-medium text-ink">API key created</span>
              </div>
              <p className="notice notice-warn">
                <AlertTriangle size={16} aria-hidden="true" className="text-warn shrink-0 mt-0.5" />
                This key will not be shown again. Copy it now.
              </p>
              <div className="well flex items-center gap-2 p-3">
                <code className="flex-1 min-w-0 font-sans text-xs tabular-nums text-ink break-all">{createdKey}</code>
                <button
                  type="button"
                  onClick={() => handleCopyKey(createdKey)}
                  aria-label={keyCopied ? "Copied" : "Copy API key"}
                  className="btn btn-ghost btn-icon shrink-0"
                >
                  {keyCopied ? <Check size={14} aria-hidden="true" className="text-success" /> : <Copy size={14} aria-hidden="true" />}
                </button>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const result = await userAPI.getAPIKeys();
                  setApiKeys(result.keys);
                  setCreatedKey("");
                  setKeyCopied(false);
                  setSecurityView('api-keys');
                }}
                className="btn btn-primary btn-block"
              >
                Done
              </button>
            </div>
          )}

          {/* Error display within modal */}
          {error && securityView !== 'overview' && (
            <div className="notice notice-error items-center text-xs" role="alert">
              <span className="flex-1 min-w-0">{error}</span>
              <button type="button" onClick={() => setError(null)} className="btn btn-ghost btn-sm shrink-0">Dismiss</button>
            </div>
          )}
        </div>
      </Modal>

      {/* Appearance Modal */}
      <Modal
        isOpen={showAppearanceModal}
        onClose={() => setShowAppearanceModal(false)}
        title="Settings"
      >
        <div className="flex flex-col gap-5">
          {/* Market Selection */}
          <div>
            <span id="acct-market-label" className="field-label mb-2">Market</span>
            <div role="group" aria-labelledby="acct-market-label" className="grid grid-cols-2 gap-3">
              {AVAILABLE_MARKETS.map((mkt) => (
                <button
                  key={mkt.code}
                  type="button"
                  onClick={() => handleMarketChange(mkt.code)}
                  aria-pressed={(settings.display.market || market) === mkt.code}
                  className={`flex flex-col items-start gap-1 p-4 rounded-md border text-left transition-colors ${
                    (settings.display.market || market) === mkt.code
                      ? "border-accent bg-paper-3"
                      : "border-rule bg-paper hover:border-rule-2 hover:bg-paper-3"
                  }`}
                >
                  <span className="text-sm font-medium text-ink">
                    {mkt.name}
                  </span>
                  <span className="text-xs text-muted">
                    {mkt.exchanges.join(' / ')}
                  </span>
                  <span className="text-xs text-muted">
                    {mkt.description}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-rule pt-5">
            <span id="acct-theme-label" className="field-label mb-2">Theme</span>
            <div role="group" aria-labelledby="acct-theme-label" className="seg w-full">
              {[
                { value: 'DARK' as const, label: 'Dark', icon: Moon },
                { value: 'LIGHT' as const, label: 'Light', icon: Sun },
                { value: 'AUTO' as const, label: 'System', icon: Monitor },
              ].map((theme) => (
                <button
                  key={theme.value}
                  type="button"
                  onClick={() => handleThemeChange(theme.value)}
                  aria-pressed={settings.display.theme === theme.value}
                  className={`seg-item flex-1 ${
                    settings.display.theme === theme.value ? "is-active" : ""
                  }`}
                >
                  <theme.icon size={14} aria-hidden="true" />
                  {theme.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-rule pt-5">
            <span id="acct-currency-label" className="field-label mb-2">Currency</span>
            <div role="group" aria-labelledby="acct-currency-label" className="grid grid-cols-2 gap-2 max-h-[180px] overflow-y-auto pr-1">
              {AVAILABLE_CURRENCIES.map((curr) => (
                <button
                  key={curr.code}
                  type="button"
                  onClick={() => handleCurrencyChange(curr.code)}
                  aria-pressed={(settings.display.currency || currency) === curr.code}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-md border text-left transition-colors ${
                    (settings.display.currency || currency) === curr.code
                      ? "border-accent bg-paper-3"
                      : "border-rule bg-paper hover:border-rule-2 hover:bg-paper-3"
                  }`}
                >
                  <span className={`w-7 shrink-0 text-base font-semibold tabular-nums ${
                    (settings.display.currency || currency) === curr.code
                      ? "text-ink"
                      : "text-muted"
                  }`}>
                    {curr.symbol}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-ink">
                      {curr.code}
                    </span>
                    <span className="block text-xs text-muted truncate">{curr.name}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <p className="text-xs text-muted text-center">
            Preferences are saved automatically.
          </p>
        </div>
      </Modal>

      {/* Reset Account Confirmation Modal */}
      {showResetModal && (
        <div className="fixed inset-0 z-(--z-modal) flex items-center justify-center">
          <div className="absolute inset-0 scrim" onClick={() => setShowResetModal(false)} />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="acct-reset-title"
            className="dialog shadow-none relative w-full max-w-md mx-4 max-h-[calc(100dvh-2rem)] overflow-y-auto"
          >
            <div className="p-6 text-center">
              <AlertTriangle size={24} aria-hidden="true" className="text-warn mx-auto mb-3" />
              <h3 id="acct-reset-title" className="text-lg font-semibold text-ink mb-2 mx-auto">Reset Account?</h3>
              <p className="text-sm text-muted mb-5">
                This action cannot be undone. The following will be permanently deleted:
              </p>
              <ul className="well py-4 pr-4 pl-9 mb-5 text-left list-disc marker:text-muted space-y-2 text-sm text-ink-2">
                <li>All trade history will be erased</li>
                <li>All holdings will be removed</li>
                <li>Watchlist and price alerts will be cleared</li>
                <li>All achievements and XP will be reset</li>
                <li>Pending limit orders will be cancelled</li>
                <li>Buying power will reset to initial balance</li>
              </ul>
              <p className="notice notice-warn mb-5 text-xs font-medium text-left">
                You can only reset your account once every 30 days.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setShowResetModal(false)}
                  className="btn btn-secondary flex-1"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleResetAccount}
                  className="btn btn-danger flex-1"
                >
                  Reset Account
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
