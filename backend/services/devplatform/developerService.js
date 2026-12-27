import crypto from 'crypto';
import { db, uuid } from '../../db.js';

const SCOPES = ['profile.read','chats.read','messages.read','messages.write','notifications.write','payments.read'];
const hash = (v) => crypto.createHash('sha256').update(v).digest('hex');

export function availableScopes() { return SCOPES; }
export async function ensureDeveloper(userId, name='Developer') {
  await db.read();
  let d = db.data.developerAccounts.find(x => x.userId === userId);
  if (!d) { d = { id: uuid(), userId, name, createdAt: Date.now() }; db.data.developerAccounts.push(d); await db.write(); }
  return d;
}
export async function createApp(userId, payload) {
  const d = await ensureDeveloper(userId);
  await db.read();
  const scopes = (payload.scopes || []).filter(s => SCOPES.includes(s));
  const redirectUrls = Array.isArray(payload.redirectUrls) ? payload.redirectUrls.slice(0,10).map(String) : [];
  if (redirectUrls.some(u => !/^https:\/\//i.test(u) && !/^http:\/\/localhost(?::\d+)?(?:[/?#]|$)/i.test(u))) throw new Error('Redirect URLs must use HTTPS (localhost HTTP is allowed for development)');
  const app = { id: uuid(), developerId: d.id, name: String(payload.name || 'My App').trim().slice(0,80), description: String(payload.description || '').slice(0,500), redirectUrls, scopes, createdAt: Date.now() };
  db.data.apps.push(app); await db.write(); return app;
}
export async function listApps(userId) {
  const d = await ensureDeveloper(userId); await db.read(); return db.data.apps.filter(x => x.developerId === d.id).map(({...a}) => a);
}
export async function issueKey(userId, appId) {
  const d = await ensureDeveloper(userId); await db.read(); const app = db.data.apps.find(x => x.id === appId && x.developerId === d.id); if (!app) throw new Error('App not found');
  const raw = `pc_live_${crypto.randomBytes(24).toString('hex')}`; const key = { id: uuid(), appId, keyHash: hash(raw), keyPrefix: raw.slice(0,14), status:'active', createdAt:Date.now(), lastUsedAt:null, rotatedFromId:null };
  db.data.apiKeys.push(key); await db.write(); return { ...key, key: raw };
}
export async function rotateKey(userId, keyId) {
  await db.read(); const old = db.data.apiKeys.find(k => k.id === keyId); if (!old) throw new Error('Key not found');
  const app = db.data.apps.find(a => a.id === old.appId); const d = db.data.developerAccounts.find(x => x.id === app?.developerId && x.userId === userId); if (!d) throw new Error('Unauthorized');
  old.status='revoked'; const raw=`pc_live_${crypto.randomBytes(24).toString('hex')}`; const next={id:uuid(),appId:old.appId,keyHash:hash(raw),keyPrefix:raw.slice(0,14),status:'active',createdAt:Date.now(),lastUsedAt:null,rotatedFromId:old.id}; db.data.apiKeys.push(next); await db.write(); return {...next,key:raw};
}
export async function revokeKey(userId,keyId){ await db.read(); const k=db.data.apiKeys.find(x=>x.id===keyId); const app=db.data.apps.find(a=>a.id===k?.appId); const d=db.data.developerAccounts.find(x=>x.id===app?.developerId&&x.userId===userId); if(!d||!k) throw new Error('Not found'); k.status='revoked'; await db.write(); return k; }
export async function authenticateApiKey(raw){ await db.read(); const k=db.data.apiKeys.find(x=>x.status==='active'&&x.keyHash===hash(raw)); if(!k) return null; k.lastUsedAt=Date.now(); const app=db.data.apps.find(a=>a.id===k.appId); await db.write(); return app ? {key:k,app} : null; }
export async function recordApiUsage(appId, endpoint, ok){ await db.read(); const date=new Date().toISOString().slice(0,10); let r=db.data.apiUsage.find(x=>x.appId===appId&&x.date===date&&x.endpoint===endpoint); if(!r){r={appId,date,endpoint,requestCount:0,errorCount:0};db.data.apiUsage.push(r);} r.requestCount++; if(!ok)r.errorCount++; await db.write(); }
export { SCOPES };
