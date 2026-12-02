import express from 'express';
import { randomUUID } from 'node:crypto';
import { createPasskeys } from './passkeys.js';
import { createTrading } from './trading.js';
import { accountSummary } from './ledger.js';
import { nowIso, parseUsdCents } from './db.js';
import { writeAudit, writeAdminAction } from './audit.js';
import { asyncRoute, fail, jsonBody } from './http.js';
import { activationSchema, configurationSchema, feeSchema, networkIdFor, validAddress, withdrawalSchema } from './validation.js';
import { getAllPrices, getCandles, getPrice, refreshPrices } from './market.js';

export function createApiRouter({db,auth,logger=console}){
  const router=express.Router();
  const passkeys=createPasskeys(db);const trading=createTrading(db);
  const signedIn=[auth.requireAuth];
  const writeUser=[auth.requireAuth,auth.requireCsrf];
  const adminRead=[auth.requireAuth,auth.requireAdmin];
  const adminWrite=[auth.requireAuth,auth.requireCsrf,auth.requireAdmin];

  router.get('/auth/session',(req,res)=>res.json(auth.sessionInfo(req)));
  router.post('/auth/register',asyncRoute((req,res)=>auth.register(req,res)));
  router.post('/auth/login',asyncRoute((req,res)=>auth.login(req,res)));
  router.post('/auth/logout',...writeUser,(req,res)=>auth.logout(req,res));
  router.post('/auth/password',...writeUser,asyncRoute((req,res)=>auth.changePassword(req,res)));
  router.post('/auth/totp/setup',...writeUser,(req,res)=>res.json(auth.setupTotp(req)));
  router.post('/auth/totp/confirm',...writeUser,(req,res)=>res.json(auth.confirmTotp(req,res)));
  router.post('/auth/totp/verify',...writeUser,(req,res)=>res.json(auth.verifyTotp(req,res)));
  router.get('/system/public',(req,res)=>res.json({depositFeeCents:0,depositAvailable:true,payoutAvailable:true,marketFeed:'live'}));
  // Market data — public (no auth needed for prices)
  router.get('/market/prices',(req,res)=>res.json({prices:getAllPrices(),ts:Date.now()}));
  router.get('/market/candles',(req,res)=>{
    const pair=(req.query.pair||'BTC/USD').toUpperCase();
    const limit=Math.min(300,Math.max(10,Number(req.query.limit)||120));
    res.json({pair,candles:getCandles(pair,limit),ts:Date.now()});
  });
  // SSE stream: pushes price updates every 15s to subscribed clients
  router.get('/market/stream',(req,res)=>{
    res.status(200);res.setHeader('Content-Type','text/event-stream');res.setHeader('Cache-Control','no-cache,no-transform');res.setHeader('Connection','keep-alive');res.flushHeaders?.();
    const send=()=>{if(res.writableEnded)return;res.write(`data: ${JSON.stringify({prices:getAllPrices(),ts:Date.now()})}\n\n`);};
    send();const timer=setInterval(send,15_000);timer.unref?.();req.on('close',()=>{clearInterval(timer);});
  });
  router.get('/health',(req,res)=>res.json({ok:true,mode:'simulation'}));

  router.get('/accounts/summary',...signedIn,(req,res)=>res.json(accountSummary(db,req.auth.userId)));
  router.get('/accounts/transactions',...signedIn,(req,res)=>res.json({transactions:db.prepare(`SELECT t.id,t.source_type AS sourceType,t.description,t.created_at AS createdAt,
    SUM(CASE WHEN a.user_id=? THEN l.amount_minor ELSE 0 END) AS amountCents FROM account_transactions t
    JOIN financial_ledger l ON l.transaction_id=t.id JOIN financial_accounts a ON a.id=l.account_id
    WHERE a.user_id=? GROUP BY t.id ORDER BY t.created_at DESC LIMIT 100`).all(req.auth.userId,req.auth.userId)}));
  router.get('/wallet',...signedIn,(req,res)=>res.json({summary:accountSummary(db,req.auth.userId),assets:[{symbol:'BTC',name:'Bitcoin',enabled:false},{symbol:'ETH',name:'Ethereum',enabled:false},{symbol:'USDC',name:'USD Coin',enabled:false}],realDepositsAvailable:false,realPayoutsAvailable:false}));

  router.get('/deposits',...signedIn,(req,res)=>res.json({deposits:db.prepare(`SELECT d.id,d.asset_symbol AS asset,d.network_id AS network,d.tx_hash AS txHash,d.gross_minor AS grossCents,d.fee_minor AS feeCents,d.credit_minor AS creditCents,d.confirmations,d.required_confirmations AS requiredConfirmations,d.status,d.created_at AS createdAt FROM deposits d WHERE d.user_id=? ORDER BY d.created_at DESC LIMIT 100`).all(req.auth.userId)}));
  // Test-mode deposit: submit a tx hash + amount, admin verifies and credits
  router.post('/deposits',...writeUser,asyncRoute(async(req,res)=>{
    const {asset,network,txHash,amountUsd}=req.body||{};
    if(!asset||!network||!txHash||!amountUsd) throw fail(400,'asset, network, txHash and amountUsd are required.','missing_fields');
    if(typeof txHash!=='string'||!/^0x[0-9a-fA-F]{64}$|^[0-9a-fA-F]{64}$/.test(txHash.trim())) throw fail(400,'Transaction hash format is invalid.','invalid_tx_hash');
    const existing=db.prepare('SELECT id FROM deposits WHERE tx_hash=?').get(txHash.trim());
    if(existing) throw fail(409,'This transaction hash has already been submitted.','duplicate_tx');
    let grossCents;try{grossCents=parseUsdCents(String(amountUsd));}catch(e){throw fail(400,e.message,'invalid_amount');}
    if(grossCents<1000) throw fail(400,'Minimum deposit is $10.00.','amount_too_small');
    const feeCents=0;const creditCents=grossCents;const id=randomUUID();const now=nowIso();
    db.prepare(`INSERT INTO deposits(id,user_id,asset_symbol,network_id,tx_hash,gross_minor,fee_minor,credit_minor,confirmations,required_confirmations,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,1,'pending',?,?)`)
      .run(id,req.auth.userId,asset,network,txHash.trim(),grossCents,feeCents,creditCents,now,now);
    writeAudit(db,{actor:req.auth,action:'deposit.submitted',resourceType:'deposit',resourceId:id,outcome:'success'});
    res.status(201).json({depositId:id,status:'pending',grossCents,feeCents,creditCents,message:'Deposit submitted for administrator verification.'});
  }));
  // Admin: verify and credit a deposit
  router.post('/deposits/:id/verify',...adminWrite,asyncRoute(async(req,res)=>{
    const deposit=db.prepare('SELECT * FROM deposits WHERE id=?').get(req.params.id);
    if(!deposit) throw fail(404,'Deposit not found.','not_found');
    if(deposit.status!=='pending') throw fail(409,`Deposit is already ${deposit.status}.`,'invalid_state');
    const {recordVerifiedDeposit}=await import('./ledger.js');
    const result=recordVerifiedDeposit(db,{depositId:deposit.id,userId:deposit.user_id,grossCents:deposit.gross_minor,feeCents:0});
    db.prepare("UPDATE deposits SET status='credited',confirmations=1,updated_at=? WHERE id=?").run(nowIso(),deposit.id);
    writeAdminAction(db,{actor:req.auth,action:'deposit.verified',resourceType:'deposit',resourceId:deposit.id});
    res.json({ok:true,depositId:deposit.id,creditCents:result.creditCents,duplicate:result.result.duplicate});
  }));
  // Admin: reject a deposit
  router.post('/deposits/:id/reject',...adminWrite,asyncRoute(async(req,res)=>{
    const deposit=db.prepare('SELECT * FROM deposits WHERE id=?').get(req.params.id);
    if(!deposit) throw fail(404,'Deposit not found.','not_found');
    if(deposit.status!=='pending') throw fail(409,`Deposit is already ${deposit.status}.`,'invalid_state');
    db.prepare("UPDATE deposits SET status='failed',updated_at=? WHERE id=?").run(nowIso(),deposit.id);
    writeAdminAction(db,{actor:req.auth,action:'deposit.rejected',resourceType:'deposit',resourceId:deposit.id});
    res.json({ok:true});
  }));

  router.get('/passkeys/status',...signedIn,(req,res)=>res.json(passkeys.status(req.auth.userId)));
  router.post('/passkeys/activate',...writeUser,jsonBody(activationSchema),(req,res)=>res.json(passkeys.activate(req.auth.userId,req.validated.passkey,req.auth)));

  router.get('/trading/config',...signedIn,(req,res)=>res.json(trading.config(req.auth.userId)));
  router.put('/trading/config',...writeUser,jsonBody(configurationSchema),(req,res)=>res.json(trading.saveConfig(req.auth.userId,req.validated,req.auth)));
  for(const action of ['start','pause','resume','stop','emergency-stop'])router.post(`/trading/${action}`,...writeUser,(req,res)=>res.json(action==='start'?trading.start(req.auth.userId,req.auth):trading.changeState(req.auth.userId,action,req.auth)));
  router.get('/trading/monitor',...signedIn,(req,res)=>res.json(trading.monitor(req.auth.userId)));
  router.get('/trading/history',...signedIn,(req,res)=>res.json(trading.history(req.auth.userId)));
  router.get('/trading/events',...signedIn,(req,res)=>res.json(trading.events(req.auth.userId,req.query.limit)));
  router.get('/trading/stream',...signedIn,(req,res)=>{
    res.status(200);res.setHeader('Content-Type','text/event-stream');res.setHeader('Cache-Control','no-cache, no-transform');res.setHeader('Connection','keep-alive');res.flushHeaders?.();
    let seen=new Set();let closed=false;
    const send=()=>{if(closed)return;const records=trading.events(req.auth.userId,30).events.reverse();for(const row of records){if(seen.has(row.id))continue;seen.add(row.id);res.write(`id: ${row.id}\ndata: ${JSON.stringify({id:row.id,type:row.type,message:row.message,createdAt:row.createdAt,sessionId:row.sessionId})}\n\n`);}if(seen.size>300)seen=new Set(records.map((x)=>x.id));};
    send();const timer=setInterval(send,3000);timer.unref?.();req.on('close',()=>{closed=true;clearInterval(timer);});
  });
  router.get('/analytics/performance',...signedIn,(req,res)=>{
    const agg=db.prepare(`SELECT COALESCE(SUM(CASE WHEN pnl_cents>0 THEN pnl_cents ELSE 0 END),0) AS profit,
      COALESCE(SUM(CASE WHEN pnl_cents<0 THEN -pnl_cents ELSE 0 END),0) AS loss,COUNT(*) AS closed,
      SUM(CASE WHEN pnl_cents>0 THEN 1 ELSE 0 END) AS wins FROM trading_results WHERE user_id=?`).get(req.auth.userId);
    const series=db.prepare('SELECT created_at AS createdAt,pnl_cents AS pnlCents FROM trading_results WHERE user_id=? ORDER BY created_at DESC LIMIT 60').all(req.auth.userId).reverse();
    res.json({profitCents:Number(agg.profit),lossCents:Number(agg.loss),closedPositions:Number(agg.closed),winRate:agg.closed?Math.round(agg.wins/agg.closed*100):0,series,mode:'simulation'});
  });

  router.get('/withdrawals',...signedIn,(req,res)=>{
    const requests=db.prepare(`SELECT id,amount_cents AS amountCents,asset_symbol AS asset,network_id AS network,destination_address AS destination,status,rejection_reason AS rejectionReason,created_at AS createdAt,updated_at AS updatedAt FROM withdrawal_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 100`).all(req.auth.userId);
    const latest=db.prepare("SELECT created_at FROM withdrawal_requests WHERE user_id=? AND status NOT IN ('rejected') ORDER BY created_at DESC LIMIT 1").get(req.auth.userId);
    const nextEligibleAt=latest?new Date(new Date(latest.created_at).getTime()+7*86400000).toISOString():null;
    const now=new Date();const eligible=!nextEligibleAt||new Date(nextEligibleAt)<=now;
    const pending=db.prepare("SELECT id FROM withdrawal_requests WHERE user_id=? AND status='pending_review'").get(req.auth.userId);
    res.json({requests,nextEligibleAt,eligible:eligible&&!pending,payoutAvailable:true});
  });
  router.post('/withdrawals',...writeUser,asyncRoute(async(req,res)=>{
    const {amount,asset,network,destination}=req.body||{};
    if(!amount||!asset||!network||!destination) throw fail(400,'amount, asset, network and destination are required.','missing_fields');
    let amountCents;try{amountCents=parseUsdCents(String(amount));}catch(e){throw fail(400,e.message,'invalid_amount');}
    const networkId=networkIdFor(asset,network);
    if(!networkId||!validAddress(asset,network,destination)) throw fail(400,'Destination address does not match the selected asset and network.','invalid_address');
    const key=req.get('idempotency-key')||randomUUID();
    const existing=db.prepare('SELECT * FROM withdrawal_requests WHERE idempotency_key=?').get(key);
    if(existing){if(existing.user_id!==req.auth.userId)throw fail(409,'Idempotency key conflict.','duplicate_request');return res.json({requestId:existing.id,status:existing.status,duplicate:true});}
    // 7-day rolling window
    const latest=db.prepare("SELECT created_at FROM withdrawal_requests WHERE user_id=? AND status NOT IN ('rejected') ORDER BY created_at DESC LIMIT 1").get(req.auth.userId);
    if(latest){const nextEligible=new Date(new Date(latest.created_at).getTime()+7*86400000);if(nextEligible>new Date())throw fail(429,`You can submit a withdrawal request again after ${nextEligible.toISOString()}.`,'too_soon');}
    const pending=db.prepare("SELECT id FROM withdrawal_requests WHERE user_id=? AND status='pending_review'").get(req.auth.userId);
    if(pending) throw fail(409,'You already have a pending withdrawal request.','pending_exists');
    // Check available balance
    const {balanceFor}=await import('./ledger.js');
    const available=balanceFor(db,req.auth.userId,'available');
    if(amountCents>available) throw fail(409,'Requested amount exceeds your available balance.','insufficient_balance');
    const id=randomUUID();const now=nowIso();
    db.prepare(`INSERT INTO withdrawal_requests(id,user_id,amount_cents,asset_symbol,network_id,destination_address,status,idempotency_key,created_at,updated_at) VALUES(?,?,?,?,?,?,'pending_review',?,?,?)`)
      .run(id,req.auth.userId,amountCents,asset,networkId,destination,key,now,now);
    writeAudit(db,{actor:req.auth,action:'withdrawal.submitted',resourceType:'withdrawal_request',resourceId:id,outcome:'success'});
    res.status(201).json({requestId:id,status:'pending_review',amountCents,message:'Withdrawal request submitted for administrator review.'});
  }));

  router.get('/notifications',...signedIn,(req,res)=>res.json({notifications:db.prepare('SELECT id,title,body,read_at AS readAt,created_at AS createdAt FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(req.auth.userId)}));

  router.get('/admin/overview',...adminRead,(req,res)=>res.json({users:db.prepare('SELECT COUNT(*) AS n FROM users').get().n,pendingDeposits:db.prepare("SELECT COUNT(*) AS n FROM deposits WHERE status IN ('pending','confirming')").get().n,activeBots:db.prepare("SELECT COUNT(*) AS n FROM bot_sessions WHERE state IN ('active','paused')").get().n,pendingWithdrawals:db.prepare("SELECT COUNT(*) AS n FROM withdrawal_requests WHERE status='pending_review'").get().n,events:db.prepare('SELECT id,action,action AS eventType,resource_type AS resourceType,resource_id AS resourceId,created_at AS createdAt,detail_json AS detail FROM audit_logs ORDER BY created_at DESC LIMIT 12').all()}));
  router.get('/admin/users',...adminRead,(req,res)=>res.json({users:db.prepare(`SELECT id,open_id AS openId,email,display_name AS name,role,disabled,created_at AS createdAt FROM users ORDER BY created_at DESC LIMIT 200`).all()}));
  router.get('/admin/users/:id',...adminRead,(req,res)=>{const user=db.prepare('SELECT id,open_id AS openId,email,display_name AS name,role,disabled,created_at AS createdAt FROM users WHERE id=?').get(req.params.id);if(!user)throw fail(404,'User not found.','not_found');const summary=accountSummary(db,user.id);const history=db.prepare('SELECT id,source_type AS sourceType,description,created_at AS createdAt FROM account_transactions WHERE id IN (SELECT DISTINCT t.id FROM account_transactions t JOIN financial_ledger l ON l.transaction_id=t.id JOIN financial_accounts a ON a.id=l.account_id WHERE a.user_id=?) ORDER BY created_at DESC LIMIT 50').all(user.id);res.json({user,summary,history});});
  router.get('/admin/deposits',...adminRead,(req,res)=>res.json({items:db.prepare(`SELECT d.id,u.email,d.asset_symbol AS asset,d.network_id AS network,d.tx_hash AS txHash,d.gross_minor AS grossCents,d.fee_minor AS feeCents,d.status,d.confirmations,d.created_at AS createdAt FROM deposits d JOIN users u ON u.id=d.user_id ORDER BY d.created_at DESC LIMIT 200`).all(),providerAvailable:false}));
  // Fee is set in environment — not configurable from admin UI
  router.get('/admin/fees',...adminRead,(req,res)=>res.json({depositFeeCents:0,note:'No platform fee — full deposit amount is credited to user balance.'}));
  router.get('/admin/passkeys',...adminRead,(req,res)=>res.json({items:passkeys.list()}));
  router.post('/admin/passkeys',...adminWrite,(req,res)=>{const {userId=null,expiresAt=null,maxUses=1}=req.body||{};if(userId&&!db.prepare('SELECT id FROM users WHERE id=?').get(userId))throw fail(404,'User binding was not found.','user_not_found');const result=passkeys.issue({assignedUserId:userId,expiresAt,maxUses:Number(maxUses),actor:req.auth});res.status(201).json(result);});
  router.post('/admin/passkeys/:id/revoke',...adminWrite,(req,res)=>res.json(passkeys.revoke(req.params.id,req.auth)));
  router.get('/admin/bots',...adminRead,(req,res)=>res.json({items:db.prepare(`SELECT e.id,e.event_type AS eventType,e.detail AS message,e.created_at AS createdAt,e.user_id AS userId,e.session_id AS sessionId FROM trading_events e ORDER BY e.created_at DESC LIMIT 100`).all()}));
  router.get('/admin/withdrawals',...adminRead,(req,res)=>res.json({requests:db.prepare(`SELECT w.id,w.user_id AS userId,u.email,w.amount_cents AS amountCents,w.asset_symbol AS asset,w.network_id AS network,w.destination_address AS destination,w.status,w.created_at AS createdAt FROM withdrawal_requests w JOIN users u ON u.id=w.user_id ORDER BY w.created_at DESC LIMIT 200`).all()}));
  router.post('/admin/withdrawals/:id/approve',...adminWrite,asyncRoute(async(req,res)=>{
    const row=db.prepare('SELECT * FROM withdrawal_requests WHERE id=?').get(req.params.id);
    if(!row)throw fail(404,'Withdrawal request not found.','not_found');
    if(row.user_id===req.auth.userId)throw fail(403,'An administrator may not approve their own withdrawal.','self_approval_forbidden');
    if(row.status!=='pending_review')throw fail(409,'Only pending requests can be approved.','invalid_status');
    const {txHash}=req.body||{};
    const now=nowIso();
    db.transaction(()=>{
      db.prepare("UPDATE withdrawal_requests SET status='approved',reviewed_by=?,tx_hash=?,updated_at=? WHERE id=?").run(req.auth.userId,txHash||null,now,row.id);
      db.prepare('INSERT INTO withdrawal_approvals(id,request_id,admin_user_id,decision,created_at) VALUES(?,?,?,\'approved\',?)').run(randomUUID(),row.id,req.auth.userId,now);
      // Mark completed if tx hash provided
      if(txHash){db.prepare("UPDATE withdrawal_requests SET status='completed',updated_at=? WHERE id=?").run(now,row.id);}
      writeAdminAction(db,{actor:req.auth,action:'withdrawal.approved',targetType:'withdrawal',targetId:row.id,detail:{txHash}});
    })();
    res.json({status:txHash?'completed':'approved',requestId:row.id});
  }));
  router.post('/admin/withdrawals/:id/reject',...adminWrite,(req,res)=>{const row=db.prepare('SELECT * FROM withdrawal_requests WHERE id=?').get(req.params.id);if(!row)throw fail(404,'Withdrawal request not found.','not_found');if(row.status!=='pending_review')throw fail(409,'Only pending requests can be rejected.','invalid_status');const reason=String(req.body?.reason||'').trim().slice(0,500);if(!reason)throw fail(400,'A rejection reason is required.','reason_required');const now=nowIso();const tx=db.transaction(()=>{db.prepare("UPDATE withdrawal_requests SET status='rejected',reviewed_by=?,rejection_reason=?,updated_at=? WHERE id=?").run(req.auth.userId,reason,now,row.id);db.prepare('INSERT INTO withdrawal_approvals(id,request_id,admin_user_id,decision,reason,created_at) VALUES(?,?,? ,\'rejected\',?,?)').run(randomUUID(),row.id,req.auth.userId,reason,now);writeAdminAction(db,{actor:req.auth,action:'withdrawal.rejected',targetType:'withdrawal',targetId:row.id,detail:{reason}});});tx();res.json({status:'rejected'});});
  router.get('/admin/reserves',...adminRead,(req,res)=>res.json({availableReserveCents:0,items:db.prepare(`SELECT asset_symbol AS asset,network_id AS network,confirmed_units AS confirmedUnits,reserved_units AS reservedUnits,reconciled_at AS reconciledAt FROM payout_reserves ORDER BY reconciled_at DESC`).all(),providerAvailable:false}));
  router.get('/admin/audit',...adminRead,(req,res)=>res.json({items:db.prepare(`SELECT id,actor_user_id AS actorUserId,actor_open_id AS actorOpenId,action,resource_type AS resourceType,resource_id AS resourceId,outcome,detail_json AS detail,created_at AS createdAt FROM audit_logs ORDER BY created_at DESC LIMIT 500`).all()}));
  router.get('/admin/security',...adminRead,(req,res)=>res.json({admins:db.prepare("SELECT id,email,display_name AS name,totp_enabled AS totpEnabled,disabled,created_at AS createdAt FROM users WHERE role='admin' ORDER BY created_at").all(),oauthConfigured:auth.oauthConfigured(),realDepositsEnabled:false,realPayoutsEnabled:false}));

  // Public: get USDT deposit wallet addresses from environment (never shows fee wallet)
  router.get('/wallet-addresses',(req,res)=>{
    const wallets=[];
    const trc20=(process.env.DEPOSIT_WALLET_USDT_TRC20||'').trim();
    const erc20=(process.env.DEPOSIT_WALLET_USDT_ERC20||'').trim();
    const bep20=(process.env.DEPOSIT_WALLET_USDT_BEP20||'').trim();
    const poly=(process.env.DEPOSIT_WALLET_USDT_POLYGON||'').trim();
    if(trc20) wallets.push({asset:'USDT',network:'TRON (TRC20)',tag:'Cheapest fees',address:trc20});
    if(bep20) wallets.push({asset:'USDT',network:'BNB Smart Chain (BEP20)',tag:'Low fees',address:bep20});
    if(poly)  wallets.push({asset:'USDT',network:'Polygon',tag:'Low fees',address:poly});
    if(erc20) wallets.push({asset:'USDT',network:'Ethereum (ERC20)',tag:'Higher gas fees',address:erc20});
    res.json({wallets});
  });

  router.use((req,res)=>res.status(404).json({error:'API endpoint not found.',code:'api_not_found'}));
  router.use((err,req,res,next)=>{if(res.headersSent)return next(err);logger.error?.({err,path:req.path},'api_error');res.status(Number(err.status)||500).json({error:Number(err.status)?err.message:'The request could not be completed.',code:err.code||'request_error'});});
  return router;
}
