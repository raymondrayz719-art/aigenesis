import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function openDatabase(databasePath = process.env.DATABASE_PATH || path.join(root, 'data/ai-genesis.sqlite')) {
  if (databasePath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  const db = new Database(databasePath);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = FULL');
  runMigrations(db);
  return db;
}

export function runMigrations(db) {
  const directory=path.join(root,'migrations');
  const files=fs.readdirSync(directory).filter((name)=>/^\d+.*\.sql$/.test(name)).sort();
  // Ensure schema_migrations table exists before anything else
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY,applied_at TEXT NOT NULL)`);
  const applied=new Set(db.prepare('SELECT version FROM schema_migrations').all().map(r=>r.version));
  for(const file of files){
    const version=Number(file.match(/^(\d+)/)?.[1]);
    if(applied.has(version))continue;
    const sql=fs.readFileSync(path.join(directory,file),'utf8');
    db.transaction(()=>{db.exec(sql);db.prepare('INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES(?,?)').run(version,new Date().toISOString());})();
    applied.add(version);
  }
}

export const nowIso = () => new Date().toISOString();
export const uuid = () => randomUUID();

export function ensureFinancialAccount(db, userId, accountType, currency = 'USD') {
  const existing = db.prepare('SELECT id FROM financial_accounts WHERE user_id IS ? AND account_type=? AND currency=?').get(userId ?? null, accountType, currency);
  if (existing) return existing.id;
  const id = uuid();
  db.prepare('INSERT INTO financial_accounts(id,user_id,account_type,currency,created_at) VALUES(?,?,?,?,?)').run(id, userId ?? null, accountType, currency, nowIso());
  return id;
}

export function postJournal(db, { idempotencyKey = null, sourceType, sourceId = null, description, entries }) {
  if (!Array.isArray(entries) || entries.length < 2) throw new Error('A journal transaction requires at least two entries.');
  if (entries.some((entry) => !Number.isSafeInteger(entry.amountMinor) || entry.amountMinor === 0)) throw new Error('Ledger amounts must be non-zero safe integers.');
  const total = entries.reduce((sum, entry) => sum + entry.amountMinor, 0);
  if (total !== 0) throw new Error('Journal entries must balance to zero.');
  return db.transaction(() => {
    const existing = idempotencyKey ? db.prepare('SELECT id FROM account_transactions WHERE idempotency_key=?').get(idempotencyKey) : null;
    if (existing) return { id: existing.id, duplicate: true };
    const transactionId = uuid();
    db.prepare('INSERT INTO account_transactions(id,idempotency_key,source_type,source_id,description,created_at) VALUES(?,?,?,?,?,?)').run(transactionId, idempotencyKey, sourceType, sourceId, description, nowIso());
    const insert = db.prepare('INSERT INTO financial_ledger(id,transaction_id,account_id,amount_minor,memo,created_at) VALUES(?,?,?,?,?,?)');
    for (const entry of entries) insert.run(uuid(), transactionId, entry.accountId, entry.amountMinor, entry.memo || description, nowIso());
    return { id: transactionId, duplicate: false };
  })();
}

export function parseUsdCents(value) {
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error('Enter an amount in USD.');
  const text = String(value).trim();
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(text)) throw new Error('Enter a valid USD amount with up to two decimal places.');
  const [whole, fraction = ''] = text.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error('Amount must be greater than zero.');
  return cents;
}
