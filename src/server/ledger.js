import { ensureFinancialAccount, postJournal, nowIso, uuid } from './db.js';

export function balanceFor(db,userId,accountType){
  const row=db.prepare(`SELECT COALESCE(SUM(l.amount_minor),0) AS balance FROM financial_ledger l
    JOIN financial_accounts a ON a.id=l.account_id WHERE a.user_id=? AND a.account_type=? AND a.currency='USD'`).get(userId,accountType);
  return Number(row.balance||0);
}

export function accountSummary(db,userId){
  const balance=balanceFor(db,userId,'available')+balanceFor(db,userId,'allocated')+balanceFor(db,userId,'withdrawal_reserved');
  const available=balanceFor(db,userId,'available');
  const allocated=balanceFor(db,userId,'allocated');
  const simulatedPnl=Number(db.prepare(`SELECT COALESCE(SUM(pnl_cents),0) AS total FROM trading_results WHERE user_id=?`).get(userId).total||0);
  return {balanceCents:balance,availableCents:available,allocatedCents:allocated,simulatedPnlCents:simulatedPnl};
}

export function ensureUserAccounts(db,userId){
  return {
    available:ensureFinancialAccount(db,userId,'available'),
    allocated:ensureFinancialAccount(db,userId,'allocated'),
    withdrawalReserved:ensureFinancialAccount(db,userId,'withdrawal_reserved')
  };
}

export function transferBetween(db,{userId,from,to,amountCents,sourceType,sourceId,description,idempotencyKey}){
  if(!Number.isSafeInteger(amountCents)||amountCents<=0)throw new Error('Amount must be a positive integer number of cents.');
  return db.transaction(()=>{
    if(idempotencyKey){const existing=db.prepare('SELECT id FROM account_transactions WHERE idempotency_key=?').get(idempotencyKey);if(existing)return {id:existing.id,duplicate:true};}
    const accounts=ensureUserAccounts(db,userId);const fromAccount=accounts[from];const toAccount=accounts[to];if(!fromAccount||!toAccount)throw new Error('Invalid account movement.');
    if(balanceFor(db,userId,from)<amountCents)throw Object.assign(new Error('Insufficient account balance.'),{status:409,code:'insufficient_balance'});
    return postJournal(db,{idempotencyKey,sourceType,sourceId,description,entries:[{accountId:fromAccount,amountMinor:-amountCents,memo:description},{accountId:toAccount,amountMinor:amountCents,memo:description}]});
  })();
}

export function recordVerifiedDeposit(db,{depositId,userId,grossCents,feeCents}){
  if(!Number.isSafeInteger(grossCents)||!Number.isSafeInteger(feeCents)||grossCents<=0||feeCents<0)throw new Error('Deposit amounts must be positive integer cents.');
  const creditCents=grossCents-feeCents;if(creditCents<0)throw new Error('Deposit fee exceeds the verified receipt.');
  return db.transaction(()=>{
    const accounts=ensureUserAccounts(db,userId);const platformCash=ensureFinancialAccount(db,null,'platform_cash');const platformFee=ensureFinancialAccount(db,null,'platform_fee');
    const entries=[{accountId:accounts.available,amountMinor:creditCents,memo:'Verified deposit credit'},{accountId:platformFee,amountMinor:feeCents,memo:'Recorded platform fee'},{accountId:platformCash,amountMinor:-grossCents,memo:'Verified deposit receipt'}].filter((x)=>x.amountMinor!==0);
    const result=postJournal(db,{idempotencyKey:`deposit:${depositId}`,sourceType:'deposit',sourceId:depositId,description:'Verified cryptocurrency deposit and fee allocation',entries});
    if(!result.duplicate){
      db.prepare(`INSERT OR IGNORE INTO deposit_allocations(id,deposit_id,allocation_type,amount_minor,created_at) VALUES(?,?,?,?,?)`).run(uuid(),depositId,'main',creditCents,nowIso());
      db.prepare(`INSERT OR IGNORE INTO deposit_allocations(id,deposit_id,allocation_type,amount_minor,created_at) VALUES(?,?,?,?,?)`).run(uuid(),depositId,'fee',feeCents,nowIso());
      db.prepare(`INSERT OR IGNORE INTO fee_transactions(id,deposit_id,amount_minor,status,created_at) VALUES(?,?,?,'recorded',?)`).run(uuid(),depositId,feeCents,nowIso());
    }
    return {result,creditCents};
  })();
}
