// Usage & accounts: every account Rout's agents and chats use, with its limits, quotas or balance, who is signed in,
// and signing in or out. The numbers come from each service (see src/main/usage.ts); nothing here is estimated.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { UsageAccount, UsageReport, UsageWindow } from '@shared/types';
import { AGENT, AGENTS } from '../catalog';
import { Brand, Ic } from '../icons';
import { useStore } from '../store';

function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function resetsIn(time: number | null): string {
  if (!time) {
    return '';
  }
  return time <= Date.now() ? 'resets now' : `resets in ${duration(time - Date.now())}`;
}

function tone(used: number): 'ok' | 'warm' | 'hot' {
  return used >= 85 ? 'hot' : used >= 60 ? 'warm' : 'ok';
}

function ago(time: number | undefined): string {
  if (!time) {
    return '';
  }
  const seconds = Math.round((Date.now() - time) / 1000);
  return seconds < 10 ? 'just now' : seconds < 60 ? `${seconds}s ago` : `${Math.round(seconds / 60)}m ago`;
}

function money(amount: number, currency: string): string {
  return currency === 'USD' ? `$${amount.toFixed(2)}` : `${amount.toLocaleString()} ${currency}`;
}

/** A limit as a bar that fills in when it first shows. */
function LimitBar({ limit }: { limit: UsageWindow }) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const used = limit.usedPercent;
  return (
    <div className={`limit ${tone(used)}`}>
      <span className="limit-label">{limit.label}</span>
      <span className="limit-track">
        <span className="limit-fill" style={{ width: drawn ? `${Math.max(used, 1.5)}%` : '0%' }} />
      </span>
      <b className="limit-value">{used < 10 && used > 0 ? used.toFixed(1) : Math.round(used)}%</b>
      <small className="limit-reset">{resetsIn(limit.resetsAt)}</small>
    </div>
  );
}

function useAccountActions(account: UsageAccount, onChanged: () => void) {
  const store = useStore.getState();
  const [busy, setBusy] = useState(false);
  const signIn = () => {
    if (account.signIn === 'terminal') {
      const agentId = account.id === 'claude' ? 'claude-code' : account.id === 'gemini' ? 'gemini' : 'codex';
      void window.rout.agents.loginTerminal(agentId);
      store.showToast(`Sign in to ${account.name} in the terminal that opened, then come back here`);
    } else if (account.signIn === 'key' || account.signIn === 'web') {
      store.closeOverlay();
      store.toggleDrawer(account.id === 'aiml' ? 'aiml' : account.id === 'chatgpt-web' ? 'chatgpt' : 'gemini');
    }
  };
  const signOut = async () => {
    setBusy(true);
    const error = account.id === 'aiml' ? await window.rout.secrets.set('aiml', '').then(() => null) : await window.rout.usage.signOut(account.id);
    setBusy(false);
    if (error) {
      store.showToast(`${account.name}: ${error}`);
    } else {
      store.showToast(account.id === 'aiml' ? 'AIML key removed' : `Signed out of ${account.name}`);
      if (account.id === 'aiml') {
        useStore.setState({ hasAimlKey: false });
      }
    }
    onChanged();
  };
  const openDashboard = () => {
    if (account.dashboard) {
      store.closeOverlay();
      store.newTab(account.dashboard);
    }
  };
  return { busy, signIn, signOut, openDashboard };
}

function AccountRow({ account, index, onChanged }: { account: UsageAccount; index: number; onChanged: () => void }) {
  const { busy, signIn, signOut, openDashboard } = useAccountActions(account, onChanged);
  const [confirming, setConfirming] = useState(false);
  if (!account.signedIn) {
    return (
      <div className="acct-row slim" style={{ animationDelay: `${index * 35}ms` }}>
        <Brand name={account.icon} className="acct-icon" />
        <span className="acct-who">
          <b>{account.name}</b>
          <small title={account.covers}>{account.covers}</small>
        </span>
        <button className="pill-btn accent" onClick={signIn}>
          {account.signIn === 'key' ? 'Add key' : 'Sign in'}
        </button>
      </div>
    );
  }
  return (
    <div className="acct-row" style={{ animationDelay: `${index * 35}ms` }}>
      <div className="acct-top">
        <Brand name={account.icon} className="acct-icon" />
        <span className="acct-who">
          <b>
            {account.name}
            {account.plan ? <span className="plan">{account.plan}</span> : null}
          </b>
          <small>{account.email ?? 'Signed in'}</small>
        </span>
        {confirming ? (
          <span className="acct-confirm">
            Sign out?
            <button className="pill-btn" onClick={() => setConfirming(false)}>
              Keep
            </button>
            <button className="pill-btn danger" disabled={busy} onClick={() => void signOut().then(() => setConfirming(false))}>
              {busy ? 'Signing out…' : account.id === 'aiml' ? 'Remove key' : 'Sign out'}
            </button>
          </span>
        ) : (
          <span className="acct-actions">
            {account.signOut ? (
              <button className="pill-btn quiet" onClick={() => setConfirming(true)}>
                {account.id === 'aiml' ? 'Remove key' : 'Sign out'}
              </button>
            ) : null}
            {account.dashboard ? (
              <button className="round-btn" title={`${account.name} usage page`} onClick={openDashboard}>
                <Ic name="external" size={13} />
              </button>
            ) : null}
          </span>
        )}
      </div>
      {account.windows.length ? (
        <div className="limits">
          {account.windows.map((limit) => (
            <LimitBar key={limit.label} limit={limit} />
          ))}
        </div>
      ) : null}
      {account.balance ? (
        <div className="acct-balance">
          <b>{money(account.balance.amount, account.balance.currency)}</b>
          <span>{account.balance.currency === 'credits' ? 'credits left' : 'balance'}</span>
        </div>
      ) : null}
      {account.note ? <p className="acct-note">{account.note}</p> : null}
    </div>
  );
}

// Agents and apps that keep their limits to themselves: signing in from here, their own page where there is one.
const OTHER_AGENTS = ['grok-build', 'kiro', 'antigravity', 'bob', 'hermes'] as const;

function OtherAgents() {
  const availability = useStore((s) => s.availability);
  const store = useStore.getState();
  const signIn = (agentId: string, name: string) => {
    void window.rout.agents.loginTerminal(agentId as (typeof OTHER_AGENTS)[number]).then((opened: boolean) => {
      store.showToast(opened ? `Sign in to ${name} in the terminal that opened` : `${name} signs in from its own app`);
    });
  };
  const agents = AGENTS.filter((agent) => (OTHER_AGENTS as readonly string[]).includes(agent.id));
  return (
    <section className="usage-section">
      <div className="section-head">
        <h4>Other agents</h4>
        <span className="muted small">They keep their limits to themselves: check those in their own app.</span>
      </div>
      <div className="chip-grid">
        {agents.map((agent) => {
          const missing = availability?.[agent.id]?.available === false;
          return (
            <button
              key={agent.id}
              className={`agent-chip ${missing ? 'missing' : ''}`}
              disabled={missing}
              title={missing ? `${agent.name} isn't installed` : `Sign in to ${agent.name}`}
              onClick={() => signIn(agent.id, agent.name)}
            >
              <Brand name={agent.icon} className="" />
              <span>{agent.name}</span>
              <small>{missing ? 'not installed' : 'Sign in'}</small>
            </button>
          );
        })}
        <button
          className="agent-chip"
          title="Cursor's usage and spend"
          onClick={() => {
            store.closeOverlay();
            store.newTab('https://cursor.com/dashboard');
          }}
        >
          <Brand name="cursor" app="cursor" className="" />
          <span>Cursor</span>
          <small>Usage page ↗</small>
        </button>
      </div>
    </section>
  );
}

function useTodayCounts(): Array<[string, number]> {
  const chats = useStore((s) => s.chats);
  return useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const perAgent = new Map<string, number>();
    for (const list of Object.values(chats)) {
      for (const chat of list) {
        const asked = chat.messages.filter((message) => message.role === 'user' && message.at >= start.getTime()).length;
        if (asked) {
          perAgent.set(chat.agentId, (perAgent.get(chat.agentId) ?? 0) + asked);
        }
      }
    }
    return [...perAgent.entries()].sort((a, b) => b[1] - a[1]);
  }, [chats]);
}

function Stat({ value, label, detail, tint }: { value: string; label: string; detail?: string; tint?: string }) {
  return (
    <div className={`stat ${tint ?? ''}`}>
      <b>{value}</b>
      <span>{label}</span>
      {detail ? <small>{detail}</small> : null}
    </div>
  );
}

export function UsagePanel() {
  const store = useStore.getState();
  const [report, setReport] = useState<UsageReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [, setTick] = useState(0);
  const today = useTodayCounts();
  const load = useCallback((force: boolean) => {
    setLoading(true);
    window.rout.usage
      .report(force)
      .then((next) => setReport(next))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    load(false);
    const refresh = setInterval(() => load(false), 60000);
    // Countdowns and "updated … ago" stay current.
    const clock = setInterval(() => setTick((tick) => tick + 1), 15000);
    const onFocus = () => load(false);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(refresh);
      clearInterval(clock);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  const accounts = report?.accounts ?? [];
  const signedIn = accounts.filter((account) => account.signedIn);
  const signedOut = accounts.filter((account) => !account.signedIn);
  const limits = signedIn.flatMap((account) => account.windows.map((limit) => ({ account, limit })));
  const busiest = [...limits].sort((a, b) => b.limit.usedPercent - a.limit.usedPercent)[0];
  const nextReset = limits.filter((item) => item.limit.resetsAt && item.limit.resetsAt > Date.now()).sort((a, b) => (a.limit.resetsAt ?? 0) - (b.limit.resetsAt ?? 0))[0];
  const asked = today.reduce((sum, [, count]) => sum + count, 0);

  return (
    <div className="modal-back" onMouseDown={() => store.closeOverlay()}>
      <div className="modal usage-panel glass-strong" role="dialog" aria-label="Usage and accounts" onMouseDown={(event) => event.stopPropagation()}>
        <header className="usage-head">
          <div>
            <h3>Usage</h3>
            <p>Limits, quotas and credits for every account Rout uses.</p>
          </div>
          <span className="grow" />
          <span className="updated">{report ? `Updated ${ago(report.updatedAt)}` : 'Checking…'}</span>
          <button className={`round-btn ${loading ? 'spinning' : ''}`} title="Check again" onClick={() => load(true)}>
            <Ic name="reload" size={15} />
          </button>
          <button className="round-btn" title="Close (Esc)" onClick={() => store.closeOverlay()}>
            <Ic name="close" size={13} />
          </button>
        </header>
        <div className="usage-body">
          <div className="stats">
            <Stat value={report ? `${signedIn.length}/${accounts.length}` : '–'} label="Signed in" detail={signedIn.map((account) => account.name).join(', ') || 'none yet'} />
            <Stat
              value={busiest ? `${Math.round(busiest.limit.usedPercent)}%` : '–'}
              label="Busiest limit"
              detail={busiest ? `${busiest.account.name} · ${busiest.limit.label}` : 'nothing to show yet'}
              tint={busiest ? tone(busiest.limit.usedPercent) : ''}
            />
            <Stat
              value={nextReset?.limit.resetsAt ? duration(nextReset.limit.resetsAt - Date.now()) : '–'}
              label="Next reset"
              detail={nextReset ? `${nextReset.account.name} · ${nextReset.limit.label}` : ''}
            />
            <Stat value={String(asked)} label={asked === 1 ? 'Prompt today' : 'Prompts today'} detail={today.slice(0, 3).map(([agentId, count]) => `${AGENT[agentId as keyof typeof AGENT]?.name ?? agentId} ${count}`).join(' · ') || 'in Rout'} />
          </div>
          <section className="usage-section">
            <div className="section-head">
              <h4>Accounts</h4>
            </div>
            <div className="acct-group">
              {report
                ? [...signedIn, ...signedOut].map((account, index) => <AccountRow key={account.id} account={account} index={index} onChanged={() => load(true)} />)
                : Array.from({ length: 4 }, (_, index) => <div key={index} className="acct-row skeleton" />)}
            </div>
          </section>
          <OtherAgents />
        </div>
      </div>
    </div>
  );
}
