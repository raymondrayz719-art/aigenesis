/**
 * AI Genesis Pro — Authentication
 * Email + password auth with JWT sessions, CSRF protection, admin TOTP.
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import speakeasy from 'speakeasy';
import { uuid, nowIso } from './db.js';
import { writeAudit } from './audit.js';

const SESSION_COOKIE = 'ag_session';
const SESSION_SECONDS = 8 * 60 * 60;

const parseCookies = (header = '') =>
  Object.fromEntries(
    header.split(';').map((p) => p.trim()).filter(Boolean).map((p) => {
      const i = p.indexOf('=');
      return [decodeURIComponent(p.slice(0, i)), decodeURIComponent(p.slice(i + 1))];
    })
  );

const jwtSecret = () => {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET environment variable is required.');
  return s;
};

const cookieOptions = (maxAge) => {
  const isHttp = (process.env.PUBLIC_APP_URL || 'http://localhost').startsWith('http://localhost') ||
                 (process.env.PUBLIC_APP_URL || '').startsWith('http://127');
  return `Path=/; HttpOnly; ${isHttp ? 'SameSite=Lax' : 'Secure; SameSite=None'}; Max-Age=${maxAge}`;
};

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [, salt, hash] = stored.split(':');
    const candidate = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
  } catch { return false; }
}

function encryptTotp(secret) {
  const key = crypto.createHash('sha256').update(`${jwtSecret()}:ai-genesis-admin-totp`).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptTotp(value) {
  const [ivText, tagText, bodyText] = String(value || '').split('.');
  if (!ivText || !tagText || !bodyText) throw new Error('Administrator authenticator is not configured.');
  const key = crypto.createHash('sha256').update(`${jwtSecret()}:ai-genesis-admin-totp`).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(bodyText, 'base64url')), decipher.final()]).toString('utf8');
}

export function createAuth(db) {
  function signSession(user, mfaUntil = null) {
    const now = Math.floor(Date.now() / 1000);
    const jti = uuid();
    const claims = { openId: user.id, email: user.email, ...(mfaUntil ? { mfaUntil } : {}) };
    const token = jwt.sign(claims, jwtSecret(), {
      algorithm: 'HS256', expiresIn: SESSION_SECONDS,
      subject: user.id, jwtid: jti, issuer: 'ai-genesis-pro',
    });
    db.prepare('INSERT INTO sessions(id,user_id,expires_at,created_at) VALUES(?,?,?,?)')
      .run(jti, user.id, new Date((now + SESSION_SECONDS) * 1000).toISOString(), nowIso());
    return token;
  }

  function setSessionCookie(res, user, mfaUntil = null) {
    const token = signSession(user, mfaUntil);
    res.append('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieOptions(SESSION_SECONDS)}`);
  }

  function loadAuth(req) {
    const token = parseCookies(req.headers.cookie || '')[SESSION_COOKIE];
    if (!token) return null;
    try {
      const claims = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'], issuer: 'ai-genesis-pro' });
      if (!claims.sub || !claims.jti) return null;
      const session = db.prepare(
        'SELECT * FROM sessions WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>?'
      ).get(claims.jti, claims.sub, nowIso());
      if (!session) return null;
      const user = db.prepare('SELECT * FROM users WHERE id=?').get(claims.sub);
      if (!user || user.disabled) return null;
      const mfaUntil = Number(claims.mfaUntil || 0);
      return {
        userId: user.id, openId: user.id, email: user.email, name: user.display_name,
        role: user.role, totpEnabled: Boolean(user.totp_enabled), mfaUntil,
        sessionId: claims.jti,
        mfaRequired: user.role === 'admin' && (!user.totp_enabled || mfaUntil < Date.now()),
      };
    } catch { return null; }
  }

  const csrfToken = (auth) =>
    crypto.createHmac('sha256', jwtSecret())
      .update(`csrf:${auth.userId}:${auth.sessionId}`).digest('base64url');

  const requireAuth = (req, res, next) => {
    const auth = loadAuth(req);
    if (!auth) return res.status(401).json({ error: 'Sign in is required.', code: 'unauthenticated' });
    req.auth = auth; next();
  };

  const requireAdmin = (req, res, next) => {
    if (!req.auth) req.auth = loadAuth(req);
    if (!req.auth) return res.status(401).json({ error: 'Sign in is required.', code: 'unauthenticated' });
    if (req.auth.role !== 'admin') return res.status(403).json({ error: 'Administrator access is required.', code: 'forbidden' });
    if (!req.auth.totpEnabled) return res.status(428).json({ error: 'Set up administrator two-factor authentication before using admin tools.', code: 'mfa_setup_required' });
    if (req.auth.mfaUntil < Date.now()) return res.status(428).json({ error: 'Verify your administrator authenticator before continuing.', code: 'mfa_required' });
    next();
  };

  const requireCsrf = (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const auth = req.auth || loadAuth(req);
    if (!auth) return res.status(401).json({ error: 'Sign in is required.', code: 'unauthenticated' });
    req.auth = auth;
    const token = req.get('x-csrf-token') || '';
    const expected = csrfToken(auth);
    const a = Buffer.from(token), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
      return res.status(403).json({ error: 'Request security check failed. Refresh the page and retry.', code: 'csrf_failed' });
    next();
  };

  async function register(req, res) {
    const { email, password, name } = req.body || {};
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return res.status(400).json({ error: 'A valid email address is required.', code: 'invalid_email' });
    if (!password || typeof password !== 'string' || password.length < 8)
      return res.status(400).json({ error: 'Password must be at least 8 characters.', code: 'password_too_short' });
    if (!name || typeof name !== 'string' || name.trim().length < 2)
      return res.status(400).json({ error: 'Display name is required (at least 2 characters).', code: 'invalid_name' });
    const existing = db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase());
    if (existing) return res.status(409).json({ error: 'An account with this email already exists.', code: 'email_taken' });
    const id = uuid(); const now = nowIso();
    const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    const isAdminEmail = adminEmails.includes(email.toLowerCase());
    const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
    // Admin if: email is in ADMIN_EMAILS list, OR no users exist yet (first user fallback)
    const role = (isAdminEmail || userCount === 0) ? 'admin' : 'user';
    db.prepare('INSERT INTO users(id,open_id,email,display_name,role,password_hash,email_verified,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)')
      .run(id, id, email.toLowerCase(), name.trim(), role, hashPassword(password), now, now);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    writeAudit(db, { actor: { userId: id, openId: id }, action: 'auth.register', resourceType: 'user', resourceId: id, outcome: 'success' });
    setSessionCookie(res, user);
    return res.status(201).json({ authenticated: true, role: user.role });
  }

  async function login(req, res) {
    const { email, password } = req.body || {};
    if (!email || !password)
      return res.status(400).json({ error: 'Email and password are required.', code: 'missing_credentials' });
    let user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email).toLowerCase());
    const passwordOk = user ? verifyPassword(password, user.password_hash || '') : false;
    if (!user || !passwordOk || user.disabled)
      return res.status(401).json({ error: 'Invalid email or password.', code: 'invalid_credentials' });
    // Auto-promote to admin if email is now in ADMIN_EMAILS but role hasn't been updated yet
    const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (adminEmails.includes(user.email) && user.role !== 'admin') {
      db.prepare('UPDATE users SET role=?,updated_at=? WHERE id=?').run('admin', nowIso(), user.id);
      user = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
    }
    writeAudit(db, { actor: { userId: user.id, openId: user.id }, action: 'auth.login', resourceType: 'session', outcome: 'success' });
    setSessionCookie(res, user);
    return res.json({ authenticated: true, role: user.role });
  }

  function sessionInfo(req) {
    const auth = loadAuth(req);
    if (!auth) return { authenticated: false, oauthConfigured: false };
    return {
      authenticated: true, oauthConfigured: false, csrfToken: csrfToken(auth),
      user: { id: auth.userId, openId: auth.openId, email: auth.email, name: auth.name,
              role: auth.role, mfaRequired: auth.mfaRequired, totpEnabled: auth.totpEnabled },
    };
  }

  function logout(req, res) {
    const auth = loadAuth(req);
    if (auth && auth.sessionId) {
      db.prepare('UPDATE sessions SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL')
        .run(nowIso(), auth.sessionId, auth.userId);
      writeAudit(db, { actor: auth, action: 'auth.logout', resourceType: 'session', outcome: 'success' });
    }
    res.append('Set-Cookie', `${SESSION_COOKIE}=; ${cookieOptions(0)}`);
    return res.json({ ok: true });
  }

  function setupTotp(req) {
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.auth.userId);
    if (user.role !== 'admin') throw Object.assign(new Error('Administrator access is required.'), { status: 403 });
    if (user.totp_enabled && req.auth.mfaUntil < Date.now())
      throw Object.assign(new Error('Verify the current authenticator before replacing it.'), { status: 428 });
    const secret = speakeasy.generateSecret({ name: `AI Genesis Pro (${user.email})` });
    db.prepare('UPDATE users SET totp_secret_ciphertext=?,totp_enabled=0,updated_at=? WHERE id=?')
      .run(encryptTotp(secret.base32), nowIso(), user.id);
    writeAudit(db, { actor: req.auth, action: 'admin.totp.setup.started', resourceType: 'user', resourceId: user.id });
    return { otpauthUrl: secret.otpauth_url };
  }

  function confirmTotp(req, res) {
    const { code } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.auth.userId);
    if (user.role !== 'admin' || !user.totp_secret_ciphertext)
      throw Object.assign(new Error('Start authenticator enrollment first.'), { status: 400 });
    const secret = decryptTotp(user.totp_secret_ciphertext);
    if (!speakeasy.totp.verify({ secret, encoding: 'base32', token: String(code || ''), window: 1 }))
      throw Object.assign(new Error('Authenticator code is invalid.'), { status: 400 });
    db.prepare('UPDATE users SET totp_enabled=1,updated_at=? WHERE id=?').run(nowIso(), user.id);
    writeAudit(db, { actor: req.auth, action: 'admin.totp.enabled', resourceType: 'user', resourceId: user.id });
    const updated = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
    setSessionCookie(res, updated, Date.now() + 10 * 60 * 1000);
    return { message: 'Administrator two-factor authentication enabled.' };
  }

  function verifyTotp(req, res) {
    const { code } = req.body || {};
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.auth.userId);
    if (user.role !== 'admin' || !user.totp_enabled || !user.totp_secret_ciphertext)
      throw Object.assign(new Error('Administrator authenticator is not enabled.'), { status: 400 });
    const secret = decryptTotp(user.totp_secret_ciphertext);
    if (!speakeasy.totp.verify({ secret, encoding: 'base32', token: String(code || ''), window: 1 }))
      throw Object.assign(new Error('Authenticator code is invalid.'), { status: 400 });
    setSessionCookie(res, user, Date.now() + 10 * 60 * 1000);
    writeAudit(db, { actor: req.auth, action: 'admin.totp.verified', resourceType: 'session' });
    return { message: 'Administrator verification accepted.' };
  }

  function changePassword(req, res) {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword)
      throw Object.assign(new Error('Current and new password are required.'), { status: 400 });
    if (newPassword.length < 8)
      throw Object.assign(new Error('New password must be at least 8 characters.'), { status: 400 });
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.auth.userId);
    if (!verifyPassword(currentPassword, user.password_hash || ''))
      throw Object.assign(new Error('Current password is incorrect.'), { status: 401 });
    db.prepare('UPDATE users SET password_hash=?,updated_at=? WHERE id=?')
      .run(hashPassword(newPassword), nowIso(), user.id);
    db.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND id!=? AND revoked_at IS NULL")
      .run(nowIso(), user.id, req.auth.sessionId);
    writeAudit(db, { actor: req.auth, action: 'auth.password.changed', resourceType: 'user', resourceId: user.id });
    return res.json({ ok: true });
  }

  return {
    loadAuth, requireAuth, requireAdmin, requireCsrf,
    register, login, sessionInfo, logout,
    setupTotp, confirmTotp, verifyTotp, changePassword,
    oauthConfigured: () => false,
  };
}

/**
 * Called once at startup. Seeds admin accounts from env vars.
 * Supports up to 5 admins via ADMIN_EMAIL, ADMIN2_EMAIL … ADMIN5_EMAIL.
 * Each needs a matching ADMIN_PASSWORD / ADMIN2_PASSWORD … etc.
 * Safe to call on every boot — creates if missing, refreshes password if changed.
 */
export function seedAdminAccount(db) {
  const makeHash = (s) => {
    const buf = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(s, buf, 64).toString('hex');
    return `${buf}:${hash}`;
  };

  const slots = [
    { emailKey: 'ADMIN_EMAIL',  passKey: 'ADMIN_PASSWORD',  nameKey: 'ADMIN_NAME'  },
    { emailKey: 'ADMIN2_EMAIL', passKey: 'ADMIN2_PASSWORD', nameKey: 'ADMIN2_NAME' },
    { emailKey: 'ADMIN3_EMAIL', passKey: 'ADMIN3_PASSWORD', nameKey: 'ADMIN3_NAME' },
    { emailKey: 'ADMIN4_EMAIL', passKey: 'ADMIN4_PASSWORD', nameKey: 'ADMIN4_NAME' },
    { emailKey: 'ADMIN5_EMAIL', passKey: 'ADMIN5_PASSWORD', nameKey: 'ADMIN5_NAME' },
  ];

  for (const { emailKey, passKey, nameKey } of slots) {
    const email    = (process.env[emailKey] || '').trim().toLowerCase();
    const password = (process.env[passKey]  || '').trim();
    const name     = (process.env[nameKey]  || 'Administrator').trim();
    if (!email || !password) continue;
    if (password.length < 8) { console.warn(`[seed] ${passKey} must be at least 8 characters — skipping.`); continue; }

    const now = nowIso();
    const existing = db.prepare('SELECT id FROM users WHERE email=?').get(email);
    if (!existing) {
      const id = uuid();
      db.prepare('INSERT INTO users(id,open_id,email,display_name,role,password_hash,email_verified,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?)')
        .run(id, id, email, name, 'admin', makeHash(password), now, now);
      console.info(`[seed] Admin created: ${email}`);
    } else {
      db.prepare('UPDATE users SET password_hash=?,display_name=?,role=?,updated_at=? WHERE email=?')
        .run(makeHash(password), name, 'admin', now, email);
      console.info(`[seed] Admin refreshed: ${email}`);
    }
  }
}
