import crypto from 'node:crypto';
import { uuid, nowIso } from './db.js';
import { writeAudit, writeAdminAction } from './audit.js';

const hashKey=(key,salt)=>crypto.scryptSync(key,salt,64).toString('hex');

export function createPasskeys(db){
  function status(userId){const row=db.prepare(`SELECT a.id,a.activated_at AS activatedAt,a.expires_at AS expiresAt,a.revoked_at AS revokedAt
    FROM bot_activations a WHERE a.user_id=? AND a.revoked_at IS NULL ORDER BY a.activated_at DESC LIMIT 1`).get(userId);
    const active=Boolean(row&&!row.revokedAt&&(!row.expiresAt||new Date(row.expiresAt).getTime()>Date.now()));return {active,expiresAt:row?.expiresAt||null};}
  function activate(userId,passkey,actor){
    const candidates=db.prepare(`SELECT * FROM bot_passkeys WHERE status='active' AND (assigned_user_id IS NULL OR assigned_user_id=?) AND uses<max_uses`).all(userId);
    const match=candidates.find((row)=>crypto.timingSafeEqual(Buffer.from(row.key_hash,'hex'),Buffer.from(hashKey(passkey,row.key_salt),'hex')));
    if(!match)throw Object.assign(new Error('Passkey is invalid, expired, revoked, bound to another user, or already used.'),{status:400});
    if(match.expires_at&&new Date(match.expires_at).getTime()<=Date.now()){db.prepare("UPDATE bot_passkeys SET status='expired' WHERE id=?").run(match.id);throw Object.assign(new Error('Passkey has expired.'),{status:400});}
    const now=nowIso();const id=uuid();const exp=match.expires_at;
    const commit=db.transaction(()=>{db.prepare('UPDATE bot_passkeys SET uses=uses+1,status=CASE WHEN uses+1>=max_uses THEN \'exhausted\' ELSE status END WHERE id=?').run(match.id);db.prepare('INSERT INTO bot_activations(id,passkey_id,user_id,activated_at,expires_at) VALUES(?,?,?,?,?)').run(id,match.id,userId,now,exp);writeAudit(db,{actor,action:'bot.passkey.activated',resourceType:'bot_activation',resourceId:id});});commit();
    return {active:true,expiresAt:exp};
  }
  function issue({assignedUserId=null,expiresAt=null,maxUses=1,actor}){
    if(!Number.isInteger(maxUses)||maxUses<1||maxUses>100)throw Object.assign(new Error('Passkey use limit must be between 1 and 100.'),{status:400});
    if(expiresAt&&(!Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.now()))throw Object.assign(new Error('Expiration must be a valid future date.'),{status:400});
    const raw=crypto.randomBytes(24).toString('base64url');const salt=crypto.randomBytes(16).toString('hex');const id=uuid();
    db.prepare(`INSERT INTO bot_passkeys(id,key_hash,key_salt,assigned_user_id,expires_at,max_uses,issued_by,created_at) VALUES(?,?,?,?,?,?,?,?)`).run(id,hashKey(raw,salt),salt,assignedUserId,expiresAt,maxUses,actor.userId,nowIso());
    writeAdminAction(db,{actor,action:'bot.passkey.issued',targetType:'bot_passkey',targetId:id,detail:{assignedUserId,expiresAt,maxUses}});
    return {id,passkey:raw,expiresAt,maxUses};
  }
  function list(){return db.prepare(`SELECT p.id,p.assigned_user_id AS assignedUserId,u.email,p.expires_at AS expiresAt,p.max_uses AS maxUses,p.uses,p.status,p.created_at AS createdAt,
    (SELECT COUNT(*) FROM bot_activations a WHERE a.passkey_id=p.id) AS activationCount
    FROM bot_passkeys p LEFT JOIN users u ON u.id=p.assigned_user_id ORDER BY p.created_at DESC LIMIT 200`).all();}
  function revoke(id,actor){const now=nowIso();const result=db.transaction(()=>{const changed=db.prepare("UPDATE bot_passkeys SET status='revoked' WHERE id=? AND status IN ('active','exhausted')").run(id);if(!changed.changes)throw Object.assign(new Error('Revocable passkey not found.'),{status:404});const activations=db.prepare('UPDATE bot_activations SET revoked_at=? WHERE passkey_id=? AND revoked_at IS NULL').run(now,id);writeAdminAction(db,{actor,action:'bot.passkey.revoked',targetType:'bot_passkey',targetId:id,detail:{revokedActivations:activations.changes}});return {ok:true,revokedActivations:activations.changes};})();return result;}
  return {status,activate,issue,list,revoke};
}
