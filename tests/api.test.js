import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { openDatabase, nowIso, uuid, ensureFinancialAccount, postJournal } from '../src/server/db.js';
import { createApp } from '../src/server/app.js';

let db;let app;
const SECRET='test-session-secret-do-not-use-in-production';
function makeUser(role='user'){
  const id=uuid();const openId=`${id}-open`;const stamp=nowIso();db.prepare('INSERT INTO users(id,open_id,email,display_name,role,created_at,updated_at,totp_enabled) VALUES(?,?,?,?,?,?,?,?)').run(id,openId,`${id}@test.invalid`,'Test User',role,stamp,stamp,role==='admin'?1:0);
  if(role==='admin')process.env.ADMIN_OPEN_IDS=openId;
  const sid=uuid();db.prepare('INSERT INTO sessions(id,user_id,expires_at,created_at) VALUES(?,?,?,?)').run(sid,id,new Date(Date.now()+3600000).toISOString(),stamp);
  const token=jwt.sign({appId:'test-app',openId,jti:sid,mfaUntil:role==='admin'?Date.now()+600000:undefined},SECRET,{algorithm:'HS256',expiresIn:'1h',subject:id,issuer:'ai-genesis-pro'});
  const csrf=crypto.createHmac('sha256',SECRET).update(`csrf:${openId}:${id}`).digest('base64url');
  return {id,openId,token,csrf,sid};
}
function fund(userId,amountCents=10000){const available=ensureFinancialAccount(db,userId,'available');const counter=ensureFinancialAccount(db,null,'test_counterparty');postJournal(db,{idempotencyKey:`test-fund:${userId}`,sourceType:'test_fixture',description:'Test-only API fixture funding',entries:[{accountId:available,amountMinor:amountCents,memo:'fixture'},{accountId:counter,amountMinor:-amountCents,memo:'fixture'}]});}

beforeEach(()=>{delete process.env.ADMIN_OPEN_IDS;delete process.env.PUBLIC_APP_URL;delete process.env.MANUS_OAUTH_PORTAL_URL;delete process.env.MANUS_OAUTH_API_URL;process.env.MANUS_PROJECT_ID='test-app';process.env.MANUS_JWT_SECRET=SECRET;delete process.env.PAYOUT_PROVIDER;delete process.env.DEPOSIT_PROVIDER;db=openDatabase(':memory:');app=createApp({db,serveClient:false,logger:{error(){}}});});
afterEach(()=>{db?.close();delete process.env.MANUS_PROJECT_ID;delete process.env.MANUS_JWT_SECRET;delete process.env.MANUS_OAUTH_PORTAL_URL;delete process.env.MANUS_OAUTH_API_URL;delete process.env.PUBLIC_APP_URL;});

const cookie=(session)=>`webdev_app_session=${encodeURIComponent(session.token)}`;
describe('server authorization and integration boundaries',()=>{
  it('requires authentication for private account and admin data',async()=>{
    expect((await request(app).get('/api/accounts/summary')).status).toBe(401);
    expect((await request(app).get('/api/admin/users')).status).toBe(401);
  });
  it('does not allow a regular user to read administrator data',async()=>{
    const user=makeUser();const response=await request(app).get('/api/admin/users').set('Cookie',cookie(user));
    expect(response.status).toBe(403);
  });
  it('reports no fake provider and rejects deposits without creating records',async()=>{
    const user=makeUser();const response=await request(app).post('/api/deposits').set('Cookie',cookie(user)).set('x-csrf-token',user.csrf).set('Idempotency-Key','deposit-test-1').send({asset:'BTC',network:'Bitcoin',amount:'54'});
    expect(response.status).toBe(503);expect(response.body.code).toBe('deposit_provider_unavailable');expect(db.prepare('SELECT COUNT(*) AS n FROM deposits').get().n).toBe(0);
  });
  it('requires admin MFA even for an authenticated administrator',async()=>{
    const admin=makeUser('admin');const response=await request(app).get('/api/admin/users').set('Cookie',cookie({...admin,token:jwt.sign({appId:'test-app',openId:admin.openId,jti:admin.sid},SECRET,{algorithm:'HS256',expiresIn:'1h',subject:admin.id,issuer:'ai-genesis-pro'})}));
    expect(response.status).toBe(428);expect(response.body.code).toBe('mfa_required');
  });
  it('serves the protected administrator overview with a verified admin session',async()=>{
    const admin=makeUser('admin');const response=await request(app).get('/api/admin/overview').set('Cookie',cookie(admin));
    expect(response.status).toBe(200);expect(response.body).toMatchObject({users:1,pendingDeposits:0,activeBots:0,pendingWithdrawals:0});expect(Array.isArray(response.body.events)).toBe(true);
  });
  it('fails closed when real payout reserve and adapter are unavailable',async()=>{
    const user=makeUser();fund(user.id);const response=await request(app).post('/api/withdrawals').set('Cookie',cookie(user)).set('x-csrf-token',user.csrf).set('Idempotency-Key','withdraw-test-1').send({amount:'1.00',asset:'BTC',network:'Bitcoin',destination:'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'});
    expect(response.status).toBe(503);expect(response.body.code).toBe('payout_provider_unavailable');expect(db.prepare('SELECT COUNT(*) AS n FROM withdrawal_requests').get().n).toBe(0);
  });
  it('returns the $4 default fee without claiming deposits or payouts are enabled',async()=>{
    const response=await request(app).get('/api/system/public');expect(response.status).toBe(200);expect(response.body).toMatchObject({depositFeeCents:400,depositAvailable:false,payoutAvailable:false,marketFeed:'simulation'});
  });
});


describe('OAuth public callback configuration',()=>{
  it('uses a matching trusted forwarded Preview origin instead of the rebased loopback origin',async()=>{
    process.env.MANUS_OAUTH_PORTAL_URL='https://identity.example.test';process.env.MANUS_OAUTH_API_URL='https://identity-api.example.test';
    const response=await request(app).post('/api/auth/login').set('Origin','http://127.0.0.1:3000').set('Referer','https://preview.example.test/login?return=%2Fdashboard').set('X-Forwarded-Host','preview.example.test').set('X-Forwarded-Proto','https').send({returnTo:'/dashboard'});
    expect(response.status).toBe(200);const authorization=new URL(response.body.authorizationUrl);expect(authorization.searchParams.get('redirectUri')).toBe('https://preview.example.test/auth/callback');expect(authorization.searchParams.get('redirectUri')).not.toMatch(/127\.0\.0\.1|localhost/);
  });
  it('rejects an origin when the request, trusted proxy, and browser Referer do not match',async()=>{
    process.env.MANUS_OAUTH_PORTAL_URL='https://identity.example.test';process.env.MANUS_OAUTH_API_URL='https://identity-api.example.test';
    const response=await request(app).post('/api/auth/login').set('Origin','http://127.0.0.1:3000').set('Referer','https://attacker.example.test/login').set('X-Forwarded-Host','preview.example.test').set('X-Forwarded-Proto','https').send({});
    expect(response.status).toBe(400);expect(response.body.code).toBe('invalid_origin');
  });
  it('reports OAuth ready only when all required provider settings exist',async()=>{
    const admin=makeUser('admin');let response=await request(app).get('/api/admin/security').set('Cookie',cookie(admin));
    expect(response.status).toBe(200);expect(response.body.oauthConfigured).toBe(false);
    process.env.MANUS_OAUTH_PORTAL_URL='https://identity.example.test';process.env.MANUS_OAUTH_API_URL='https://identity-api.example.test';
    response=await request(app).get('/api/admin/security').set('Cookie',cookie(admin));expect(response.body.oauthConfigured).toBe(true);
  });
});


describe('OAuth Host binding',()=>{
  it('rejects a forged matching Origin and Referer that do not match the request Host',async()=>{
    process.env.MANUS_OAUTH_PORTAL_URL='https://identity.example.test';process.env.MANUS_OAUTH_API_URL='https://identity-api.example.test';
    const response=await request(app).post('/api/auth/login').set('Origin','https://attacker.example.test').set('Referer','https://attacker.example.test/login').send({});
    expect(response.status).toBe(400);expect(response.body.code).toBe('invalid_origin');
  });
});
