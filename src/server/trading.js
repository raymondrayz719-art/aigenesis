import { uuid, nowIso, ensureFinancialAccount, postJournal } from './db.js';
import { balanceFor, transferBetween } from './ledger.js';
import { writeAudit, writeTradingEvent } from './audit.js';
import { fail } from './http.js';
import { getPrice } from './market.js';

const ACTIVE_STATES=['active','paused'];
const BASE_PRICES={ 'BTC/USD':65000,'ETH/USD':3200,'SOL/USD':145,'XRP/USD':0.6,'ADA/USD':0.45,'DOGE/USD':0.15,'AVAX/USD':35,'LINK/USD':16,'LTC/USD':82,'DOT/USD':7 };
const randomInt=(min,max)=>Math.floor(Math.random()*(max-min+1))+min;
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const latestSession=(db,userId)=>db.prepare(`SELECT * FROM bot_sessions WHERE user_id=? ORDER BY started_at DESC LIMIT 1`).get(userId);
const activeActivation=(db,userId)=>db.prepare(`SELECT a.* FROM bot_activations a JOIN bot_passkeys p ON p.id=a.passkey_id WHERE a.user_id=? AND a.revoked_at IS NULL AND p.status<>'revoked' AND (a.expires_at IS NULL OR a.expires_at>?) ORDER BY a.activated_at DESC LIMIT 1`).get(userId,nowIso());

export function ensureBotConfiguration(db,userId){
  let row=db.prepare('SELECT * FROM bot_configurations WHERE user_id=?').get(userId);
  if(!row){const id=uuid();db.prepare('INSERT INTO bot_configurations(id,user_id,updated_at) VALUES(?,?,?)').run(id,userId,nowIso());row=db.prepare('SELECT * FROM bot_configurations WHERE user_id=?').get(userId);}
  return row;
}

export function botState(db,userId){const row=db.prepare(`SELECT s.*,c.duration_minutes FROM bot_sessions s JOIN bot_configurations c ON c.id=s.configuration_id WHERE s.user_id=? ORDER BY s.started_at DESC LIMIT 1`).get(userId);if(!row)return 'inactive';if(['active','paused'].includes(row.state)&&Date.now()-new Date(row.started_at).getTime()>row.duration_minutes*60_000)return 'expired';return row.state;}

function log(db,userId,sessionId,type,message,detail={}){writeTradingEvent(db,{userId,sessionId,type,message,detail});}

function fakePrice(pair){
  // Use live market price if available, fall back to PRNG
  const live=getPrice(pair);
  const base=live&&live.price>0?live.price:(BASE_PRICES[pair]||BASE_PRICES['BTC/USD']);
  return Math.max(1,Math.round((base*(1+randomInt(-30,30)/10000))*1_000_000));
}

export function timeframeMilliseconds(timeframe){const values={'1m':60_000,'5m':300_000,'15m':900_000,'1h':3_600_000};if(!values[timeframe])throw new Error('Unsupported simulation timeframe.');return values[timeframe];}

export function calculatePnlCents({entryPrice,exitPrice,side,allocationCents,riskBps,takeProfitBps}){
  if(!Number.isSafeInteger(entryPrice)||!Number.isSafeInteger(exitPrice)||entryPrice<=0||exitPrice<=0)throw new Error('Simulation prices must be positive integer micros.');
  const direction=side==='long'?1:side==='short'?-1:0;if(!direction)throw new Error('Unsupported simulated position side.');
  const bps=Math.trunc((exitPrice-entryPrice)*direction*10000/entryPrice);
  const risk=Math.max(1,Math.trunc(allocationCents*riskBps/10000));
  const requested=Math.trunc(allocationCents*bps/10000);
  return clamp(requested,-risk,Math.max(risk,Math.trunc(allocationCents*takeProfitBps/10000)));
}

function closePosition(db,position,price,reason='simulated exit'){
  const config=db.prepare('SELECT * FROM bot_configurations WHERE user_id=?').get(position.user_id);if(!config)throw new Error('Simulation configuration is missing.');
  const pnl=calculatePnlCents({entryPrice:position.entry_price_micros,exitPrice:price,side:position.side,allocationCents:position.allocation_cents,riskBps:config.risk_bps,takeProfitBps:config.take_profit_bps});
  const now=nowIso();
  return db.transaction(()=>{
    const changed=db.prepare("UPDATE trading_positions SET exit_price_micros=?,pnl_cents=?,status='closed',closed_at=? WHERE id=? AND status='open'").run(price,pnl,now,position.id).changes;
    if(!changed)return false;
    db.prepare('INSERT OR IGNORE INTO trading_orders(id,position_id,order_type,status,simulated_price_micros,created_at) VALUES(?,?,?,?,?,?)').run(uuid(),position.id,'simulated-exit','closed',price,now);
    db.prepare('INSERT OR IGNORE INTO trading_results(id,position_id,user_id,pnl_cents,result_type,created_at) VALUES(?,?,?,?,?,?)').run(uuid(),position.id,position.user_id,pnl,pnl>0?'profit':pnl<0?'loss':'flat',now);
    if(pnl!==0){const allocated=ensureFinancialAccount(db,position.user_id,'allocated');const counterparty=ensureFinancialAccount(db,null,'simulation_counterparty');postJournal(db,{idempotencyKey:`simulation-result:${position.id}`,sourceType:'simulation_result',sourceId:position.id,description:'Internal simulated position result; not exchange proceeds',entries:[{accountId:allocated,amountMinor:pnl,memo:'Simulated P/L'},{accountId:counterparty,amountMinor:-pnl,memo:'Simulation counter-entry'}]});}
    log(db,position.user_id,position.session_id,'position.closed',`Simulated position closed: ${reason}.`,{positionId:position.id,pnlCents:pnl,exitPriceMicros:price,simulated:true});
    return true;
  })();
}

function sessionEquityCents(db,session){
  const realized=Number(db.prepare(`SELECT COALESCE(SUM(r.pnl_cents),0) AS total FROM trading_results r JOIN trading_positions p ON p.id=r.position_id WHERE p.session_id=?`).get(session.id).total||0);
  return Math.max(0,Number(session.allocated_cents)+realized);
}

function stopSession(db,session,userId,state='stopped',reason='user stop'){
  const finish=db.transaction(()=>{
    const positions=db.prepare("SELECT * FROM trading_positions WHERE session_id=? AND status='open'").all(session.id);
    for(const position of positions)closePosition(db,position,fakePrice(position.pair),reason);
    const releaseAmount=sessionEquityCents(db,session);
    const allocatedBalance=balanceFor(db,userId,'allocated');
    if(releaseAmount>allocatedBalance)throw new Error('Simulation allocation does not reconcile; release was blocked for recovery.');
    const releaseKey=`bot-release:${session.id}`;
    if(releaseAmount>0&&!db.prepare('SELECT 1 FROM account_transactions WHERE idempotency_key=?').get(releaseKey))transferBetween(db,{userId,from:'allocated',to:'available',amountCents:releaseAmount,sourceType:'bot_release',sourceId:session.id,description:'Release this simulation session’s remaining allocation',idempotencyKey:releaseKey});
    db.prepare('UPDATE bot_sessions SET state=?,stopped_at=? WHERE id=?').run(state,nowIso(),session.id);
    log(db,userId,session.id,`bot.${state}`,`Simulation session ${state}: ${reason}.`,{simulated:true});
    return releaseAmount;
  });
  return finish();
}

export function createTrading(db){
  function config(userId){const activation=activeActivation(db,userId);return {active:Boolean(activation),expiresAt:activation?.expires_at||null,configuration:ensureBotConfiguration(db,userId),state:botState(db,userId)};}
  function saveConfig(userId,values,auth){
    if(!activeActivation(db,userId))throw fail(403,'Activate a valid passkey before configuring the bot.','activation_required');
    const summary=balanceFor(db,userId,'available');
    if(values.amountCents>summary)throw fail(409,'Trading allocation exceeds the available account balance.','allocation_limit');
    if(ACTIVE_STATES.includes(botState(db,userId)))throw fail(409,'Stop or pause the simulation before changing its configuration.','bot_running');
    const id=uuid();const now=nowIso();db.prepare(`INSERT INTO bot_configurations(id,user_id,amount_cents,pair,timeframe,duration_minutes,risk_bps,stop_loss_bps,take_profit_bps,max_open_positions,daily_loss_limit_cents,max_drawdown_bps,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET amount_cents=excluded.amount_cents,pair=excluded.pair,timeframe=excluded.timeframe,duration_minutes=excluded.duration_minutes,risk_bps=excluded.risk_bps,stop_loss_bps=excluded.stop_loss_bps,take_profit_bps=excluded.take_profit_bps,max_open_positions=excluded.max_open_positions,daily_loss_limit_cents=excluded.daily_loss_limit_cents,max_drawdown_bps=excluded.max_drawdown_bps,updated_at=excluded.updated_at`)
      .run(id,userId,values.amountCents,values.pair,values.timeframe,values.durationMinutes,values.riskBps,values.stopLossBps,values.takeProfitBps,values.maxOpenPositions,values.dailyLossLimitCents,values.maxDrawdownBps,now);
    writeAudit(db,{actor:auth,action:'bot.configuration.updated',resourceType:'bot_configuration',detail:{pair:values.pair,amountCents:values.amountCents}});return {ok:true};
  }
  function start(userId,auth){
    const activation=activeActivation(db,userId);
    const prior=db.prepare(`SELECT s.*,c.duration_minutes FROM bot_sessions s JOIN bot_configurations c ON c.id=s.configuration_id WHERE s.user_id=? AND s.state IN ('active','paused','error') ORDER BY s.started_at`).all(userId);
    for(const session of prior){
      if(session.state==='error'&&db.prepare('SELECT 1 FROM account_transactions WHERE idempotency_key=?').get(`bot-release:${session.id}`))continue;
      const expired=Date.now()-new Date(session.started_at).getTime()>session.duration_minutes*60_000;
      if(ACTIVE_STATES.includes(session.state)&&!expired&&activation)throw fail(409,'A simulation session is already active.','session_active');
      const nextState=session.state==='error'?'error':expired?'expired':'stopped';
      try{stopSession(db,session,userId,nextState,session.state==='error'?'recover interrupted simulation':'simulation expired or activation is no longer valid');}
      catch(error){throw fail(503,'A previous simulation session could not be safely reconciled. No new session was started.','session_recovery_required');}
    }
    if(!activeActivation(db,userId))throw fail(403,'Activate a valid passkey before starting the bot.','activation_required');
    const conf=ensureBotConfiguration(db,userId);if(conf.amount_cents<=0)throw fail(400,'Set a positive trading amount before starting.','amount_required');
    if(balanceFor(db,userId,'available')<conf.amount_cents)throw fail(409,'Trading allocation exceeds available account balance.','allocation_limit');
    const sessionId=uuid();const now=nowIso();
    const action=db.transaction(()=>{transferBetween(db,{userId,from:'available',to:'allocated',amountCents:conf.amount_cents,sourceType:'bot_allocate',sourceId:sessionId,description:'Allocate account funds to internal simulation',idempotencyKey:`bot-allocate:${sessionId}`});db.prepare('INSERT INTO bot_sessions(id,user_id,configuration_id,state,started_at,allocated_cents,peak_equity_cents) VALUES(?,?,?,\'active\',?,?,?)').run(sessionId,userId,conf.id,now,conf.amount_cents,conf.amount_cents);log(db,userId,sessionId,'bot.started','Internal simulated trading session started.',{simulated:true,pair:conf.pair});writeAudit(db,{actor:auth,action:'bot.started',resourceType:'bot_session',resourceId:sessionId,detail:{simulated:true}});});action();return {state:'active',sessionId,mode:'simulation'};
  }
  function changeState(userId,action,auth){const session=latestSession(db,userId);if(!session||!ACTIVE_STATES.includes(session.state))throw fail(409,'No active simulation session was found.','no_active_session');
    if(action==='stop'||action==='emergency-stop'){stopSession(db,session,userId,'stopped',action==='stop'?'user stop':'emergency stop');writeAudit(db,{actor:auth,action:`bot.${action}`,resourceType:'bot_session',resourceId:session.id});return {state:'stopped'};}
    if(action==='pause'&&session.state==='active'){db.prepare("UPDATE bot_sessions SET state='paused' WHERE id=?").run(session.id);log(db,userId,session.id,'bot.paused','Simulation paused; existing positions continue to be monitored.',{simulated:true});}
    if(action==='resume'&&session.state==='paused'){db.prepare("UPDATE bot_sessions SET state='active' WHERE id=?").run(session.id);log(db,userId,session.id,'bot.resumed','Simulation resumed.',{simulated:true});}
    writeAudit(db,{actor:auth,action:`bot.${action}`,resourceType:'bot_session',resourceId:session.id});return {state:botState(db,userId)};
  }
  function monitor(userId){const session=latestSession(db,userId);const rows=db.prepare('SELECT status,pnl_cents FROM trading_positions WHERE user_id=?').all(userId);const closed=rows.filter(x=>x.status==='closed');const wins=closed.filter(x=>x.pnl_cents>0).length;const events=db.prepare('SELECT id,event_type AS type,detail AS message,created_at AS createdAt FROM trading_events WHERE user_id=? ORDER BY created_at DESC LIMIT 20').all(userId);return {state:botState(db,userId),openPositions:rows.filter(x=>x.status==='open').length,winRate:closed.length?Math.round(wins/closed.length*100):0,sessionDuration:session?formatDuration(Date.now()-new Date(session.started_at).getTime()):'—',recentEvents:events};}
  function history(userId){return {positions:db.prepare('SELECT id,pair,side,allocation_cents AS allocationCents,pnl_cents AS pnlCents,status,opened_at AS openedAt,closed_at AS closedAt FROM trading_positions WHERE user_id=? ORDER BY opened_at DESC LIMIT 200').all(userId)};}
  function events(userId,limit=40){const count=Math.min(100,Math.max(1,Number(limit)||40));return {events:db.prepare('SELECT id,session_id AS sessionId,event_type AS type,detail AS message,created_at AS createdAt,data_json AS dataJson FROM trading_events WHERE user_id=? ORDER BY created_at DESC LIMIT ?').all(userId,count)};}
  return {config,saveConfig,start,changeState,monitor,history,events};
}

function formatDuration(ms){if(!Number.isFinite(ms)||ms<0)return '—';const s=Math.floor(ms/1000),m=Math.floor(s/60),h=Math.floor(m/60);return h?`${h}h ${m%60}m`:`${m}m ${s%60}s`;}

function tickUser(db,session){
  const config=db.prepare('SELECT * FROM bot_configurations WHERE id=?').get(session.configuration_id);if(!config)return;
  if(!activeActivation(db,session.user_id)){stopSession(db,session,session.user_id,'stopped','activation expired or revoked');return;}
  const age=Date.now()-new Date(session.started_at).getTime();if(age>config.duration_minutes*60_000){stopSession(db,session,session.user_id,'expired','configured duration reached');return;}
  const positions=db.prepare("SELECT * FROM trading_positions WHERE session_id=? AND status='open'").all(session.id);
  const duration=timeframeMilliseconds(config.timeframe);
  for(const position of positions){const held=Date.now()-new Date(position.opened_at).getTime();const price=fakePrice(position.pair);const signed=(price-position.entry_price_micros)*(position.side==='long'?1:-1);const bps=Math.trunc(signed*10000/position.entry_price_micros);const reason=bps>=config.take_profit_bps?'take-profit threshold':bps<=-config.stop_loss_bps?'stop-loss threshold':'simulated timeframe exit';if(held>=duration||bps>=config.take_profit_bps||bps<=-config.stop_loss_bps)closePosition(db,position,price,reason);}
  const currentEquity=sessionEquityCents(db,session);
  const peakEquity=Math.max(Number(session.peak_equity_cents||session.allocated_cents),currentEquity);
  db.prepare('UPDATE bot_sessions SET peak_equity_cents=? WHERE id=?').run(peakEquity,session.id);
  const drawdownCents=Math.max(0,peakEquity-currentEquity);
  const drawdownLimit=Math.max(1,Math.trunc(session.allocated_cents*config.max_drawdown_bps/10000));
  const dayStart=new Date();dayStart.setUTCHours(0,0,0,0);
  const daily=Number(db.prepare('SELECT COALESCE(SUM(pnl_cents),0) AS pnl FROM trading_results WHERE user_id=? AND created_at>=?').get(session.user_id,dayStart.toISOString()).pnl||0);
  if(config.daily_loss_limit_cents>0&&daily<=-config.daily_loss_limit_cents){log(db,session.user_id,session.id,'risk.daily_loss_limit','Simulation stopped after the configured daily loss limit was reached.',{limitCents:config.daily_loss_limit_cents,simulated:true});stopSession(db,session,session.user_id,'stopped','daily loss limit reached');return;}
  if(drawdownCents>=drawdownLimit){log(db,session.user_id,session.id,'risk.maximum_drawdown','Simulation stopped after the configured maximum drawdown was reached.',{drawdownCents,limitCents:drawdownLimit,simulated:true});stopSession(db,session,session.user_id,'stopped','maximum drawdown reached');return;}
  if(session.state==='paused')return;
  const openCount=db.prepare("SELECT COUNT(*) AS n FROM trading_positions WHERE session_id=? AND status='open'").get(session.id).n;
  if(openCount>=config.max_open_positions)return;
  const allocation=Math.max(0,Math.min(Math.trunc(config.amount_cents/config.max_open_positions),session.allocated_cents));if(allocation<=0)return;
  const id=uuid();const side=Math.random()<.5?'long':'short';const price=fakePrice(config.pair);const now=nowIso();
  db.prepare(`INSERT INTO trading_positions(id,session_id,user_id,pair,side,entry_price_micros,allocation_cents,status,opened_at) VALUES(?,?,?,?,?,?,?,'open',?)`).run(id,session.id,session.user_id,config.pair,side,price,allocation,now);
  db.prepare('INSERT INTO trading_orders(id,position_id,order_type,status,simulated_price_micros,created_at) VALUES(?,?,?,?,?,?)').run(uuid(),id,'simulated-entry','open',price,now);
  log(db,session.user_id,session.id,'position.opened','Simulated position opened by internal strategy.',{positionId:id,pair:config.pair,side,simulated:true,priceMicros:price});
  db.prepare('UPDATE bot_sessions SET last_tick_at=? WHERE id=?').run(now,session.id);
}

export function startTradingWorker(db,{intervalMs=5000,logger=console}={}){
  let running=false;
  const handle=setInterval(()=>{if(running)return;running=true;try{const sessions=db.prepare("SELECT * FROM bot_sessions WHERE state IN ('active','paused')").all();for(const session of sessions){try{tickUser(db,session);}catch(error){logger.error?.({error,sessionId:session.id},'simulation_tick_failed');try{stopSession(db,session,session.user_id,'error','worker failure cleanup');}catch(recoveryError){logger.error?.({error:recoveryError,sessionId:session.id},'simulation_recovery_failed');db.prepare("UPDATE bot_sessions SET state='error',stopped_at=? WHERE id=?").run(nowIso(),session.id);try{log(db,session.user_id,session.id,'bot.error','Simulation worker failed; allocation recovery is required before another session.',{code:'worker_recovery_required'});}catch(logError){logger.error?.({error:logError,sessionId:session.id},'simulation_error_log_failed');}}}}}finally{running=false;}},intervalMs);
  handle.unref?.();return ()=>clearInterval(handle);
}
