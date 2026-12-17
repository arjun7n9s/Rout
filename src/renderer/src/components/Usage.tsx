// Usage & accounts: every account Rout's agents and chats use, with its limits, quotas or balance, who is signed in,
// and signing in or out. The numbers come from each service (see src/main/usage.ts); nothing here is estimated.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { UsageAccount, UsageReport, UsageWindow } from '@shared/types';
import { AGENT, AGENTS } from '../catalog';
import { Brand, Ic } from '../icons';
import { useStore } from '../store';

function resetsIn(time: number | null): string {
  if (!time) {
    return '';
  }
  const minutes = Math.round((time - Date.now()) / 60000);
  if (minutes <= 0) {
    return 'resets now';
  }
  if (minutes < 60) {
    return `resets in ${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `resets in ${hours}h ${minutes % 60}m`;
  }
  return `resets in ${Math.floor(hours / 24)}d ${hours % 24}h`;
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

const RADIUS = 27;
const CIRCLE = 2 * Math.PI * RADIUS;

function Ring({ window: limit }: { window: UsageWindow }) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const used = limit.usedPercent;
  return (
    <div className={`ring ${tone(used)}`} title={`${limit.label}: ${used.toFixed(1)}% used`}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className="ring-track" cx="32" cy="32" r={RADIUS} />
        <circle className="ring-fill" cx="32" cy="32" r={RADIUS} strokeDasharray={CIRCLE} strokeDashoffset={drawn ? CIRCLE * (1 - used / 100) : CIRCLE} />
      </svg>
      <b>{Math.round(used)}%</b>
      <span className="ring-label">{limit.label}</span>
      <small>{resetsIn(limit.resetsAt)}</small>
    </div>
  );
}

function money(amount: number, currency: string): string {
  if (currency === 'USD') {
    return `$${amount.toFixed(2)}`;
  }
  return `${amount.toLocaleString()} ${currency}`;
}

function AccountCard({ account, index, onChanged }: { account: UsageAccount; index: number; onChanged: () => void }) {
  const store = useStore.getState();
  const [confirming, setConfirming] = useState(false);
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
    setConfirming(false);
    if (error) {
      store.showToast(`${account.name}: ${error}`);
    } else {
      store.showToast(`Signed out of ${account.name}`);
      if (account.id === 'aiml') {
        useStore.setState({ hasAimlKey: false });
      }
    }
    onChanged();
  };
  const hottest = Math.max(0, ...account.windows.map((limit) => limit.usedPercent));
  return (
    <article className={`usage-card ${account.signedIn ? '' : 'signed-out'} ${account.windows.length ? tone(hottest) : ''}`} style={{ animationDelay: `${index * 45}ms` }}>
      <header>
        <Brand name={account.icon} className="usage-brand" />
        <div className="usage-who">
          <b>
            {account.name}
            {account.plan ? <span className="plan">{account.plan}</span> : null}
          </b>
          <small>{account.signedIn ? (account.email ?? 'Signed in') : 'Not signed in'}</small>
        </div>
        <span className={`dot ${account.signedIn ? 'on' : ''}`} title={account.signedIn ? 'Signed in' : 'Not signed in'} />
      </header>
      {account.windows.length ? (
        <div className="rings">
          {account.windows.map((limit) => (
            <Ring key={limit.label} window={limit} />
          ))}
        </div>
      ) : null}
      {account.balance ? (
        <div className="balance">
          <b>{money(account.balance.amount, account.balance.currency)}</b>
          <span>{account.balance.currency === 'credits' ? 'credits left' : 'balance'}</span>
        </div>
      ) : null}
      {account.note ? <p className="usage-note">{account.note}</p> : null}
      {!account.signedIn && !account.note ? <p className="usage-hint">{account.id === 'aiml' ? 'Add your key to see the balance here.' : 'Sign in to see its limits here.'}</p> : null}
      <p className="covers">{account.covers}</p>
      <footer>
        {confirming ? (
          <>
            <span className="confirm">Sign out of {account.name}?</span>
            <button className="btn small" onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button className="btn small warn" disabled={busy} onClick={() => void signOut()}>
              {busy ? 'Signing out…' : 'Sign out'}
            </button>
          </>
        ) : (
          <>
            {account.signedIn && account.signOut ? (
              <button className="btn small" onClick={() => setConfirming(true)}>
                {account.id === 'aiml' ? 'Remove key' : 'Sign out'}
              </button>
            ) : null}
            {!account.signedIn && account.signIn ? (
              <button className="btn small primary" onClick={signIn}>
                {account.signIn === 'key' ? 'Add key' : 'Sign in'}
              </button>
            ) : null}
            <span className="grow" />
            {account.dashboard ? (
              <button
                className="link"
                onClick={() => {
                  store.closeOverlay();
                  store.newTab(account.dashboard);
                }}
              >
                Usage page
                <Ic name="external" size={12} />
              </button>
            ) : null}
          </>
        )}
      </footer>
    </article>
  );
}

// Agents and apps that keep their limits to themselves: signing in from here, their own page where there is one.
const OTHER_AGENTS = ['grok-build', 'kiro', 'antigravity', 'bob', 'hermes'] as const;

function MoreAccounts() {
  const availability = useStore((s) => s.availability);
  const store = useStore.getState();
  const signIn = (agentId: (typeof OTHER_AGENTS)[number], name: string) => {
    void window.rout.agents.loginTerminal(agentId).then((opened: boolean) => {
      store.showToast(opened ? `Sign in to ${name} in the terminal that opened` : `${name} signs in from its own app`);
    });
  };
  return (
    <section className="usage-more">
      <h4>More agents and apps</h4>
      <p className="muted small">These don't share their limits with other apps. Sign in here, and check usage in their own app.</p>
      <div className="more-list">
        {AGENTS.filter((agent) => (OTHER_AGENTS as readonly string[]).includes(agent.id)).map((agent) => {
          const info = availability?.[agent.id];
          return (
            <div key={agent.id} className="more-row">
              <Brand name={agent.icon} className="" />
              <span className="more-name">
                <b>{agent.name}</b>
                <small>{info ? (info.available ? agent.product : 'not installed') : agent.product}</small>
              </span>
              {info?.available === false ? null : (
                <button className="btn small" onClick={() => signIn(agent.id as (typeof OTHER_AGENTS)[number], agent.name)}>
                  Sign in
                </button>
              )}
            </div>
          );
        })}
        <div className="more-row">
          <Brand name="cursor" app="cursor" className="" />
          <span className="more-name">
            <b>Cursor</b>
            <small>Usage and spend on its dashboard</small>
          </span>
          <button
            className="link"
            onClick={() => {
              store.closeOverlay();
              store.newTab('https://cursor.com/dashboard');
            }}
          >
            Usage page
            <Ic name="external" size={12} />
          </button>
        </div>
      </div>
    </section>
  );
}

/** What you asked your agents today, from the chats Rout keeps per folder. */
function TodayInRout() {
  const chats = useStore((s) => s.chats);
  const counts = useMemo(() => {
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
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  return (
    <section className="usage-today">
      <h4>Today in Rout</h4>
      {total ? (
        <div className="today-row">
          <span className="today-total">
            <b>{total}</b> {total === 1 ? 'prompt' : 'prompts'}
          </span>
          {counts.map(([agentId, count]) => (
            <span key={agentId} className="today-chip">
              <Brand name={AGENT[agentId as keyof typeof AGENT]?.icon ?? 'rout'} className="" />
              {AGENT[agentId as keyof typeof AGENT]?.name ?? agentId}
              <b>{count}</b>
            </span>
          ))}
        </div>
      ) : (
        <p className="muted small">Nothing asked yet today.</p>
      )}
    </section>
  );
}

export function UsagePanel() {
  const store = useStore.getState();
  const [report, setReport] = useState<UsageReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [, setTick] = useState(0);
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
  const limits = accounts.flatMap((account) => account.windows.map((limit) => ({ account, limit })));
  const top = limits.sort((a, b) => b.limit.usedPercent - a.limit.usedPercent)[0];
  const signedIn = accounts.filter((account) => account.signedIn).length;
  const headline = !report
    ? 'Checking your accounts…'
    : top && top.limit.usedPercent >= 85
      ? `${top.account.name} is close to its ${top.limit.label.toLowerCase()} limit`
      : top
        ? `All clear: the busiest limit is ${top.account.name} ${top.limit.label.toLowerCase()} at ${Math.round(top.limit.usedPercent)}%`
        : 'No limits to show yet';

  return (
    <div className="modal-back" onMouseDown={() => store.closeOverlay()}>
      <div className="modal usage-panel glass-strong" role="dialog" aria-label="Usage and accounts" onMouseDown={(event) => event.stopPropagation()}>
        <header className="usage-head">
          <div>
            <h3>Usage</h3>
            <p>
              {headline}
              {report ? <span className="muted"> · {signedIn} of {accounts.length} signed in</span> : null}
            </p>
          </div>
          <span className="grow" />
          <span className="updated">{report ? `updated ${ago(report.updatedAt)}` : ''}</span>
          <button className={`icon-btn ${loading ? 'spinning' : ''}`} title="Check again" onClick={() => load(true)}>
            <Ic name="reload" />
          </button>
          <button className="icon-btn" title="Close (Esc)" onClick={() => store.closeOverlay()}>
            <Ic name="close" />
          </button>
        </header>
        <div className="usage-body">
          <div className="usage-grid">
            {report
              ? accounts.map((account, index) => <AccountCard key={account.id} account={account} index={index} onChanged={() => load(true)} />)
              : Array.from({ length: 6 }, (_, index) => <div key={index} className="usage-card skeleton" />)}
          </div>
          <div className="usage-extra">
            <MoreAccounts />
            <TodayInRout />
          </div>
        </div>
      </div>
    </div>
  );
}
