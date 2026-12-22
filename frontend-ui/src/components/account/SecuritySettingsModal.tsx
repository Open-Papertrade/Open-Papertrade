"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy, Key, Lock, Plus, Smartphone, Trash2 } from "lucide-react";
import AccountModal from "@/components/account/AccountModal";
import { userAPI, type APIKeyInfo, type UserProfile } from "@/lib/api";

type SecurityView = 'overview' | 'password' | '2fa-setup' | '2fa-disable' | 'api-keys' | 'api-key-created';

function daysAgo(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24));
  return days < 1 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
}

/** Password, two-factor sign-in and API keys, in one dialog that keeps its own state. */
export default function SecuritySettingsModal({ isOpen, onClose, profile, onProfileChange, onSuccess }: {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  /** Called with the fields that changed, so the page can show them without a reload. */
  onProfileChange: (changes: Partial<UserProfile>) => void;
  onSuccess: (message: string) => void;
}) {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [securityView, setSecurityView] = useState<SecurityView>('overview');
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
      onProfileChange({ passwordChangedAt: result.passwordChangedAt });
      setSecurityView('overview');
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onSuccess("Password changed successfully");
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
      onProfileChange({ is2faEnabled: true });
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
      onProfileChange({ is2faEnabled: false });
      setSecurityView('overview');
      setDisablePassword("");
      onSuccess("Two-factor authentication disabled");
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
      onSuccess("API key revoked");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke API key");
    }
  };

  const handleCopyKey = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setKeyCopied(true);
    setTimeout(() => setKeyCopied(false), 2000);
  };

  return (
    <AccountModal
      isOpen={isOpen}
      onClose={() => {
        resetSecurityState();
        onClose();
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
                  ? `Last changed ${daysAgo(profile.passwordChangedAt)}`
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
      {error && (
        <div className="notice notice-error items-center text-xs" role="alert">
          <span className="flex-1 min-w-0">{error}</span>
          <button type="button" onClick={() => setError(null)} className="btn btn-ghost btn-sm shrink-0">Dismiss</button>
        </div>
      )}
    </div>
    </AccountModal>
  );
}
