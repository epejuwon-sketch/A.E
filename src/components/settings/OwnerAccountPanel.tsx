'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type {
  AccountEvent,
  OwnerBootstrapStatus,
  OwnerProfile,
  OwnerSessionView,
} from '@/lib/modules/account';

interface Props {
  initialProfile: OwnerProfile | null;
  initialSessions: OwnerSessionView[];
  initialActivity: AccountEvent[];
  bootstrap: OwnerBootstrapStatus;
}

const TIME_ZONES = [
  'UTC',
  'Africa/Lagos',
  'Africa/London',
  'Africa/Accra',
  'Africa/Johannesburg',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
];

const LANGUAGES = [
  ['en', 'English'],
  ['fr', 'French'],
  ['es', 'Spanish'],
  ['pt', 'Portuguese'],
  ['ar', 'Arabic'],
  ['yo', 'Yoruba'],
  ['ig', 'Igbo'],
  ['ha', 'Hausa'],
];

export function OwnerAccountPanel({
  initialProfile,
  initialSessions,
  initialActivity,
  bootstrap,
}: Props) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [sessions, setSessions] = useState(initialSessions);
  const [activity] = useState(initialActivity);
  const [displayName, setDisplayName] = useState(initialProfile?.displayName ?? '');
  const [preferredName, setPreferredName] = useState(initialProfile?.preferredName ?? '');
  const [username, setUsername] = useState(initialProfile?.username ?? '');
  const [email, setEmail] = useState(initialProfile?.email ?? '');
  const [timeZone, setTimeZone] = useState(initialProfile?.timeZone ?? 'UTC');
  const [language, setLanguage] = useState(initialProfile?.language ?? 'en');
  const [dateFormat, setDateFormat] = useState(initialProfile?.dateFormat ?? 'auto');
  const [timeFormat, setTimeFormat] = useState(initialProfile?.timeFormat ?? 'auto');
  const [notifications, setNotifications] = useState(
    initialProfile?.notificationPreferences ?? {
      securityAlerts: true,
      taskCompletion: true,
      productUpdates: false,
      weeklyDigest: false,
    },
  );
  const [security, setSecurity] = useState(
    initialProfile?.securityPreferences ?? {
      signOutOtherSessionsOnPasswordChange: true,
      requireReauthenticationForSensitiveChanges: true,
      recoveryDeliveryConfigured: false,
    },
  );
  const [avatar, setAvatar] = useState<string | null>(initialProfile?.avatarDataUrl ?? null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [profilePending, setProfilePending] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);

  const [passwordCurrent, setPasswordCurrent] = useState('');
  const [passwordNext, setPasswordNext] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [sessionPending, setSessionPending] = useState<string | null>(null);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    if (profilePending) return;
    setProfilePending(true);
    setProfileError(null);
    setProfileMessage(null);
    try {
      const result = await api.patch<{ profile: OwnerProfile }>('/api/account/profile', {
        displayName,
        preferredName: preferredName.trim() === '' ? null : preferredName,
        username,
        email,
        timeZone,
        language,
        dateFormat,
        timeFormat,
        notificationPreferences: notifications,
        securityPreferences: security,
        avatarDataUrl: avatar,
        ...(currentPassword ? { currentPassword } : {}),
      });
      setProfile(result.profile);
      setCurrentPassword('');
      setProfileMessage('Profile saved.');
      router.refresh();
    } catch (caught) {
      setProfileError(caught instanceof ApiError ? caught.message : 'Profile update failed.');
    } finally {
      setProfilePending(false);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (passwordPending) return;
    if (passwordNext !== passwordConfirm) {
      setPasswordError('The new passwords do not match.');
      return;
    }
    setPasswordPending(true);
    setPasswordError(null);
    setPasswordMessage(null);
    try {
      const result = await api.post<{ revokedSessions: number }>('/api/account/password', {
        currentPassword: passwordCurrent,
        newPassword: passwordNext,
      });
      setPasswordCurrent('');
      setPasswordNext('');
      setPasswordConfirm('');
      setPasswordMessage(
        result.revokedSessions > 0
          ? `Password changed. ${result.revokedSessions} other session(s) revoked.`
          : 'Password changed.',
      );
      router.refresh();
    } catch (caught) {
      setPasswordError(caught instanceof ApiError ? caught.message : 'Password change failed.');
    } finally {
      setPasswordPending(false);
    }
  }

  async function revokeSession(sessionId: string) {
    if (sessionPending) return;
    setSessionPending(sessionId);
    try {
      await api.post('/api/account/sessions/revoke', { sessionId });
      setSessions((current) => current.filter((session) => session.id !== sessionId));
      router.refresh();
    } catch (caught) {
      setProfileError(caught instanceof ApiError ? caught.message : 'Session revocation failed.');
    } finally {
      setSessionPending(null);
    }
  }

  function chooseAvatar(file: File | undefined) {
    if (!file) return;
    if (file.size > 1_000_000) {
      setProfileError('Profile image must be under 1 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setAvatar(reader.result);
    };
    reader.readAsDataURL(file);
  }

  if (!profile) {
    return (
      <div className="ae-card">
        <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
          <h3 className="ae-card__title">Owner account</h3>
          <span className="ae-pill ae-pill--warning">
            <span className="ae-pill__dot" aria-hidden="true" />
            enrollment required
          </span>
        </div>
        <p className="ae-card__body">
          {bootstrap.bootstrapTokenConfigured
            ? 'The owner profile exists but has no password. Complete first-owner enrollment to activate the account.'
            : 'No owner profile is bootstrapped. Set A_E_OWNER_USERNAME, A_E_OWNER_EMAIL and A_E_OWNER_BOOTSTRAP_TOKEN on the server, then open setup.'}
        </p>
        <div className="ae-card__footer">
          <Link className="ae-button ae-button--sm ae-button--primary" href="/setup">
            Open owner setup
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="ae-owner">
      <div className="ae-card ae-owner__overview">
        <div className="ae-owner__identity">
          <span className="ae-owner__avatar" aria-hidden="true">
            {profile.avatarDataUrl ? (
              <img src={profile.avatarDataUrl} alt="" />
            ) : (
              profile.displayName.slice(0, 1).toUpperCase()
            )}
          </span>
          <div>
            <h3 className="ae-card__title">{profile.displayName}</h3>
            <p className="ae-card__body">
              @{profile.username} · {profile.email}
            </p>
            <div className="ae-inline" style={{ marginTop: 'var(--ae-space-2)' }}>
              <span className="ae-pill ae-pill--positive">
                <span className="ae-pill__dot" aria-hidden="true" />
                {profile.role}
              </span>
              <span className="ae-pill ae-pill--neutral">
                <span className="ae-pill__dot" aria-hidden="true" />
                {profile.status.replaceAll('_', ' ')}
              </span>
              <span className="ae-pill ae-pill--neutral">
                <span className="ae-pill__dot" aria-hidden="true" />
                {profile.hasPassword ? 'password set' : 'no password'}
              </span>
            </div>
          </div>
        </div>
        <div className="ae-owner__meta">
          <span>
            Last sign-in{' '}
            {profile.lastLoginAt ? new Date(profile.lastLoginAt).toLocaleString() : '—'}
          </span>
          <span>
            Password changed{' '}
            {profile.passwordChangedAt ? new Date(profile.passwordChangedAt).toLocaleString() : '—'}
          </span>
          <Link
            href="/integrations#google-hub"
            className="ae-button ae-button--sm ae-button--quiet"
          >
            Google connections
          </Link>
        </div>
      </div>

      <form className="ae-card ae-stack" onSubmit={saveProfile}>
        <div>
          <h3 className="ae-card__title">Profile</h3>
          <p className="ae-card__body">
            Identity changes require the current password. Preferences apply to the owner account
            only.
          </p>
        </div>
        <div className="ae-owner__grid">
          <label className="ae-field">
            <span className="ae-field__label">Display name</span>
            <input
              className="ae-input"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              maxLength={120}
              required
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Preferred name</span>
            <input
              className="ae-input"
              value={preferredName}
              onChange={(event) => setPreferredName(event.target.value)}
              maxLength={120}
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Username</span>
            <input
              className="ae-input"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoCapitalize="none"
              maxLength={80}
              required
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Login email</span>
            <input
              className="ae-input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoCapitalize="none"
              maxLength={320}
              required
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Time zone</span>
            <input
              className="ae-input"
              value={timeZone}
              onChange={(event) => setTimeZone(event.target.value)}
              list="ae-owner-timezones"
              required
            />
            <datalist id="ae-owner-timezones">
              {TIME_ZONES.map((zone) => (
                <option key={zone} value={zone} />
              ))}
            </datalist>
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Language</span>
            <select
              className="ae-input"
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
            >
              {LANGUAGES.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Date format</span>
            <select
              className="ae-input"
              value={dateFormat}
              onChange={(event) => setDateFormat(event.target.value as typeof dateFormat)}
            >
              <option value="auto">Automatic</option>
              <option value="iso">ISO (2026-12-09)</option>
              <option value="dmy">Day first (09/12/2026)</option>
              <option value="mdy">Month first (12/09/2026)</option>
            </select>
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Time format</span>
            <select
              className="ae-input"
              value={timeFormat}
              onChange={(event) => setTimeFormat(event.target.value as typeof timeFormat)}
            >
              <option value="auto">Automatic</option>
              <option value="12h">12-hour</option>
              <option value="24h">24-hour</option>
            </select>
          </label>
        </div>

        <div className="ae-field">
          <span className="ae-field__label">Profile image</span>
          <div className="ae-owner__avatar-row">
            <span className="ae-owner__avatar ae-owner__avatar--sm" aria-hidden="true">
              {avatar ? <img src={avatar} alt="" /> : displayName.slice(0, 1).toUpperCase() || 'A'}
            </span>
            <input
              className="ae-input ae-input--compact"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => chooseAvatar(event.target.files?.[0])}
            />
            {avatar ? (
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => setAvatar(null)}
              >
                Remove
              </button>
            ) : null}
          </div>
        </div>

        <div className="ae-owner__toggles">
          {(
            [
              ['securityAlerts', 'Security alerts'],
              ['taskCompletion', 'Task completion'],
              ['productUpdates', 'Product updates'],
              ['weeklyDigest', 'Weekly digest'],
            ] as const
          ).map(([key, label]) => (
            <label className="ae-check" key={key}>
              <input
                type="checkbox"
                checked={notifications[key]}
                onChange={(event) =>
                  setNotifications((current) => ({ ...current, [key]: event.target.checked }))
                }
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <div className="ae-owner__toggles">
          <label className="ae-check">
            <input
              type="checkbox"
              checked={security.signOutOtherSessionsOnPasswordChange}
              onChange={(event) =>
                setSecurity((current) => ({
                  ...current,
                  signOutOtherSessionsOnPasswordChange: event.target.checked,
                }))
              }
            />
            <span>Sign out other sessions after a password change</span>
          </label>
          <label className="ae-check">
            <input
              type="checkbox"
              checked={security.requireReauthenticationForSensitiveChanges}
              onChange={(event) =>
                setSecurity((current) => ({
                  ...current,
                  requireReauthenticationForSensitiveChanges: event.target.checked,
                }))
              }
            />
            <span>Require reauthentication for identity changes</span>
          </label>
          <span className="ae-fineprint">
            Recovery delivery:{' '}
            {security.recoveryDeliveryConfigured ? 'configured' : 'not configured'}.
          </span>
        </div>

        <label className="ae-field">
          <span className="ae-field__label">
            Current password (required for username or email changes)
          </span>
          <input
            className="ae-input"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </label>

        {profileError ? (
          <p className="ae-form-error" role="alert">
            {profileError}
          </p>
        ) : null}
        {profileMessage ? <p className="ae-form-success">{profileMessage}</p> : null}
        <div className="ae-card__footer">
          <button type="submit" className="ae-button ae-button--primary" disabled={profilePending}>
            {profilePending ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>

      <form className="ae-card ae-stack" onSubmit={changePassword}>
        <div>
          <h3 className="ae-card__title">Password</h3>
          <p className="ae-card__body">
            Passwords are hashed with scrypt. Other sessions are revoked after a successful change.
          </p>
        </div>
        <div className="ae-owner__grid">
          <label className="ae-field">
            <span className="ae-field__label">Current password</span>
            <input
              className="ae-input"
              type="password"
              autoComplete="current-password"
              value={passwordCurrent}
              onChange={(event) => setPasswordCurrent(event.target.value)}
              required
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">New password</span>
            <input
              className="ae-input"
              type="password"
              autoComplete="new-password"
              value={passwordNext}
              onChange={(event) => setPasswordNext(event.target.value)}
              minLength={10}
              required
            />
          </label>
          <label className="ae-field">
            <span className="ae-field__label">Confirm new password</span>
            <input
              className="ae-input"
              type="password"
              autoComplete="new-password"
              value={passwordConfirm}
              onChange={(event) => setPasswordConfirm(event.target.value)}
              minLength={10}
              required
            />
          </label>
        </div>
        {passwordError ? (
          <p className="ae-form-error" role="alert">
            {passwordError}
          </p>
        ) : null}
        {passwordMessage ? <p className="ae-form-success">{passwordMessage}</p> : null}
        <div className="ae-card__footer">
          <button type="submit" className="ae-button" disabled={passwordPending}>
            {passwordPending ? 'Changing…' : 'Change password'}
          </button>
        </div>
      </form>

      <div className="ae-card ae-card--flush">
        <div className="ae-owner__section-head">
          <div>
            <h3 className="ae-card__title">Active sessions</h3>
            <p className="ae-card__body">Only sessions for the owner account are shown.</p>
          </div>
        </div>
        <div className="ae-rows">
          {sessions.length === 0 ? (
            <div className="ae-row">
              <span className="ae-row__label">Sessions</span>
              <span className="ae-row__value">No active session records.</span>
            </div>
          ) : (
            sessions.map((session) => (
              <div className="ae-row" key={session.id}>
                <span className="ae-row__label">
                  {session.current ? 'This device' : session.authMethod.replaceAll('_', ' ')}
                </span>
                <span className="ae-row__value ae-inline">
                  <span className="ae-fineprint">
                    Started {new Date(session.createdAt).toLocaleString()} · expires{' '}
                    {new Date(session.expiresAt).toLocaleString()}
                  </span>
                  {session.current ? (
                    <span className="ae-pill ae-pill--positive">current</span>
                  ) : (
                    <button
                      type="button"
                      className="ae-button ae-button--sm ae-button--quiet"
                      onClick={() => void revokeSession(session.id)}
                      disabled={sessionPending !== null}
                    >
                      {sessionPending === session.id ? 'Revoking…' : 'Revoke'}
                    </button>
                  )}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="ae-card ae-card--flush">
        <div className="ae-owner__section-head">
          <div>
            <h3 className="ae-card__title">Account activity</h3>
            <p className="ae-card__body">Security-relevant events recorded for this owner.</p>
          </div>
        </div>
        <div className="ae-rows">
          {activity.length === 0 ? (
            <div className="ae-row">
              <span className="ae-row__label">Activity</span>
              <span className="ae-row__value">No account events yet.</span>
            </div>
          ) : (
            activity.map((event) => (
              <div className="ae-row" key={event.id}>
                <span className="ae-row__label">{event.eventType.replaceAll('.', ' · ')}</span>
                <span className="ae-row__value ae-inline">
                  <span className="ae-pill ae-pill--neutral">{event.outcome}</span>
                  <span className="ae-fineprint">{new Date(event.createdAt).toLocaleString()}</span>
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
