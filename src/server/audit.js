import { uuid, nowIso } from './db.js';

export function writeAudit(db, { actor = null, action, resourceType, resourceId = null, outcome = 'success', detail = {} }) {
  db.prepare(`INSERT INTO audit_logs(id,actor_user_id,actor_open_id,action,resource_type,resource_id,outcome,detail_json,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(uuid(), actor?.userId || null, actor?.openId || null, action, resourceType, resourceId, outcome, JSON.stringify(detail), nowIso());
}

export function writeAdminAction(db, { actor, action, targetType, targetId = null, detail = {} }) {
  const id = uuid();
  db.prepare(`INSERT INTO admin_actions(id,admin_user_id,action,target_type,target_id,detail_json,created_at)
    VALUES(?,?,?,?,?,?,?)`).run(id, actor.userId, action, targetType, targetId, JSON.stringify(detail), nowIso());
  writeAudit(db, { actor, action, resourceType: targetType, resourceId: targetId, detail });
  return id;
}

export function writeTradingEvent(db, { userId, sessionId = null, type, detail = {}, message }) {
  const id = uuid();
  const createdAt = nowIso();
  db.prepare(`INSERT INTO trading_events(id,user_id,session_id,event_type,detail,data_json,created_at)
    VALUES(?,?,?,?,?,?,?)`).run(id, userId, sessionId, type, message || type, JSON.stringify(detail), createdAt);
  return { id, userId, sessionId, type, message: message || type, createdAt, detail };
}
