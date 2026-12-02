import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  ClipboardCheck,
  FileSearch,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Menu,
  Network,
  Radar,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest } from './api';
import type {
  AccountProfile,
  AuthStatusResponse,
  NavSection,
  OverviewResponse,
} from './types';
import { OverviewView } from './components/OverviewView';
import { SimulatorView } from './components/SimulatorView';
import { NetworkExplorerView } from './components/NetworkExplorerView';
import { AccountInvestigationView } from './components/AccountInvestigationView';
import { IdentityView } from './components/IdentityView';
import { TransactionsAndStaView } from './components/TransactionsAndStaView';
import { ThreatIntelView } from './components/ThreatIntelView';
import { BankCollabView } from './components/BankCollabView';
import { InvestigationCentreView } from './components/InvestigationCentreView';
import { ReportsAuditView } from './components/ReportsAuditView';
import { TestingView } from './components/TestingView';
import { AuthModal } from './components/AuthModal';
import { GUIDED_DEMO_STEPS, GuidedDemoOverlay } from './components/GuidedDemoOverlay';

interface NavItem {
  id: NavSection;
  label: string;
  group: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', group: 'Core Engine', icon: LayoutDashboard },
  { id: 'pre-transfer', label: 'Pre-Transfer Prevention', group: 'Core Engine', icon: ShieldCheck },
  { id: 'identity', label: 'Identity Protection', group: 'Core Engine', icon: UserCheck },
  { id: 'transactions', label: 'Transaction Monitoring', group: 'Core Engine', icon: Activity },
  { id: 'smart-auth', label: 'Smart Authorization', group: 'Core Engine', icon: SlidersHorizontal },
  { id: 'network-explorer', label: 'Fraud Network Explorer', group: 'Graph Analytics', icon: Network },
  { id: 'mule-investigation', label: 'Mule Account Investigation', group: 'Graph Analytics', icon: FileSearch },
  { id: 'threat-intel', label: 'Threat Intelligence', group: 'Intelligence', icon: Radar },
  { id: 'bank-collab', label: 'Bank Collaboration', group: 'Intelligence', icon: Building2 },
  { id: 'investigation', label: 'Investigation Centre', group: 'Governance', icon: ClipboardCheck },
  { id: 'reports-audit', label: 'Reports and Audit Logs', group: 'Governance', icon: ListChecks },
  { id: 'testing', label: 'Testing', group: 'Governance', icon: FlaskConical },
];

export default function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [accounts, setAccounts] = useState<AccountProfile[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    claimed: false,
    envPasscodeConfigured: false,
    currentUser: null,
    dataMaskingActive: true,
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [demoActive, setDemoActive] = useState(false);
  const [demoStep, setDemoStep] = useState(0);

  const loadWorkspace = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const [authRes, ovRes, accRes] = await Promise.all([
        apiRequest<AuthStatusResponse>('/api/auth/status'),
        apiRequest<OverviewResponse>('/api/overview'),
        apiRequest<{ accounts: AccountProfile[] }>('/api/accounts'),
      ]);
      setAuthStatus(authRes);
      setOverview(ovRes);
      setAccounts(accRes.accounts);
      if (!selectedAccountId && accRes.accounts.length > 0) {
        const defaultHub = accRes.accounts.find((a) => a.id.endsWith('2007')) || accRes.accounts[0];
        setSelectedAccountId(defaultHub.id);
      }
    } finally {
      setLoadingOverview(false);
    }
  }, [selectedAccountId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleNavigate = (next: NavSection) => {
    setSection(next);
    setMobileMenuOpen(false);
  };

  const handleStartDemo = () => {
    setDemoStep(0);
    setDemoActive(true);
    setSection(GUIDED_DEMO_STEPS[0].section);
  };

  const handleDemoStepChange = (idx: number) => {
    setDemoStep(idx);
    setSection(GUIDED_DEMO_STEPS[idx].section);
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === section) || NAV_ITEMS[0];
  const groups = ['Core Engine', 'Graph Analytics', 'Intelligence', 'Governance'];

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/75 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 shrink-0 border-r border-slate-800/90 bg-[#0D1526] flex flex-col transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-800/90 px-5 py-4">
          <div>
            <div className="text-lg font-bold tracking-tight text-slate-100">Finomal</div>
            <div className="mt-0.5 text-[11px] font-medium tracking-wider text-cyan-400">
              SYNTHETIC DATA
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {groups.map((grp) => (
            <div key={grp}>
              <div className="px-2.5 text-[11px] font-medium text-slate-500">{grp}</div>
              <div className="mt-1.5 space-y-0.5">
                {NAV_ITEMS.filter((item) => item.group === grp).map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-600/20 text-cyan-300'
                          : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-cyan-400' : 'text-slate-500'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-800/90 p-4 text-xs text-slate-400">
          <div>Risk Policy · Synthetic</div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            0–29 LOW · 30–59 MED · 60+ HIGH
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumb Left — Primary Actions Right */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-6 border-b border-slate-800/90 bg-[#0B1120]/95 px-5 py-3.5 backdrop-blur">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <span className="hidden sm:inline">Finomal</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-medium text-slate-100 truncate">{activeNav.label}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-400 whitespace-nowrap">SYNTHETIC DATA</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-[#111827] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-white whitespace-nowrap shrink-0"
            >
              <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
              {authStatus.currentUser
                ? `${authStatus.currentUser.role.toUpperCase()} · Switch Role`
                : 'Role Sign In'}
            </button>
          </div>
        </header>

        {/* Active Viewport Content */}
        <main className="mx-auto w-full max-w-[1360px] flex-1 p-5 lg:p-7">
          {section === 'overview' && (
            <OverviewView
              data={overview}
              loading={loadingOverview}
              onNavigate={handleNavigate}
              onStartDemo={handleStartDemo}
            />
          )}

          {section === 'pre-transfer' && (
            <SimulatorView
              accounts={accounts}
              onAssessed={() => void loadWorkspace()}
              onNavigate={handleNavigate}
              onInspectAccount={(id) => setSelectedAccountId(id)}
            />
          )}

          {section === 'identity' && <IdentityView />}

          {section === 'transactions' && (
            <TransactionsAndStaView
              mode="transactions"
              accounts={accounts}
              onNavigate={handleNavigate}
              onInspectAccount={(id) => setSelectedAccountId(id)}
            />
          )}

          {section === 'smart-auth' && (
            <TransactionsAndStaView
              mode="smart-auth"
              accounts={accounts}
              onNavigate={handleNavigate}
              onInspectAccount={(id) => setSelectedAccountId(id)}
            />
          )}

          {section === 'network-explorer' && (
            <NetworkExplorerView
              onSelectForDeepDive={(id) => setSelectedAccountId(id)}
              onNavigate={handleNavigate}
            />
          )}

          {section === 'mule-investigation' && (
            <AccountInvestigationView
              accounts={accounts}
              selectedAccountId={selectedAccountId}
              onSelectAccountId={(id) => setSelectedAccountId(id)}
              onCaseCreated={() => void loadWorkspace()}
              onNavigate={handleNavigate}
            />
          )}

          {section === 'threat-intel' && <ThreatIntelView />}

          {section === 'bank-collab' && <BankCollabView />}

          {section === 'investigation' && (
            <InvestigationCentreView
              accounts={accounts}
              onRefreshOverview={() => void loadWorkspace()}
            />
          )}

          {section === 'reports-audit' && (
            <ReportsAuditView onDataReset={() => void loadWorkspace()} />
          )}

          {section === 'testing' && <TestingView />}
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        authStatus={authStatus}
        onClose={() => setAuthModalOpen(false)}
        onAuthChanged={loadWorkspace}
      />

      <GuidedDemoOverlay
        active={demoActive}
        stepIndex={demoStep}
        onStepChange={handleDemoStepChange}
        onClose={() => setDemoActive(false)}
      />
    </div>
  );
}
