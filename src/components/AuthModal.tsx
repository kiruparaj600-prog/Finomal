import React, { useState } from 'react';
import { Shield, Lock, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiRequest, setAuthToken } from '../api';
import type { AuthStatusResponse, AuthUser, UserRole } from '../types';

interface AuthModalProps {
  open: boolean;
  authStatus: AuthStatusResponse;
  onClose: () => void;
  onAuthChanged: () => Promise<void>;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, authStatus, onClose, onAuthChanged }) => {
  const [roleUsername, setRoleUsername] = useState<UserRole>('analyst');
  const [password, setPassword] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await apiRequest('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ password: setupPassword }),
      });
      // Immediately sign in as Analyst using the newly created credential
      const loginRes = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'analyst', password: setupPassword }),
      });
      setAuthToken(loginRes.token);
      setPassword(setupPassword);
      setSetupPassword('');
      setInfo('Credentials initialized with bcrypt and signed in as Analyst.');
      await onAuthChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Initialization failed');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const loginRes = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: roleUsername, password }),
      });
      setAuthToken(loginRes.token);
      await onAuthChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      setAuthToken(null);
      await onAuthChanged();
      setLoading(false);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-800 bg-[#111827] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-cyan-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-100">Role-Based Access Session</h2>
              <p className="text-xs text-slate-400">
                Server-verified Bearer tokens held in memory · bcrypt password hashing
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close access modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {authStatus.currentUser && (
            <div className="rounded-md border border-slate-800 bg-[#0B1120] p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Active Session</span>
                <span className="font-mono font-medium text-cyan-400 uppercase">{authStatus.currentUser.role}</span>
              </div>
              <div className="mt-1 font-medium text-slate-200">{authStatus.currentUser.displayName}</div>
              <div className="mt-1 text-slate-400">
                Account ID Masking: {authStatus.dataMaskingActive ? 'Masked (Non-Analyst minimization)' : 'Unmasked (Authorized investigator)'}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loading}
                className="mt-3 rounded border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Sign Out to Viewer Mode
              </button>
            </div>
          )}

          {!authStatus.claimed && !authStatus.envPasscodeConfigured ? (
            <form onSubmit={handleBootstrap} className="space-y-3">
              <div className="rounded-md border border-cyan-500/30 bg-cyan-950/20 p-3 text-xs text-cyan-200">
                First-run setup: Set a workspace passcode once to initialize bcrypt-hashed credentials for Analyst, Supervisor, and Admin roles.
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">Choose Workspace Passcode (min 6 chars)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="Enter a demo passcode"
                  className="mt-1 w-full rounded-md border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-cyan-600 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {loading ? 'Initializing...' : 'Initialize Roles & Sign In as Analyst'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">Select Role Account</label>
                <div className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-md bg-[#0B1120] p-1 border border-slate-800">
                  {(['analyst', 'supervisor', 'admin'] as UserRole[]).map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setRoleUsername(role)}
                      className={`rounded px-2.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                        roleUsername === role
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {role}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-slate-400">
                  {roleUsername === 'analyst' && 'Unmasked account IDs · Create/update cases · Validate model feedback.'}
                  {roleUsername === 'supervisor' && 'Unmasked account IDs · Escalate cases · Approve validated model updates.'}
                  {roleUsername === 'admin' && 'Masked account IDs (minimization) · Configure engine weights · Reset demo data.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Passcode</label>
                <div className="relative mt-1">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter workspace passcode"
                    className="w-full rounded-md border border-slate-700 bg-[#0B1120] pl-9 pr-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {loading ? 'Verifying...' : `Sign In as ${roleUsername.charAt(0).toUpperCase() + roleUsername.slice(1)}`}
              </button>
            </form>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-950/30 p-2.5 text-xs text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {info && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-950/30 p-2.5 text-xs text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{info}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
