import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, formatDate, formatUsd, useResource } from './api.js';
import './styles.css';

const AuthContext = createContext(null);
const useAuth = () => useContext(AuthContext);

function App() {
  const [session, setSession] = useState({ ready: false, user: null });
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    api('/api/auth/session').then((data) => setSession({ ready: true, ...data }))
      .catch(() => setSession({ ready: true, user: null }));
  }, [refresh]);
  const auth = { ...session, reload: () => setRefresh((v) => v + 1), setSession };
  return <AuthContext.Provider value={auth}><BrowserRouter><ApplicationRoutes /></BrowserRouter></AuthContext.Provider>;
}

function ApplicationRoutes() {
  const { ready, user } = useAuth();
  const location = useLocation();
  if (!ready && !['/login', '/register', '/admin/login'].includes(location.pathname)) return <LoadingScreen />;
  return <Routes>
    <Route path="/" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/admin/login" element={<LoginPage admin />} />
    <Route element={<RequireUser />}><Route element={<AppShell />}>
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/wallet" element={<WalletPage />} />
      <Route path="/deposit" element={<DepositPage />} />
      <Route path="/deposits" element={<DepositHistoryPage />} />
      <Route path="/bot/activation" element={<ActivationPage />} />
      <Route path="/bot/configuration" element={<BotConfigurationPage />} />
      <Route path="/bot/monitor" element={<BotMonitorPage />} />
      <Route path="/markets" element={<MarketsPage />} />
      <Route path="/performance" element={<PerformancePage />} />
      <Route path="/trading/history" element={<TradingHistoryPage />} />
      <Route path="/withdrawals" element={<WithdrawalsPage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/security" element={<SecurityPage />} />
      <Route element={<RequireAdmin />}>
        <Route path="/admin" element={<AdminPage kind="overview" />} />
        <Route path="/admin/users" element={<AdminPage kind="users" />} />
        <Route path="/admin/users/:id" element={<AdminPage kind="user" />} />
        <Route path="/admin/deposits" element={<AdminPage kind="deposits" />} />
        <Route path="/admin/fees" element={<AdminPage kind="fees" />} />
        <Route path="/admin/passkeys" element={<AdminPage kind="passkeys" />} />
        <Route path="/admin/bots" element={<AdminPage kind="bots" />} />
        <Route path="/admin/withdrawals" element={<AdminPage kind="withdrawals" />} />
        <Route path="/admin/reserves" element={<AdminPage kind="reserves" />} />
        <Route path="/admin/audit" element={<AdminPage kind="audit" />} />
        <Route path="/admin/security" element={<AdminPage kind="security" />} />
      </Route>
    </Route></Route>
    <Route path="*" element={<NotFoundPage />} />
  </Routes>;
}

function RequireUser() {
  const auth = useAuth(); const location = useLocation();
  if (!auth.user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
function RequireAdmin() {
  const { user } = useAuth();
  if (!user || user.role !== 'admin') return <Navigate to="/dashboard" replace />;
  if (user.mfaRequired) return <Navigate to="/security?mfa=required" replace />;
  return <Outlet />;
}

const userLinks = [
  ['Overview', '/dashboard', '01'], ['Wallet', '/wallet', '02'], ['Deposits', '/deposits', '03'],
  ['Markets', '/markets', '04'], ['Bot activation', '/bot/activation', '05'],
  ['Configuration', '/bot/configuration', '06'], ['Live monitor', '/bot/monitor', '07'],
  ['Performance', '/performance', '08'], ['Trading history', '/trading/history', '09'],
  ['Withdrawals', '/withdrawals', '10'], ['Notifications', '/notifications', '11'],
  ['Settings', '/settings', '12'], ['Security', '/security', '13']
];
const adminLinks = [
  ['Overview', '/admin', 'A1'], ['Users', '/admin/users', 'A2'], ['Deposits', '/admin/deposits', 'A3'],
  ['Passkeys', '/admin/passkeys', 'A4'], ['Bot monitor', '/admin/bots', 'A5'],
  ['Withdrawals', '/admin/withdrawals', 'A6'], ['Payout reserve', '/admin/reserves', 'A7'],
  ['Audit trail', '/admin/audit', 'A8'], ['Security', '/admin/security', 'A9']
];

function AppShell() {
  const { user } = useAuth();
  const [mobileNav, setMobileNav] = useState(false);
  const isAdminRoute = useLocation().pathname.startsWith('/admin');
  const links = isAdminRoute ? adminLinks : userLinks;
  return <div className="app-frame">
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <div className="brand-lockup"><img src="/ag-mark.svg" alt=""/><div><b>AI GENESIS</b><span>PRO · ACCOUNT SYSTEM</span></div></div>
      <div className="mode-label">{isAdminRoute ? 'ADMINISTRATION' : 'ACCOUNT'}</div>
      <nav className="side-nav" aria-label={isAdminRoute ? 'Administrator' : 'Main'}>
        {links.map(([label, href, code]) => <NavLink key={href} to={href} onClick={() => setMobileNav(false)} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><span className="nav-code">{code}</span><span>{label}</span></NavLink>)}
      </nav>
      {user.role === 'admin' && <div className="workspace-switch"><NavLink to={isAdminRoute ? '/dashboard' : '/admin'}>{isAdminRoute ? '← User workspace' : 'Admin workspace →'}</NavLink></div>}
      <div className="sidebar-bottom"><span className="status-dot"></span>AI Genesis Pro <span className="version">0.1</span></div>
    </aside>
    {mobileNav && <button className="nav-scrim" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
    <main className="main-column">
      <header className="topbar">
        <button className="mobile-menu" onClick={() => setMobileNav(!mobileNav)} aria-label="Toggle menu">☰</button>
        <div className="breadcrumbs">AI GENESIS PRO <span>/</span> {isAdminRoute ? 'ADMIN' : 'ACCOUNT'}</div>
        <div className="topbar-right">
          <NavLink to="/notifications" className="top-icon" aria-label="Notifications">◌</NavLink>
          <div className="user-chip">
            <span className="avatar">{(user.name || user.email || 'U').slice(0,1).toUpperCase()}</span>
            <span className="user-name">{user.name || user.email || 'Account'}</span>
          </div>
          <button className="quiet-button" onClick={async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); window.location.assign('/login'); }}>Sign out</button>
        </div>
      </header>
      <section className="page-wrap"><Outlet /></section>
      <footer className="app-footer"><span>AI Genesis Pro</span><span>LEDGER-FIRST ACCOUNTING · AUDITABLE ACTIONS</span></footer>
    </main>
  </div>;
}

function PageHeader({ eyebrow, title, subtitle, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>;
}
function Metric({ label, value, note, tone = '' }) { return <article className="metric-card"><div className="metric-label">{label}</div><div className={`metric-value ${tone}`}>{value}</div><div className="metric-note">{note}</div></article>; }
function EmptyState({ title = 'No records yet', body = 'New activity will appear here when it is recorded.' }) { return <div className="empty-state"><span className="empty-line"/><h3>{title}</h3><p>{body}</p></div>; }
function Panel({ title, meta, children, className = '' }) { return <section className={`panel ${className}`}><header className="panel-heading"><h2>{title}</h2>{meta && <span>{meta}</span>}</header>{children}</section>; }
function DataState({ loading, error, children, emptyTitle, emptyBody, empty }) {
  if (loading) return <div className="loading-state">Loading…</div>;
  if (error) return <div className="inline-alert" role="alert">{error.message}</div>;
  if (empty) return <EmptyState title={emptyTitle} body={emptyBody} />;
  return children;
}

/* ── AUTH PAGES ─────────────────────────────────────────────────────────── */

function AuthPage({ admin = false, defaultTab = 'signin' }) {
  const auth = useAuth(); const navigate = useNavigate(); const location = useLocation();
  const [tab, setTab] = useState(defaultTab);
  // sign-in state
  const [siEmail, setSiEmail] = useState(''); const [siPass, setSiPass] = useState(''); const [siShowPass, setSiShowPass] = useState(false);
  const [siError, setSiError] = useState(''); const [siBusy, setSiBusy] = useState(false);
  // register state
  const [ruName, setRuName] = useState(''); const [ruEmail, setRuEmail] = useState('');
  const [ruPass, setRuPass] = useState(''); const [ruConfirm, setRuConfirm] = useState('');
  const [ruShowPass, setRuShowPass] = useState(false); const [ruShowConfirm, setRuShowConfirm] = useState(false);
  const [ruError, setRuError] = useState(''); const [ruBusy, setRuBusy] = useState(false);

  if (auth.user) return <Navigate to={location.state?.from || (auth.user.role === 'admin' ? '/admin' : '/dashboard')} replace />;

  const signIn = async (e) => {
    e.preventDefault(); setSiBusy(true); setSiError('');
    try {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: siEmail, password: siPass }) });
      const session = await api('/api/auth/session');
      auth.setSession({ ready: true, ...session });
      navigate(location.state?.from || (session.user?.role === 'admin' ? '/admin' : '/dashboard'), { replace: true });
    } catch (err) { setSiError(err.message); setSiBusy(false); }
  };

  const register = async (e) => {
    e.preventDefault(); setRuError('');
    if (ruPass !== ruConfirm) { setRuError('Passwords do not match.'); return; }
    if (ruPass.length < 8) { setRuError('Password must be at least 8 characters.'); return; }
    setRuBusy(true);
    try {
      await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ name: ruName, email: ruEmail, password: ruPass }) });
      const session = await api('/api/auth/session');
      auth.setSession({ ready: true, ...session });
      navigate(session.user?.role === 'admin' ? '/admin' : '/dashboard', { replace: true });
    } catch (err) { setRuError(err.message); setRuBusy(false); }
  };

  return <div className="auth-screen">
    <div className="auth-card">
      <div className="auth-logo"><img src="/ag-mark.svg" alt="AI Genesis Pro"/></div>
      {!admin && <div className="auth-tabs">
        <button className={tab==='signin'?'auth-tab active':'auth-tab'} onClick={()=>setTab('signin')}>Sign In</button>
        <button className={tab==='signup'?'auth-tab active':'auth-tab'} onClick={()=>setTab('signup')}>Sign Up</button>
      </div>}
      {admin && <div className="auth-admin-label">Administrator Access</div>}

      {(tab==='signin'||admin) && <form className="auth-form" onSubmit={signIn}>
        <div className="auth-field">
          <label>Email</label>
          <div className="auth-input-wrap">
            <span className="auth-input-icon">✉</span>
            <input type="email" value={siEmail} onChange={e=>setSiEmail(e.target.value)} autoComplete="email" required placeholder="you@example.com"/>
          </div>
        </div>
        <div className="auth-field">
          <label>Password</label>
          <div className="auth-input-wrap">
            <span className="auth-input-icon">🔒</span>
            <input type={siShowPass?'text':'password'} value={siPass} onChange={e=>setSiPass(e.target.value)} autoComplete="current-password" required placeholder="••••••••"/>
            <button type="button" className="auth-eye" onClick={()=>setSiShowPass(v=>!v)} tabIndex={-1}>{siShowPass?'🙈':'👁'}</button>
          </div>
        </div>
        <div className="auth-forgot"><a href="#" onClick={e=>{e.preventDefault();setSiError('Password reset is handled by an administrator.');}}>Forgot password?</a></div>
        {siError && <div className="auth-error" role="alert">{siError}</div>}
        <button className="auth-submit" type="submit" disabled={siBusy}>{siBusy?'Signing in…':'Sign In'}</button>
        {!admin && <><div className="auth-divider"><span>or continue with</span></div>
        <button type="button" className="auth-social" onClick={()=>setSiError('Google sign-in requires OAuth configuration by an administrator.')}>
          <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.2l6.8-6.8C35.8 2.4 30.2 0 24 0 14.7 0 6.7 5.5 2.7 13.5l7.9 6.1C12.5 13.3 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17z"/><path fill="#FBBC05" d="M10.6 28.4A14.5 14.5 0 0 1 9.5 24c0-1.5.3-3 .7-4.4l-7.9-6.1A23.9 23.9 0 0 0 0 24c0 3.9.9 7.5 2.5 10.8l8.1-6.4z"/><path fill="#34A853" d="M24 48c6.2 0 11.4-2 15.2-5.5l-7.5-5.8c-2 1.4-4.6 2.3-7.7 2.3-6.2 0-11.5-4.2-13.4-9.9l-8.1 6.4C6.6 42.4 14.7 48 24 48z"/></svg>
          Continue with Google
        </button>
        <button type="button" className="auth-social" onClick={()=>setSiError('Apple sign-in requires OAuth configuration by an administrator.')}>
          <svg width="18" height="18" viewBox="0 0 814 1000"><path fill="currentColor" d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76 0-103.7 40.8-165.9 40.8s-105.4-57.4-155.3-127.4C46 790.8 0 663 0 541.8c0-207.5 135.4-317.6 268.3-317.6 70.9 0 130 46.4 173.9 46.4 42 0 112.6-50.1 194-50.1 31.3 0 113.8 2.6 174.5 70.5zm-170.9-141.5c31.3-37.9 53.1-90.8 53.1-143.7 0-7.3-.6-14.6-1.9-21.9-50.6 1.9-110.8 33.7-147.1 75.8-28 31.6-55.6 83.8-55.6 137.4 0 8.3 1.3 16.6 1.9 19.2 3.2.6 8.3 1.3 13.6 1.3 45.4 0 102.5-30.4 136-68.1z"/></svg>
          Continue with Apple
        </button></>}
      </form>}

      {tab==='signup' && !admin && <form className="auth-form" onSubmit={register}>
        <div className="auth-field">
          <label>Full name</label>
          <div className="auth-input-wrap">
            <span className="auth-input-icon">👤</span>
            <input value={ruName} onChange={e=>setRuName(e.target.value)} required placeholder="Your name"/>
          </div>
        </div>
        <div className="auth-field">
          <label>Email</label>
          <div className="auth-input-wrap">
            <span className="auth-input-icon">✉</span>
            <input type="email" value={ruEmail} onChange={e=>setRuEmail(e.target.value)} autoComplete="email" required placeholder="you@example.com"/>
          </div>
        </div>
        <div className="auth-field">
          <label>Password</label>
          <div className="auth-input-wrap">
            <span className="auth-input-icon">🔒</span>
            <input type={ruShowPass?'text':'password'} value={ruPass} onChange={e=>setRuPass(e.target.value)} autoComplete="new-password" required placeholder="At least 8 characters"/>
            <button type="button" className="auth-eye" onClick={()=>setRuShowPass(v=>!v)} tabIndex={-1}>{ruShowPass?'🙈':'👁'}</button>
          </div>
        </div>
        <div className="auth-field">
          <label>Confirm password</label>
          <div className="auth-input-wrap">
            <span className="auth-input-icon">🔒</span>
            <input type={ruShowConfirm?'text':'password'} value={ruConfirm} onChange={e=>setRuConfirm(e.target.value)} autoComplete="new-password" required placeholder="Repeat password"/>
            <button type="button" className="auth-eye" onClick={()=>setRuShowConfirm(v=>!v)} tabIndex={-1}>{ruShowConfirm?'🙈':'👁'}</button>
          </div>
        </div>
        {ruError && <div className="auth-error" role="alert">{ruError}</div>}
        <button className="auth-submit" type="submit" disabled={ruBusy}>{ruBusy?'Creating account…':'Create Account'}</button>
      </form>}
    </div>
  </div>;
}

function LoginPage({ admin = false }) { return <AuthPage admin={admin} defaultTab="signin"/>; }
function RegisterPage() { return <AuthPage defaultTab="signup"/>; }

/* ── USER PAGES ─────────────────────────────────────────────────────────── */

function DashboardPage(){const {data,loading,error}=useResource('/api/accounts/summary');return <><PageHeader eyebrow="ACCOUNT OVERVIEW" title="Account activity" subtitle="A clear view of your balance, allocations, and recent account events." action={<NavLink className="primary-button" to="/bot/activation">Bot access <span>→</span></NavLink>}/><div className="metric-grid"><Metric label="ACCOUNT BALANCE" value={loading?'—':formatUsd(data?.balanceCents)} note="Internal account ledger"/><Metric label="AVAILABLE BALANCE" value={loading?'—':formatUsd(data?.availableCents)} note="Not proof of payout funds"/><Metric label="TRADING ALLOCATION" value={loading?'—':formatUsd(data?.allocatedCents)} note="Active bot allocation"/><Metric label="TRADING P/L" value={loading?'—':formatUsd(data?.simulatedPnlCents)} note="Net trading result" tone={Number(data?.simulatedPnlCents||0)>=0?'value-positive':'value-negative'}/></div><div className="content-grid content-grid-main"><Panel title="Account performance" meta="LIVE"><DataState loading={loading} error={error}><div className="chart-placeholder"><div className="chart-topline"><span>LEDGER BALANCE</span><span>USD · CENTS ACCOUNTING</span></div><div className="chart-blank"><span>No account history to chart yet</span></div><div className="chart-axis"><span>Beginning balance</span><span>Current balance</span></div></div></DataState></Panel><Panel title="Account controls" meta="QUICK ACCESS"><div className="quick-list"><NavLink to="/wallet"><span><b>01</b><strong>Wallet and deposits</strong></span><i>→</i></NavLink><NavLink to="/bot/configuration"><span><b>02</b><strong>Configure trading bot</strong></span><i>→</i></NavLink><NavLink to="/withdrawals"><span><b>03</b><strong>Withdrawal requests</strong></span><i>→</i></NavLink></div></Panel></div><div className="content-grid"><ActivityPanel title="Recent account events" endpoint="/api/trading/events?limit=6"/><Panel title="Payout availability" meta="ADMIN VERIFIED"><div className="reserve-message"><div className="reserve-amount">—</div><p>Deposits are credited after administrator verification. Withdrawals require admin approval.</p><NavLink to="/withdrawals" className="text-link">View withdrawal rules →</NavLink></div></Panel></div></>;}

function WalletPage(){const {data,loading,error}=useResource('/api/accounts/summary');return <><PageHeader eyebrow="WALLET" title="Wallet overview" subtitle="Manage your USDT deposits, trading allocation, and withdrawal requests." action={<NavLink className="primary-button" to="/deposit">Make a deposit</NavLink>}/><div className="metric-grid"><Metric label="ACCOUNT BALANCE" value={loading?'—':formatUsd(data?.balanceCents)} note="Current ledger balance"/><Metric label="AVAILABLE" value={loading?'—':formatUsd(data?.availableCents)} note="Available for trading"/><Metric label="PAYOUT RESERVE" value={loading?'—':formatUsd(0)} note="Admin-controlled reserve"/><Metric label="ALLOCATED" value={loading?'—':formatUsd(data?.allocatedCents)} note="Active bot allocation"/></div><div className="content-grid content-grid-main"><Panel title="Asset channels" meta="SUPPORTED NETWORKS"><div className="provider-row"><div className="asset-token usdc">₮</div><div><b>Tether · USDT (TRC20)</b><small>TRON network · cheapest fees · submit tx hash for verification</small></div><span className="status-chip status-on">ACTIVE</span></div><div className="provider-row"><div className="asset-token usdc">₮</div><div><b>Tether · USDT (BEP20)</b><small>BNB Smart Chain · low fees · submit tx hash for verification</small></div><span className="status-chip status-on">ACTIVE</span></div><div className="provider-row"><div className="asset-token usdc">₮</div><div><b>Tether · USDT (Polygon)</b><small>Polygon network · low fees · submit tx hash for verification</small></div><span className="status-chip status-on">ACTIVE</span></div><div className="provider-row"><div className="asset-token usdc">₮</div><div><b>Tether · USDT (ERC20)</b><small>Ethereum network · higher gas fees · submit tx hash for verification</small></div><span className="status-chip status-on">ACTIVE</span></div></Panel><Panel title="Settlement policy" meta="DISCLOSURE"><p className="panel-copy">Your full deposit amount is credited with no platform fee. Deposits are credited only after administrator review and verification of your blockchain transaction hash.</p><NavLink className="text-link" to="/deposits">Review deposit records →</NavLink></Panel></div><DataState loading={loading} error={error}><p className="small-note">Balances are calculated by the backend ledger. This client has no balance-edit operation.</p></DataState></>;}

function CopyButton({text}){const [copied,setCopied]=useState(false);const copy=()=>{navigator.clipboard.writeText(text).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),2000);}).catch(()=>{});};return <button type="button" className="copy-btn" onClick={copy} title="Copy address">{copied?'✓ Copied':'Copy'}</button>;}

function DepositPage() {
  const [amount, setAmount] = useState('');
  const [selectedNetwork, setSelectedNetwork] = useState('');
  const [txHash, setTxHash] = useState('');
  const [wallets, setWallets] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api('/api/wallet-addresses').then((r) => {
      const w = r.wallets || [];
      setWallets(w);
      if (w.length && !selectedNetwork) setSelectedNetwork(w[0].network);
    }).catch(() => {});
  }, []);
  const amountCents = Math.round(parseFloat(amount || 0) * 100);
  const activeWallet = wallets.find(w => w.network === selectedNetwork);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(''); setResult(null);
    try {
      const r = await api('/api/deposits', { method: 'POST', body: JSON.stringify({ asset: 'USDT', network: selectedNetwork, amountUsd: amount, txHash }) });
      setResult(r);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <><PageHeader eyebrow="DEPOSIT" title="Deposit USDT" subtitle="Send USDT to the address below, then submit your transaction hash. Full amount credited — no platform fee."/>
    <div className="content-grid content-grid-main">
      <Panel title="Deposit details" meta="ADMIN VERIFIED">
        <form className="form-stack" onSubmit={submit}>
          <label>Network
            <select value={selectedNetwork} onChange={(e)=>setSelectedNetwork(e.target.value)}>
              {wallets.map(w=><option key={w.network} value={w.network}>{w.network}{w.tag ? ` — ${w.tag}` : ''}</option>)}
              {wallets.length===0 && <option disabled>No networks configured</option>}
            </select>
          </label>
          {activeWallet ? (
            <div className="wallet-address-box">
              <div className="wallet-address-label">Send USDT ({activeWallet.network}) to this address</div>
              <div className="wallet-address-row">
                <span className="wallet-address-text mono">{activeWallet.address}</span>
                <CopyButton text={activeWallet.address}/>
              </div>
              <div className="wallet-address-note">⚠ Only send USDT on the {activeWallet.network} network. Sending the wrong asset or network will result in permanent loss.</div>
            </div>
          ) : (
            <div className="inline-alert">No USDT wallet address configured. Contact an administrator.</div>
          )}
          <label>Amount sent (USDT = USD)<input inputMode="decimal" value={amount} onChange={(e)=>setAmount(e.target.value)} placeholder="0.00" required min="10"/></label>
          <label>Blockchain transaction hash<input value={txHash} onChange={(e)=>setTxHash(e.target.value)} placeholder="Paste your transaction hash here" required/></label>
          {amountCents > 0 && <div className="fee-row credit"><span>Amount credited to your account (no fees)</span><strong>{formatUsd(amountCents)}</strong></div>}
          {error && <div className="inline-alert" role="alert">{error}</div>}
          {result && <div className="success-alert" role="status">Deposit #{result.depositId?.slice(0,8)}… submitted. You will be credited <strong>{formatUsd(result.creditCents)}</strong> after admin verification.</div>}
          <button className="primary-button" type="submit" disabled={busy||!activeWallet||wallets.length===0}>{busy ? 'Submitting…' : 'Submit for verification'}</button>
        </form>
      </Panel>
      <Panel title="How it works" meta="DEPOSIT FLOW">
        <ul className="policy-list">
          <li>Select your asset and network above to see the deposit address.</li>
          <li>Send the exact amount of cryptocurrency to that address.</li>
          <li>Paste your transaction hash and submit.</li>
          <li>An administrator verifies the transaction on-chain.</li>
          <li>Your account is credited the full deposit amount — no platform fee.</li>
          <li>Duplicate transaction hashes are rejected.</li>
        </ul>
      </Panel>
    </div>
  </>;
}

function DepositHistoryPage(){const {data,loading,error}=useResource('/api/deposits');const rows=data?.deposits||[];return <><PageHeader eyebrow="WALLET" title="Deposit history" subtitle="Only verified deposits are credited to your account." action={<NavLink className="primary-button" to="/deposit">New deposit</NavLink>}/><Panel title="Deposit records" meta={`${rows.length} RECORDS`}><DataState loading={loading} error={error} empty={!rows.length} emptyTitle="No deposits recorded" emptyBody="Submit a deposit with your transaction hash to get started."><table className="data-table"><thead><tr><th>DATE</th><th>ASSET / NETWORK</th><th>TX HASH</th><th>GROSS</th><th>FEE</th><th>CREDITED</th><th>STATUS</th></tr></thead><tbody>{rows.map((row)=><tr key={row.id}><td>{formatDate(row.createdAt)}</td><td>{row.asset} · {row.network}</td><td className="mono">{row.txHash?row.txHash.slice(0,16)+'…':'—'}</td><td>{formatUsd(row.grossCents)}</td><td>{formatUsd(row.feeCents)}</td><td>{formatUsd(row.creditCents)}</td><td><span className="status-chip">{row.status}</span></td></tr>)}</tbody></table></DataState></Panel></>;}

function ActivationPage(){const [key,setKey]=useState('');const [status,setStatus]=useState(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);useEffect(()=>{api('/api/passkeys/status').then(setStatus).catch(()=>{});},[]);const activate=async(e)=>{e.preventDefault();setBusy(true);setError('');try{const r=await api('/api/passkeys/activate',{method:'POST',body:JSON.stringify({passkey:key})});setStatus(r);setKey('');}catch(err){setError(err.message);}finally{setBusy(false);}};return <><PageHeader eyebrow="BOT ACCESS" title="Activation passkey" subtitle="Bot controls remain unavailable until an administrator-issued key is verified."/><div className="content-grid content-grid-main"><Panel title="Activation status" meta="ACCOUNT BINDING"><div className="activation-status"><span className={`large-status ${status?.active?'is-active':''}`}>{status?.active?'ACTIVE':'INACTIVE'}</span><p>{status?.active?`Access expires ${formatDate(status.expiresAt)}.`:'No active passkey is attached to this account.'}</p></div><form className="form-stack" onSubmit={activate}><label>Enter passkey<input value={key} onChange={(e)=>setKey(e.target.value)} placeholder="Enter administrator-issued key" autoComplete="off" required/></label><button className="primary-button" disabled={busy}>{busy?'Verifying…':'Activate bot access'}</button>{error&&<div className="inline-alert" role="alert">{error}</div>}</form></Panel><Panel title="Passkey policy" meta="SECURE ACCESS"><ul className="policy-list"><li>Keys are generated and issued by an administrator.</li><li>Keys may be user-bound, time-limited, revoked, or usage-limited.</li><li>Activation attempts are checked and recorded by the server.</li><li>Expired and revoked keys cannot be reused.</li></ul></Panel></div></>;}

function BotConfigurationPage(){const {data,loading,error}=useResource('/api/trading/config');const [form,setForm]=useState(null);const [notice,setNotice]=useState('');useEffect(()=>{if(data?.configuration)setForm({...data.configuration,amountCents:data.configuration.amount_cents??data.configuration.amountCents,pair:data.configuration.pair,timeframe:data.configuration.timeframe,durationMinutes:data.configuration.duration_minutes??data.configuration.durationMinutes,riskBps:data.configuration.risk_bps??data.configuration.riskBps,stopLossBps:data.configuration.stop_loss_bps??data.configuration.stopLossBps,takeProfitBps:data.configuration.take_profit_bps??data.configuration.takeProfitBps,maxOpenPositions:data.configuration.max_open_positions??data.configuration.maxOpenPositions,maxDrawdownBps:data.configuration.max_drawdown_bps??data.configuration.maxDrawdownBps,dailyLossLimitCents:data.configuration.daily_loss_limit_cents??data.configuration.dailyLossLimitCents});},[data]);const change=(k,v)=>setForm((old)=>({...old,[k]:v}));const save=async()=>{setNotice('');try{await api('/api/trading/config',{method:'PUT',body:JSON.stringify(form)});setNotice('Configuration saved.');}catch(e){setNotice(e.message);}};const control=async(action)=>{setNotice('');try{await api(`/api/trading/${action}`,{method:'POST',body:'{}'});setNotice(`Bot ${action} accepted.`);}catch(e){setNotice(e.message);}};const fields=[['amountCents','Trading amount (USD cents)','number'],['pair','Market pair','text'],['timeframe','Timeframe','text'],['durationMinutes','Duration (minutes)','number'],['riskBps','Risk per trade (basis points)','number'],['stopLossBps','Stop loss (bps)','number'],['takeProfitBps','Take profit (bps)','number'],['maxOpenPositions','Max open positions','number'],['maxDrawdownBps','Max drawdown (bps)','number'],['dailyLossLimitCents','Daily loss limit (cents)','number']];return <><PageHeader eyebrow="TRADING BOT" title="Configuration" subtitle="Risk and balance limits are enforced server-side."/><DataState loading={loading} error={error}><div className="inline-alert">{!data?.active?'Activate a valid passkey before changing bot configuration.':`State: ${String(data.state||'inactive').toUpperCase()}.`}</div><div className="content-grid content-grid-main"><Panel title="Risk configuration" meta="BACKEND VALIDATED"><div className="config-grid">{fields.map(([key,label,type])=><label key={key}>{label}<input type={type} value={form?.[key]??''} onChange={(e)=>change(key,type==='number'?Number(e.target.value):e.target.value)} disabled={!data?.active}/></label>)}</div><div className="form-actions"><button className="primary-button" onClick={save} disabled={!data?.active||!form}>Save configuration</button>{notice&&<span className="inline-message" role="status">{notice}</span>}</div></Panel><Panel title="Operating controls" meta={`STATE · ${(data?.state||'inactive').toUpperCase()}`}><div className="control-grid"><button onClick={()=>control('start')} disabled={!data?.active}>Start</button><button onClick={()=>control('pause')} disabled={!data?.active}>Pause</button><button onClick={()=>control('resume')} disabled={!data?.active}>Resume</button><button className="danger-button" onClick={()=>control('stop')} disabled={!data?.active}>Stop</button></div><div className="form-actions"><button className="danger-button" onClick={()=>control('emergency-stop')} disabled={!data?.active}>Emergency stop</button></div></Panel></div></DataState></>;}


function EventList({events=[]}){return <div className="event-list">{events.map((event,i)=><div className="event-row" key={event.id||i}><span className="event-pin"/><div><b>{event.type||event.eventType||'Account event'}</b><p>{event.message||event.detail||'Recorded.'}</p></div><time>{formatDate(event.createdAt||event.timestamp)}</time></div>)}</div>;}
function ActivityPanel({title,endpoint}){const {data,loading,error}=useResource(endpoint);const rows=data?.events||[];return <Panel title={title} meta="AUDITABLE"><DataState loading={loading} error={error} empty={!rows.length} emptyTitle="No recent activity" emptyBody="Account and trading events appear after they are recorded."><EventList events={rows}/></DataState></Panel>;}
function PerformancePage(){const {data,loading,error}=useResource('/api/analytics/performance');return <><PageHeader eyebrow="ANALYTICS" title="Account performance" subtitle="Results are calculated from live bot positions and ledger records."/><div className="metric-grid"><Metric label="TOTAL PROFIT" value={loading?'—':formatUsd(data?.profitCents)} note="Cumulative gains"/><Metric label="TOTAL LOSS" value={loading?'—':formatUsd(data?.lossCents)} note="Cumulative losses"/><Metric label="CLOSED POSITIONS" value={loading?'—':data?.closedPositions??0} note="All time"/><Metric label="WIN RATE" value={loading?'—':`${data?.winRate??0}%`} note="Wins / closed"/></div><Panel title="Performance history" meta="LIVE"><DataState loading={loading} error={error} empty={!data?.series?.length} emptyTitle="No performance history" emptyBody="History appears after the bot records its first results."><div className="chart-placeholder"><div className="chart-blank"><span>Performance series</span></div></div></DataState></Panel></>;}
function TradingHistoryPage(){const {data,loading,error}=useResource('/api/trading/history');const rows=data?.positions||[];return <><PageHeader eyebrow="TRADING BOT" title="Trading history" subtitle="A complete record of all positions opened and closed by the bot."/><Panel title="Positions" meta={`${rows.length} RECORDS`}><DataState loading={loading} error={error} empty={!rows.length} emptyTitle="No positions yet" emptyBody="Positions appear after the bot completes its first trade."><table className="data-table"><thead><tr><th>MARKET</th><th>SIDE</th><th>OPENED</th><th>CLOSED</th><th>RESULT</th><th>STATUS</th></tr></thead><tbody>{rows.map((r)=><tr key={r.id}><td>{r.pair}</td><td>{r.side}</td><td>{formatDate(r.openedAt)}</td><td>{formatDate(r.closedAt)}</td><td>{formatUsd(r.pnlCents)}</td><td><span className="status-chip">{r.status}</span></td></tr>)}</tbody></table></DataState></Panel></>;}

function WithdrawalsPage() {
  const { data, loading, error } = useResource('/api/withdrawals');
  const { data: summary } = useResource('/api/accounts/summary');
  const rows = data?.requests || [];
  const [amount, setAmount] = useState('');
  const [network, setNetwork] = useState('TRON (TRC20)');
  const [address, setAddress] = useState('');
  const [notice, setNotice] = useState('');
  const [reqError, setReqError] = useState('');
  const [busy, setBusy] = useState(false);
  const hasPending = rows.some(r => r.status === 'pending_review' || r.status === 'approved');
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setReqError(''); setNotice('');
    try {
      const r = await api('/api/withdrawals', { method: 'POST', body: JSON.stringify({ amount, asset: 'USDT', network, destination: address }) });
      setNotice(`Withdrawal request #${r.requestId?.slice(0,8)}… submitted. Status: ${r.status}.`);
      setAmount(''); setAddress('');
    } catch (err) { setReqError(err.message); } finally { setBusy(false); }
  };
  return <><PageHeader eyebrow="ACCOUNT" title="Withdrawals" subtitle="Requests enter admin review. One request per 7-day rolling window."/>
    <div className="content-grid content-grid-main">
      <Panel title="New withdrawal request" meta="ADMIN REVIEW REQUIRED">
        {hasPending ? <div className="inline-alert">You already have a pending or approved request. Wait for it to complete or be rejected before submitting a new one.</div> :
        <form className="form-stack" onSubmit={submit}>
          <div className="fee-row"><span>Available balance</span><strong>{formatUsd(summary?.availableCents)}</strong></div>
          <label>Amount (USD)<input inputMode="decimal" value={amount} onChange={(e)=>setAmount(e.target.value)} placeholder="0.00" required/></label>
          <label>USDT Network
            <select value={network} onChange={(e)=>setNetwork(e.target.value)}>
              <option>TRON (TRC20)</option>
              <option>BNB Smart Chain (BEP20)</option>
              <option>Polygon</option>
              <option>Ethereum (ERC20)</option>
            </select>
          </label>
          <label>Destination USDT address<input value={address} onChange={(e)=>setAddress(e.target.value)} placeholder="Your USDT wallet address" required/></label>
          {reqError && <div className="inline-alert" role="alert">{reqError}</div>}
          {notice && <div className="success-alert" role="status">{notice}</div>}
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit withdrawal request'}</button>
        </form>}
        {hasPending && <NavLink to="/withdrawals" className="text-link top-gap">View your pending request below →</NavLink>}
      </Panel>
      <Panel title="Withdrawal policy" meta="7-DAY ROLLING WINDOW">
        <ul className="policy-list">
          <li>One request per 7-day rolling window.</li>
          <li>A pending request blocks a new one.</li>
          <li>Requests enter administrator review.</li>
          <li>No administrator may approve their own withdrawal.</li>
          <li>Balance is validated server-side at submission.</li>
        </ul>
      </Panel>
    </div>
    <Panel title="Request history" meta={`${rows.length} RECORDS`}>
      <DataState loading={loading} error={error} empty={!rows.length} emptyTitle="No withdrawal requests" emptyBody="Your requests will appear here after submission.">
        <table className="data-table"><thead><tr><th>DATE</th><th>AMOUNT</th><th>ASSET</th><th>ADDRESS</th><th>STATUS</th><th>NOTE</th></tr></thead>
        <tbody>{rows.map((r)=><tr key={r.id}><td>{formatDate(r.createdAt)}</td><td>{formatUsd(r.amountCents)}</td><td>{r.asset} · {r.network}</td><td className="mono">{r.destination?.slice(0,16)||'—'}</td><td><span className="status-chip">{r.status}</span></td><td>{r.rejectionReason||'—'}</td></tr>)}</tbody></table>
      </DataState>
    </Panel>
  </>;
}

function NotificationsPage(){const {data,loading,error}=useResource('/api/notifications');const rows=data?.notifications||[];return <><PageHeader eyebrow="ACCOUNT" title="Notifications" subtitle="Security, ledger, and review events associated with your account."/><Panel title="Recent notifications" meta={`${rows.length} ITEMS`}><DataState loading={loading} error={error} empty={!rows.length} emptyTitle="You're up to date" emptyBody="New account and security notices appear here."><EventList events={rows.map((n)=>({...n,type:n.title,message:n.body}))}/></DataState></Panel></>;}

function SettingsPage() {
  const { user } = useAuth();
  const [current, setCurrent] = useState(''); const [next, setNext] = useState(''); const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const changePassword = async (e) => {
    e.preventDefault(); setErr(''); setMsg('');
    if (next !== confirm) { setErr('New passwords do not match.'); return; }
    setBusy(true);
    try {
      await api('/api/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword: current, newPassword: next }) });
      setMsg('Password changed successfully. Other sessions have been signed out.');
      setCurrent(''); setNext(''); setConfirm('');
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return <><PageHeader eyebrow="ACCOUNT" title="Account settings"/>
    <div className="content-grid content-grid-main">
      <Panel title="Profile" meta="IDENTITY">
        <div className="setting-row"><span>Display name</span><b>{user.name||'Not supplied'}</b></div>
        <div className="setting-row"><span>Email</span><b>{user.email||'Not supplied'}</b></div>
        <div className="setting-row"><span>Account role</span><b>{user.role}</b></div>
      </Panel>
      <Panel title="Change password" meta="CREDENTIALS">
        <form className="form-stack" onSubmit={changePassword}>
          <label>Current password<input type="password" value={current} onChange={(e)=>setCurrent(e.target.value)} required autoComplete="current-password"/></label>
          <label>New password<input type="password" value={next} onChange={(e)=>setNext(e.target.value)} required autoComplete="new-password" placeholder="At least 8 characters"/></label>
          <label>Confirm new password<input type="password" value={confirm} onChange={(e)=>setConfirm(e.target.value)} required autoComplete="new-password"/></label>
          {err && <div className="inline-alert" role="alert">{err}</div>}
          {msg && <div className="success-alert" role="status">{msg}</div>}
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Changing…' : 'Change password'}</button>
        </form>
      </Panel>
    </div>
  </>;
}

function SecurityPage(){const {user,reload}=useAuth();const [uri,setUri]=useState('');const [code,setCode]=useState('');const [error,setError]=useState('');const [message,setMessage]=useState('');const setup=async()=>{try{const r=await api('/api/auth/totp/setup',{method:'POST',body:'{}'});setUri(r.otpauthUrl);setMessage('Enrollment started. Confirm a code from your authenticator app.');}catch(e){setError(e.message);}};const confirm=async(e)=>{e.preventDefault();try{const r=await api(user.totpEnabled?'/api/auth/totp/verify':'/api/auth/totp/confirm',{method:'POST',body:JSON.stringify({code})});setMessage(r.message||'Accepted.');setCode('');await reload();}catch(e){setError(e.message);}};return <><PageHeader eyebrow="SECURITY" title="Security settings" subtitle="Administrator actions require additional verification."/><div className="content-grid content-grid-main"><Panel title="Identity session" meta="EMAIL AUTH"><div className="setting-row"><span>Authenticated identity</span><b>{user.email||user.openId}</b></div><div className="setting-row"><span>Application role</span><b>{user.role}</b></div><p className="panel-copy">Sessions are validated server-side. All state-changing requests require a CSRF token.</p></Panel><Panel title="Administrator two-factor authentication" meta={user.role==='admin'?'REQUIRED':'ROLE RESTRICTED'}>{user.role!=='admin'?<p className="panel-copy">This control is available only to administrator accounts.</p>:<><p className="panel-copy">Set up a TOTP authenticator. Admin APIs remain restricted until verification.</p>{!user.totpEnabled&&!uri&&<button className="secondary-button" onClick={setup}>Begin authenticator enrollment</button>}{uri&&<><p className="small-note">Scan this in your authenticator app:</p><code className="uri-code">{uri}</code></>}{(user.totpEnabled||uri)&&<form className="form-stack top-gap" onSubmit={confirm}><label>6-digit code<input inputMode="numeric" value={code} onChange={(e)=>setCode(e.target.value)} autoComplete="one-time-code" required/></label><button className="primary-button">{user.totpEnabled?'Verify session':'Confirm and enable'}</button></form>}</>}{error&&<div className="inline-alert">{error}</div>}{message&&<div className="success-alert">{message}</div>}</Panel></div></>;}

/* ── ADMIN PAGE ──────────────────────────────────────────────────────────── */

function WalletAdminPanel({refetch,notice,setNotice}){
  const {data,loading,error,refetch:reload}=useResource('/api/admin/wallet-addresses');
  const wallets=data?.wallets||[];
  const [asset,setAsset]=useState('BTC');const [network,setNetwork]=useState('Bitcoin');
  const [address,setAddress]=useState('');const [label,setLabel]=useState('');const [busy,setBusy]=useState(false);
  const networkOptions={BTC:['Bitcoin'],ETH:['Ethereum'],USDC:['Ethereum','Polygon']};
  const save=async(e)=>{e.preventDefault();setBusy(true);setNotice('');
    try{await api('/api/admin/wallet-addresses',{method:'POST',body:JSON.stringify({asset,network,address,label})});
    setNotice(`Wallet address saved for ${asset} on ${network}.`);setAddress('');setLabel('');reload();}
    catch(e){setNotice(e.message);}finally{setBusy(false);}};
  const toggle=async(w)=>{try{await api(`/api/admin/wallet-addresses/${w.id}`,{method:'PATCH',body:JSON.stringify({enabled:!w.enabled})});reload();}catch(e){setNotice(e.message);}};
  return <><Panel title="Configured wallet addresses" meta="DEPOSIT DESTINATIONS">
    <DataState loading={loading} error={error} empty={!wallets.length} emptyTitle="No addresses configured" emptyBody="Add a wallet address below to show it on the deposit page.">
      <table className="data-table"><thead><tr><th>ASSET</th><th>NETWORK</th><th>ADDRESS</th><th>LABEL</th><th>STATUS</th><th>ACTION</th></tr></thead>
      <tbody>{wallets.map((w)=><tr key={w.id}>
        <td><b>{w.asset}</b></td><td>{w.network}</td>
        <td className="mono">{w.address.slice(0,20)}…</td>
        <td>{w.label||'—'}</td>
        <td><span className={`status-chip${w.enabled?' status-on':''}`}>{w.enabled?'Active':'Disabled'}</span></td>
        <td><button className="quiet-button" onClick={()=>toggle(w)}>{w.enabled?'Disable':'Enable'}</button></td>
      </tr>)}</tbody></table>
    </DataState>
  </Panel>
  <Panel title="Add / update wallet address" meta="ADMIN ACTION">
    <form className="form-stack" onSubmit={save}>
      <label>Asset<select value={asset} onChange={(e)=>{setAsset(e.target.value);setNetwork(networkOptions[e.target.value]?.[0]||'Bitcoin');}}>
        <option>BTC</option><option>ETH</option><option>USDC</option>
      </select></label>
      <label>Network<select value={network} onChange={(e)=>setNetwork(e.target.value)}>
        {(networkOptions[asset]||['Bitcoin']).map((n)=><option key={n}>{n}</option>)}
      </select></label>
      <label>Wallet address<input value={address} onChange={(e)=>setAddress(e.target.value)} placeholder="Your receiving wallet address" required/></label>
      <label>Label (optional)<input value={label} onChange={(e)=>setLabel(e.target.value)} placeholder="e.g. Main BTC wallet · Binance"/></label>
      <button className="primary-button" type="submit" disabled={busy||!address}>{busy?'Saving…':'Save wallet address'}</button>
    </form>
  </Panel></>;
}

function AdminPage({kind}){
  const {id}=useParams();
  const titleMap={overview:'Administrator overview',users:'User management',user:'User account',deposits:'Deposit management',passkeys:'Passkey management',bots:'Bot monitoring',withdrawals:'Withdrawal management',reserves:'Payout reserve monitoring',audit:'Audit logs',security:'Security controls'};
  const endpointMap={overview:'/api/admin/overview',users:'/api/admin/users',user:`/api/admin/users/${id}`,deposits:'/api/admin/deposits',passkeys:'/api/admin/passkeys',bots:'/api/admin/bots',withdrawals:'/api/admin/withdrawals',reserves:'/api/admin/reserves',audit:'/api/admin/audit',security:'/api/admin/security'};
  const {data,loading,error,refetch}=useResource(endpointMap[kind]);
  const [value,setValue]=useState('');const [expiresAt,setExpiresAt]=useState('');const [maxUses,setMaxUses]=useState(1);const [notice,setNotice]=useState('');const [rejectReason,setRejectReason]=useState('');
  const location=useLocation();
  const rows=data?.items||data?.users||data?.requests||data?.events||[];
  const act=async(path,body,refetchAfter=false)=>{setNotice('');try{const r=await api(path,{method:'POST',body:JSON.stringify(body||{})});setNotice(r.message||'Action recorded.');if(refetchAfter&&refetch)refetch();}catch(e){setNotice(e.message);}};

  return <><PageHeader eyebrow="ADMINISTRATION" title={titleMap[kind]||'Administrator'} subtitle={kind==='overview'?'Review account activity and payout controls.':`Protected ${(titleMap[kind]||'').toLowerCase()} tools. All changes are audited.`}/>
    <DataState loading={loading} error={error}>
      {kind==='overview'&&<div className="metric-grid"><Metric label="REGISTERED ACCOUNTS" value={data?.users??0} note="Total accounts"/><Metric label="PENDING DEPOSITS" value={data?.pendingDeposits??0} note="Awaiting verification"/><Metric label="ACTIVE BOTS" value={data?.activeBots??0} note="Currently running"/><Metric label="PENDING WITHDRAWALS" value={data?.pendingWithdrawals??0} note="Review queue"/></div>}

      {kind==='deposits'&&<Panel title="Verify a deposit" meta="ADMIN ACTION"><p className="panel-copy">Enter a pending deposit ID to verify (credit) or reject it.</p><div className="form-stack"><label>Deposit ID<input aria-label="Deposit ID" value={value} onChange={(e)=>setValue(e.target.value)} placeholder="Deposit UUID"/></label><div className="control-grid"><button onClick={()=>act(`/api/deposits/${encodeURIComponent(value)}/verify`,{},true)}>Verify &amp; Credit</button><button className="danger-button" onClick={()=>act(`/api/deposits/${encodeURIComponent(value)}/reject`,{reason:rejectReason||'Rejected by administrator'},true)}>Reject</button></div><label>Reject reason (optional)<input value={rejectReason} onChange={(e)=>setRejectReason(e.target.value)} placeholder="Reason for rejection"/></label></div></Panel>}

      {kind==='passkeys'&&<Panel title="Issue activation key" meta="ADMIN ACTION"><div className="form-stack"><label>Bind to user ID (optional)<input value={value} onChange={(e)=>setValue(e.target.value)} placeholder="User UUID"/></label><label>Expiration (optional)<input type="datetime-local" value={expiresAt} onChange={(e)=>setExpiresAt(e.target.value)}/></label><label>Maximum activations<input type="number" min="1" max="100" value={maxUses} onChange={(e)=>setMaxUses(Number(e.target.value))}/></label><button className="primary-button" onClick={async()=>{try{const r=await api('/api/admin/passkeys',{method:'POST',body:JSON.stringify({userId:value||null,maxUses:Number(maxUses),expiresAt:expiresAt?new Date(expiresAt).toISOString():null})});setNotice(`Passkey issued: ${r.passkey}. Copy it now — cannot be retrieved later.`);}catch(e){setNotice(e.message);}}}>Generate passkey</button></div></Panel>}

      {kind==='withdrawals'&&<Panel title="Approve / reject withdrawal" meta="DUAL CONTROL"><p className="panel-copy">Enter the request ID to approve (optionally with a tx hash) or reject.</p><div className="form-stack"><label>Request ID<input aria-label="Withdrawal request ID" value={value} onChange={(e)=>setValue(e.target.value)} placeholder="Request UUID"/></label><label>TX hash (approve only, optional)<input value={rejectReason} onChange={(e)=>setRejectReason(e.target.value)} placeholder="Blockchain tx hash"/></label><div className="control-grid"><button onClick={()=>act(`/api/admin/withdrawals/${encodeURIComponent(value)}/approve`,{txHash:rejectReason||undefined},true)}>Approve</button><button className="danger-button" onClick={()=>act(`/api/admin/withdrawals/${encodeURIComponent(value)}/reject`,{reason:'Rejected during review'},true)}>Reject</button></div></div></Panel>}

      {notice&&<div className="success-alert" role="status">{notice}</div>}
      {kind==='reserves'&&<Panel title="Verified payout reserve" meta="ADMIN CONTROLLED"><Metric label="AVAILABLE RESERVE" value={formatUsd(data?.reserveCents??0)} note="Admin-managed"/><p className="panel-copy top-gap">Maintain separate records for user balances vs. actual crypto held. Never send a payout exceeding available verified funds.</p></Panel>}
      {kind==='security'&&<Panel title="Financial and identity controls" meta="FAIL-CLOSED"><div className="setting-row"><span>Email/password auth</span><b>Active</b></div><div className="setting-row"><span>Blockchain deposits</span><b>Test mode (manual verification)</b></div><div className="setting-row"><span>Real payouts</span><b>Disabled until configured</b></div><div className="setting-row"><span>Admin TOTP</span><b>{data?.totpEnforced?'Enforced':'Pending setup'}</b></div></Panel>}
      {kind==='user'&&data?.user&&<Panel title={data.user.email||data.user.openId} meta={data.user.role.toUpperCase()}><div className="setting-row"><span>Account balance</span><b>{formatUsd(data.summary?.balanceCents)}</b></div><div className="setting-row"><span>Available</span><b>{formatUsd(data.summary?.availableCents)}</b></div><div className="setting-row"><span>Trading allocation</span><b>{formatUsd(data.summary?.allocatedCents)}</b></div></Panel>}

      <Panel title={kind==='overview'?'Recent events':titleMap[kind]||'Records'} meta={kind==='audit'?'APPEND-ONLY':''}>
        <DataState loading={false} error={null} empty={!rows.length} emptyTitle="No records available" emptyBody="Items appear here after backend records exist.">
          {kind==='audit'||kind==='bots'||kind==='overview'
            ?<EventList events={rows.map((r)=>({...r,type:r.action||r.eventType||r.status,message:r.detail||r.message||r.openId||'Recorded action'}))}/>
            :<table className="data-table"><thead><tr><th>RECORD</th><th>STATUS / ROLE</th><th>DATE</th><th>REFERENCE</th>{kind==='passkeys'&&<th>ACTION</th>}{kind==='deposits'&&<th>TX HASH</th>}{kind==='deposits'&&<th>AMOUNT</th>}</tr></thead>
            <tbody>{rows.map((r,i)=><tr key={r.id||i}>
              <td>{kind==='users'&&r.id?<NavLink to={`/admin/users/${r.id}`} className="text-link">{r.name||r.email||r.id}</NavLink>:r.name||r.email||r.asset||r.pair||r.id||'Record'}</td>
              <td>{kind==='passkeys'?`${r.status} · ${r.uses}/${r.maxUses}`:r.status||r.role||r.state||'—'}</td>
              <td>{formatDate(r.createdAt)}</td>
              <td className="mono">{r.id?.slice(0,8)||'—'}</td>
              {kind==='passkeys'&&<td>{['active','exhausted'].includes(r.status)&&<button className="quiet-button" onClick={()=>act(`/api/admin/passkeys/${r.id}/revoke`,{})}>Revoke</button>}</td>}
              {kind==='deposits'&&<td className="mono">{r.txHash?r.txHash.slice(0,16)+'…':'—'}</td>}
              {kind==='deposits'&&<td>{formatUsd(r.grossCents)} → {formatUsd(r.creditCents)}</td>}
            </tr>)}</tbody></table>}
        </DataState>
      </Panel>
      <div className="small-note">Path: <code>{location.pathname}</code> · All admin mutations require MFA + CSRF + audit logging.</div>
    </DataState>
  </>;
}

/* ── CANDLESTICK CHART (lightweight-charts via CDN) ──────────────────────── */
function CandleChart({ pair, height = 320 }) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current) return;
    let chart, candleSeries;

    function initChart(LW) {
      chart = LW.createChart(containerRef.current, {
        width: containerRef.current.clientWidth,
        height,
        layout: { background: { color: '#0b1510' }, textColor: '#7ec4a0' },
        grid: { vertLines: { color: '#1a2d22' }, horzLines: { color: '#1a2d22' } },
        crosshair: { mode: 1 },
        rightPriceScale: { borderColor: '#1a2d22' },
        timeScale: { borderColor: '#1a2d22', timeVisible: true, secondsVisible: false },
      });
      candleSeries = chart.addCandlestickSeries({
        upColor: '#3edf8e', downColor: '#e05a5a',
        borderUpColor: '#3edf8e', borderDownColor: '#e05a5a',
        wickUpColor: '#3edf8e', wickDownColor: '#e05a5a',
      });
      chartRef.current = chart;
      seriesRef.current = candleSeries;
      loadCandles();
    }

    async function loadCandles() {
      try {
        const { candles } = await api(`/api/market/candles?pair=${encodeURIComponent(pair)}&limit=120`);
        if (seriesRef.current && candles?.length) {
          seriesRef.current.setData(candles.map((c) => ({
            time: c.time, open: c.open, high: c.high, low: c.low, close: c.close,
          })));
          chartRef.current?.timeScale().fitContent();
        }
      } catch {}
    }

    // Load lightweight-charts from CDN
    if (window.LightweightCharts) {
      initChart(window.LightweightCharts);
    } else {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/lightweight-charts/4.1.3/lightweight-charts.standalone.production.js';
      script.onload = () => initChart(window.LightweightCharts);
      document.head.appendChild(script);
    }

    const resize = () => { chartRef.current?.applyOptions({ width: containerRef.current?.clientWidth || 600 }); };
    window.addEventListener('resize', resize);

    // Reload candles every 15s
    const interval = setInterval(loadCandles, 15_000);

    return () => {
      clearInterval(interval);
      window.removeEventListener('resize', resize);
      if (chartRef.current) { chartRef.current.remove(); chartRef.current = null; }
    };
  }, [pair]);

  return <div ref={containerRef} style={{ width: '100%', height: `${height}px`, borderRadius: '4px', overflow: 'hidden' }} />;
}

/* ── MARKETS PAGE ────────────────────────────────────────────────────────── */
function MarketsPage() {
  const [prices, setPrices] = useState([]);
  const [selectedPair, setSelectedPair] = useState('BTC/USD');
  const [liveSource, setLiveSource] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Initial fetch
    api('/api/market/prices').then(({ prices: p }) => { setPrices(p || []); setLoading(false); setLiveSource(p?.some((x) => x.live)); }).catch(() => setLoading(false));

    // Live stream
    const es = new EventSource('/api/market/stream');
    es.onmessage = (e) => {
      try {
        const { prices: p } = JSON.parse(e.data);
        if (p) { setPrices(p); setLiveSource(p.some((x) => x.live)); }
      } catch {}
    };
    return () => es.close();
  }, []);

  const fmtPrice = (p) => p >= 1000 ? `$${p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : p >= 1 ? `$${p.toFixed(4)}` : `$${p.toFixed(6)}`;
  const fmtPct = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;

  return <>
    <PageHeader eyebrow="MARKETS" title="Live market data" subtitle={liveSource ? 'Prices sourced from CoinGecko · 15-second refresh' : 'Simulated market data · CoinGecko unavailable'} />
    <div className="content-grid content-grid-main">
      <Panel title="Price ticker" meta={liveSource ? 'LIVE · COINGECKO' : 'LOADING'}>
        {loading ? <div className="loading-state">Loading…</div> : (
          <table className="data-table markets-table">
            <thead><tr><th>PAIR</th><th className="text-right">PRICE</th><th className="text-right">24H CHANGE</th><th></th></tr></thead>
            <tbody>
              {prices.map((row) => (
                <tr key={row.pair} className={selectedPair === row.pair ? 'row-selected' : ''} style={{ cursor: 'pointer' }} onClick={() => setSelectedPair(row.pair)}>
                  <td><b>{row.pair}</b></td>
                  <td className="text-right mono">{fmtPrice(row.price)}</td>
                  <td className={`text-right mono ${row.pct24h >= 0 ? 'value-pos' : 'value-neg'}`}>{fmtPct(row.pct24h)}</td>
                  <td><button className="quiet-button" onClick={(e) => { e.stopPropagation(); setSelectedPair(row.pair); }}>Chart</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Panel title={`${selectedPair} — 1-min candles`} meta="TRADINGVIEW LIGHTWEIGHT CHARTS">
        <CandleChart pair={selectedPair} height={340} />
        <p className="small-note top-gap">Chart shows last 2 hours of 1-minute OHLC data. Simulation only — not real exchange data.</p>
      </Panel>
    </div>
  </>;
}

/* ── BOT MONITOR (with live chart) ──────────────────────────────────────── */
function BotMonitorPage() {
  const { data, loading, error } = useResource('/api/trading/monitor');
  const [events, setEvents] = useState([]);
  const [chartPair, setChartPair] = useState('BTC/USD');

  useEffect(() => {
    // Pick the bot's active pair once data loads
    if (data?.activePair) setChartPair(data.activePair);
  }, [data?.activePair]);

  useEffect(() => {
    const stream = new EventSource('/api/trading/stream');
    stream.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data);
        setEvents((old) => [ev, ...old].slice(0, 20));
        // If the bot event names a pair, update the chart
        if (ev.pair) setChartPair(ev.pair);
      } catch {}
    };
    return () => stream.close();
  }, []);

  return <>
    <PageHeader eyebrow="TRADING BOT" title="Live monitor" subtitle="Real-time market data and bot activity." />
    <div className="metric-grid">
      <Metric label="BOT STATUS" value={loading ? '—' : data?.state?.toUpperCase() || 'INACTIVE'} note="Internal engine" />
      <Metric label="OPEN POSITIONS" value={loading ? '—' : data?.openPositions ?? 0} note="Simulation only" />
      <Metric label="WIN RATE" value={loading ? '—' : `${data?.winRate ?? 0}%`} note="Closed positions" />
      <Metric label="SESSION TIME" value={loading ? '—' : data?.sessionDuration || '—'} note="Worker runtime" />
    </div>
    <div className="content-grid content-grid-main">
      <Panel title={`${chartPair} — bot trading pair`} meta="LIVE CHART">
        <CandleChart pair={chartPair} height={300} />
      </Panel>
      <Panel title="Execution stream" meta="SERVER-SENT EVENTS">
        <DataState loading={loading} error={error} empty={!events.length && !(data?.recentEvents?.length)} emptyTitle="No live events" emptyBody="Events appear after the bot starts trading.">
          <EventList events={events.length ? events : data?.recentEvents || []} />
        </DataState>
      </Panel>
    </div>
  </>;
}

function NotFoundPage(){return <div className="login-screen"><div className="login-card"><div className="eyebrow">404 · NOT FOUND</div><h1>This page is not available.</h1><NavLink to="/dashboard" className="text-link">Return to account →</NavLink></div></div>;}
function LoadingScreen(){return <div className="loading-screen"><img src="/ag-mark.svg" alt=""/><span>Loading secure workspace…</span></div>;}

createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);
