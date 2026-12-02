import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { openDatabase, nowIso, uuid, parseUsdCents, ensureFinancialAccount, postJournal } from '../src/server/db.js';
import { accountSummary, recordVerifiedDeposit } from '../src/server/ledger.js';
import { createPasskeys } from '../src/server/passkeys.js';
import { createTrading, calculatePnlCents, timeframeMilliseconds, startTradingWorker } from '../src/server/trading.js';

let db;
function user(role='user'){
  const id=uuid();const stamp=nowIso();db.prepare('INSERT INTO users(id,open_id,email,display_name,role,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(id,`${id}-open`,`${id}@test.invalid`,'Test User',role,stamp,stamp);return {id,userId:id,openId:`${id}-open`,role,email:`${id}@test.invalid`};
}
function verifiedDeposit(userId,grossCents=5400,feeCents=400){
  const id=uuid();const stamp=nowIso();db.prepare(`INSERT INTO deposits(id,user_id,asset_symbol,network_id,gross_minor,fee_minor,credit_minor,status,idempotency_key,created_at,updated_at)
    VALUES(?,?,'BTC','bitcoin-mainnet',?,?,?,'credited',?,?,?)`).run(id,userId,grossCents,feeCents,grossCents-feeCents,`test-${id}`,stamp,stamp);
  return {id,...recordVerifiedDeposit(db,{depositId:id,userId,grossCents,feeCents})};
}

beforeEach(()=>{db=openDatabase(':memory:');});
afterEach(()=>{db?.close();});

describe('exact financial accounting',()=>{
  it('parses decimal dollars to integer cents without floating point',()=>{
    expect(parseUsdCents('54')).toBe(5400);expect(parseUsdCents('54.01')).toBe(5401);expect(parseUsdCents('0.1')).toBe(10);
    expect(()=>parseUsdCents('1.001')).toThrow();expect(()=>parseUsdCents('1e3')).toThrow();expect(()=>parseUsdCents('-1')).toThrow();
  });
  it('requires balanced journal entries and prevents duplicate posting',()=>{
    const owner=user();const a=ensureFinancialAccount(db,owner.id,'available');const b=ensureFinancialAccount(db,null,'platform_cash');
    expect(()=>postJournal(db,{sourceType:'test',description:'unbalanced',entries:[{accountId:a,amountMinor:100,memo:'bad'},{accountId:b,amountMinor:-90,memo:'bad'}]})).toThrow(/balance/);
    const args={idempotencyKey:'once-only',sourceType:'test',description:'balanced',entries:[{accountId:a,amountMinor:100,memo:'credit'},{accountId:b,amountMinor:-100,memo:'counter'}]};
    expect(postJournal(db,args).duplicate).toBe(false);expect(postJournal(db,args).duplicate).toBe(true);
    expect(db.prepare('SELECT COUNT(*) AS n FROM financial_ledger').get().n).toBe(2);
  });
  it('allocates a $54 verified receipt as $50 account credit and a separate $4 fee once',()=>{
    const owner=user();const deposit=verifiedDeposit(owner.id);
    expect(deposit.creditCents).toBe(5000);expect(accountSummary(db,owner.id).availableCents).toBe(5000);expect(accountSummary(db,owner.id).balanceCents).toBe(5000);
    expect(db.prepare('SELECT amount_minor FROM fee_transactions WHERE deposit_id=?').get(deposit.id).amount_minor).toBe(400);
    expect(db.prepare('SELECT allocation_type,amount_minor FROM deposit_allocations WHERE deposit_id=? ORDER BY allocation_type').all(deposit.id)).toEqual([{allocation_type:'fee',amount_minor:400},{allocation_type:'main',amount_minor:5000}]);
    recordVerifiedDeposit(db,{depositId:deposit.id,userId:owner.id,grossCents:5400,feeCents:400});
    expect(accountSummary(db,owner.id).availableCents).toBe(5000);expect(db.prepare('SELECT COUNT(*) AS n FROM financial_ledger').get().n).toBe(3);
  });
});

describe('activation and internal trading',()=>{
  it('hashes and binds a one-time passkey, then rejects reuse',()=>{
    const admin=user('admin');const owner=user();const service=createPasskeys(db);const issued=service.issue({assignedUserId:owner.id,expiresAt:null,maxUses:1,actor:admin});
    expect(db.prepare('SELECT key_hash FROM bot_passkeys WHERE id=?').get(issued.id).key_hash).not.toBe(issued.passkey);
    expect(service.activate(owner.id,issued.passkey,owner).active).toBe(true);expect(service.status(owner.id).active).toBe(true);
    expect(()=>service.activate(owner.id,issued.passkey,owner)).toThrow(/invalid/);
  });
  it('rejects a key bound to another user and rejects a revoked key',()=>{
    const admin=user('admin');const owner=user();const other=user();const service=createPasskeys(db);const issued=service.issue({assignedUserId:owner.id,actor:admin});
    expect(()=>service.activate(other.id,issued.passkey,other)).toThrow(/invalid/);
    service.revoke(issued.id,admin);expect(()=>service.activate(owner.id,issued.passkey,owner)).toThrow(/invalid/);
  });
  it('expires old keys and revokes an activation that was already issued',()=>{
    const admin=user('admin');const owner=user();const service=createPasskeys(db);
    const raw='expired-passkey-fixture';const salt=crypto.randomBytes(16).toString('hex');const hash=crypto.scryptSync(raw,salt,64).toString('hex');
    db.prepare(`INSERT INTO bot_passkeys(id,key_hash,key_salt,assigned_user_id,expires_at,max_uses,uses,status,issued_by,created_at) VALUES(?,?,?,?,?,1,0,'active',?,?)`).run(uuid(),hash,salt,owner.id,new Date(Date.now()-1000).toISOString(),admin.id,nowIso());
    expect(()=>service.activate(owner.id,raw,owner)).toThrow(/expired/);expect(db.prepare("SELECT status FROM bot_passkeys WHERE key_hash=?").get(hash).status).toBe('expired');
    const issued=service.issue({assignedUserId:owner.id,actor:admin});service.activate(owner.id,issued.passkey,owner);expect(service.status(owner.id).active).toBe(true);
    expect(service.revoke(issued.id,admin).revokedActivations).toBe(1);expect(service.status(owner.id).active).toBe(false);
  });
  it('enforces available-balance allocation limits and start/pause/resume/stop transitions',()=>{
    const admin=user('admin');const owner=user();verifiedDeposit(owner.id);const keys=createPasskeys(db);const issued=keys.issue({assignedUserId:owner.id,actor:admin});keys.activate(owner.id,issued.passkey,owner);
    const bot=createTrading(db);const valid={amountCents:2500,pair:'BTC/USD',timeframe:'1m',durationMinutes:60,riskBps:100,stopLossBps:100,takeProfitBps:200,maxOpenPositions:1,maxDrawdownBps:1500,dailyLossLimitCents:500};
    expect(()=>bot.saveConfig(owner.id,{...valid,amountCents:5001},owner)).toThrow(/exceeds/);bot.saveConfig(owner.id,valid,owner);
    expect(db.prepare('SELECT max_drawdown_bps FROM bot_configurations WHERE user_id=?').get(owner.id).max_drawdown_bps).toBe(1500);
    expect(bot.start(owner.id,owner).state).toBe('active');expect(accountSummary(db,owner.id).availableCents).toBe(2500);expect(accountSummary(db,owner.id).allocatedCents).toBe(2500);
    expect(bot.changeState(owner.id,'pause',owner).state).toBe('paused');expect(bot.changeState(owner.id,'resume',owner).state).toBe('active');expect(bot.changeState(owner.id,'stop',owner).state).toBe('stopped');
    expect(accountSummary(db,owner.id).availableCents).toBe(5000);expect(accountSummary(db,owner.id).allocatedCents).toBe(0);
  });
});

describe('atomic failure recovery and trading correctness',()=>{
  it('rolls back journal headers and ledger rows when a ledger insert fails',()=>{
    const owner=user();const available=ensureFinancialAccount(db,owner.id,'available');const counter=ensureFinancialAccount(db,null,'test_counterparty');
    db.exec("CREATE TRIGGER fail_ledger_insert BEFORE INSERT ON financial_ledger BEGIN SELECT RAISE(ABORT,'forced ledger failure'); END;");
    expect(()=>postJournal(db,{idempotencyKey:'forced-ledger-failure',sourceType:'test',description:'rollback fixture',entries:[{accountId:available,amountMinor:100,memo:'credit'},{accountId:counter,amountMinor:-100,memo:'counter'}]})).toThrow(/forced ledger failure/);
    expect(db.prepare("SELECT COUNT(*) AS n FROM account_transactions WHERE idempotency_key='forced-ledger-failure'").get().n).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM financial_ledger').get().n).toBe(0);
  });
  it('rolls back verified deposit journal and allocation records when fee insertion fails',()=>{
    const owner=user();const id=uuid();const stamp=nowIso();db.prepare(`INSERT INTO deposits(id,user_id,asset_symbol,network_id,gross_minor,fee_minor,credit_minor,status,idempotency_key,created_at,updated_at) VALUES(?,?,'BTC','bitcoin-mainnet',5400,400,5000,'credited',?,?,?)`).run(id,owner.id,`rollback-${id}`,stamp,stamp);
    db.exec("CREATE TRIGGER fail_fee_insert BEFORE INSERT ON fee_transactions BEGIN SELECT RAISE(ABORT,'forced fee failure'); END;");
    expect(()=>recordVerifiedDeposit(db,{depositId:id,userId:owner.id,grossCents:5400,feeCents:400})).toThrow(/forced fee failure/);
    expect(db.prepare('SELECT COUNT(*) AS n FROM account_transactions').get().n).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM financial_ledger').get().n).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM deposit_allocations').get().n).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM fee_transactions').get().n).toBe(0);
  });
  it('calculates bounded P/L from the sampled exit price and maps configured timeframes',()=>{
    expect(calculatePnlCents({entryPrice:1_000_000,exitPrice:1_020_000,side:'long',allocationCents:10_000,riskBps:100,takeProfitBps:200})).toBe(200);
    expect(calculatePnlCents({entryPrice:1_000_000,exitPrice:990_000,side:'long',allocationCents:10_000,riskBps:100,takeProfitBps:200})).toBe(-100);
    expect(calculatePnlCents({entryPrice:1_000_000,exitPrice:1_020_000,side:'short',allocationCents:10_000,riskBps:100,takeProfitBps:200})).toBe(-100);
    expect(timeframeMilliseconds('1m')).toBe(60_000);expect(timeframeMilliseconds('5m')).toBe(300_000);expect(timeframeMilliseconds('15m')).toBe(900_000);expect(timeframeMilliseconds('1h')).toBe(3_600_000);
    expect(()=>timeframeMilliseconds('bad')).toThrow(/Unsupported/);
  });
  it('settles an expired session before starting another and preserves the new session allocation',()=>{
    const admin=user('admin');const owner=user();verifiedDeposit(owner.id);const keys=createPasskeys(db);const issued=keys.issue({assignedUserId:owner.id,actor:admin});keys.activate(owner.id,issued.passkey,owner);
    const bot=createTrading(db);bot.saveConfig(owner.id,{amountCents:2500,pair:'BTC/USD',timeframe:'1m',durationMinutes:1,riskBps:100,stopLossBps:100,takeProfitBps:200,maxOpenPositions:1,maxDrawdownBps:1500,dailyLossLimitCents:0},owner);
    const oldId=bot.start(owner.id,owner).sessionId;db.prepare('UPDATE bot_sessions SET started_at=? WHERE id=?').run(new Date(Date.now()-120_000).toISOString(),oldId);
    const next=bot.start(owner.id,owner);expect(next.state).toBe('active');expect(db.prepare('SELECT state FROM bot_sessions WHERE id=?').get(oldId).state).toBe('expired');
    expect(accountSummary(db,owner.id).availableCents).toBe(2500);expect(accountSummary(db,owner.id).allocatedCents).toBe(2500);
  });
  it('releases allocation after worker failure and reconciles before allowing a replacement session',async()=>{
    const admin=user('admin');const owner=user();verifiedDeposit(owner.id);const keys=createPasskeys(db);const issued=keys.issue({assignedUserId:owner.id,actor:admin});keys.activate(owner.id,issued.passkey,owner);
    const bot=createTrading(db);bot.saveConfig(owner.id,{amountCents:2500,pair:'BTC/USD',timeframe:'1m',durationMinutes:60,riskBps:100,stopLossBps:100,takeProfitBps:200,maxOpenPositions:1,maxDrawdownBps:1500,dailyLossLimitCents:0},owner);const first=bot.start(owner.id,owner);
    db.exec("CREATE TRIGGER fail_worker_entry BEFORE INSERT ON trading_positions WHEN NEW.status='open' BEGIN SELECT RAISE(ABORT,'forced worker failure'); END;");
    const stop=startTradingWorker(db,{intervalMs:5,logger:{error(){}}});
    try{await new Promise((resolve)=>setTimeout(resolve,50));}finally{stop();}
    expect(db.prepare('SELECT state FROM bot_sessions WHERE id=?').get(first.sessionId).state).toBe('error');expect(accountSummary(db,owner.id).allocatedCents).toBe(0);expect(accountSummary(db,owner.id).availableCents).toBe(5000);
    db.exec('DROP TRIGGER fail_worker_entry;');const next=bot.start(owner.id,owner);expect(next.state).toBe('active');expect(accountSummary(db,owner.id).allocatedCents).toBe(2500);
  });
});

  it('stops at the configured session drawdown and releases only remaining session equity',async()=>{
    const admin=user('admin');const owner=user();verifiedDeposit(owner.id);const keys=createPasskeys(db);const issued=keys.issue({assignedUserId:owner.id,actor:admin});keys.activate(owner.id,issued.passkey,owner);
    const bot=createTrading(db);bot.saveConfig(owner.id,{amountCents:2500,pair:'BTC/USD',timeframe:'1m',durationMinutes:60,riskBps:100,stopLossBps:100,takeProfitBps:200,maxOpenPositions:1,maxDrawdownBps:1200,dailyLossLimitCents:0},owner);const started=bot.start(owner.id,owner);
    const allocated=ensureFinancialAccount(db,owner.id,'allocated');const contra=ensureFinancialAccount(db,null,'drawdown_fixture');postJournal(db,{idempotencyKey:`drawdown-loss:${started.sessionId}`,sourceType:'simulation_fixture',description:'Test-only drawdown fixture',entries:[{accountId:allocated,amountMinor:-300,memo:'fixture session loss'},{accountId:contra,amountMinor:300,memo:'counter'}]});
    const positionId=uuid();const stamp=nowIso();db.prepare("INSERT INTO trading_positions(id,session_id,user_id,pair,side,entry_price_micros,exit_price_micros,allocation_cents,pnl_cents,status,opened_at,closed_at) VALUES(?,?,?,'BTC/USD','long',1000000,1000000,2500,-300,'closed',?,?)").run(positionId,started.sessionId,owner.id,stamp,stamp);db.prepare("INSERT INTO trading_results(id,position_id,user_id,pnl_cents,result_type,created_at) VALUES(?,?,?,-300,'loss',?)").run(uuid(),positionId,owner.id,stamp);
    const stop=startTradingWorker(db,{intervalMs:5,logger:{error(){}}});try{await new Promise((resolve)=>setTimeout(resolve,30));}finally{stop();}
    expect(db.prepare('SELECT state FROM bot_sessions WHERE id=?').get(started.sessionId).state).toBe('stopped');expect(accountSummary(db,owner.id).allocatedCents).toBe(0);expect(accountSummary(db,owner.id).availableCents).toBe(4700);
  });
