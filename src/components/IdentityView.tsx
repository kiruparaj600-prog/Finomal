import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api';

interface LoginEventItem {
  id: string;
  accountId: string;
  holderName: string;
  timestamp: string;
  deviceId: string;
  deviceFamiliarity: string;
  region: string;
  homeRegion: string;
  ipGeoMismatch: boolean;
  failedAttempts: number;
  loginHour: number;
  usualWindow: string;
  sessionAnomaly: boolean;
  identityScore: number;
  recommendedStep: string;
}

export const IdentityView: React.FC = () => {
  const [events, setEvents] = useState<LoginEventItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'elevated' | 'new_device'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ events: LoginEventItem[] }>('/api/identity')
      .then((res) => {
        if (active) setEvents(res.events);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = events.filter((ev) => {
    if (filter === 'elevated') return ev.identityScore >= 30;
    if (filter === 'new_device') return ev.deviceFamiliarity !== 'known';
    return true;
  });

  const elevatedCount = events.filter((e) => e.identityScore >= 30).length;
  const geoMismatchCount = events.filter((e) => e.ipGeoMismatch).length;
  const newDeviceCount = events.filter((e) => e.deviceFamiliarity === 'new').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#111827] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Identity Protection (IIP)</h2>
          <p className="text-xs text-slate-400">
            Evaluates device familiarity, login-hour baseline, IP geolocation drift, failed-login bursts, and session anomalies. Note: a new device or location alone never forces HIGH risk.
          </p>
        </div>

        <div className="flex items-center rounded border border-slate-800 bg-[#0B1120] p-0.5 text-xs">
          {[
            { id: 'all', label: 'All Logins' },
            { id: 'elevated', label: 'Identity Score >= 30' },
            { id: 'new_device', label: 'New / Recent Device' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as typeof filter)}
              className={`rounded px-3 py-1.5 font-medium whitespace-nowrap ${
                filter === tab.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Simulated Login Events</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">{events.length}</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Elevated Identity Alerts</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-amber-400 tabular-nums">{elevatedCount}</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">New Device Logins</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-cyan-300 tabular-nums">{newDeviceCount}</div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">IP / Geo Mismatches</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-red-400 tabular-nums">{geoMismatchCount}</div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#111827]">
        {loading ? (
          <div className="p-6 text-xs text-slate-400">Loading simulated identity history...</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 font-medium">Device</th>
                <th className="px-4 py-3 font-medium">Region vs Home</th>
                <th className="px-4 py-3 font-medium">Login Hour</th>
                <th className="px-4 py-3 font-medium text-right">Failed</th>
                <th className="px-4 py-3 font-medium text-right">IIP Score</th>
                <th className="px-4 py-3 font-medium">Recommended Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((ev) => {
                const scoreColor =
                  ev.identityScore >= 60 ? 'text-red-400' : ev.identityScore >= 30 ? 'text-amber-400' : 'text-emerald-400';
                return (
                  <tr key={ev.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-mono text-slate-400">{ev.id}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-slate-200">{ev.accountId}</div>
                      <div className="text-slate-500">{ev.holderName}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-slate-200">{ev.deviceId}</div>
                      <div className="text-slate-400 capitalize">{ev.deviceFamiliarity}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={ev.ipGeoMismatch ? 'text-amber-300' : 'text-slate-300'}>
                        {ev.region}
                      </span>{' '}
                      <span className="text-slate-500">/ {ev.homeRegion}</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-300">
                      {String(ev.loginHour).padStart(2, '0')}:00 <span className="text-slate-500">({ev.usualWindow})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-200">
                      {ev.failedAttempts}
                    </td>
                    <td className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${scoreColor}`}>
                      {ev.identityScore}
                    </td>
                    <td className="px-4 py-2.5 text-slate-300">{ev.recommendedStep}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
