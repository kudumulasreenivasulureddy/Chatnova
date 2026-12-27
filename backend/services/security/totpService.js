import crypto from 'crypto';
import { db, uuid } from '../../db.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Decode(input) {
  const clean = String(input).replace(/=+$/,'').toUpperCase().replace(/[^A-Z2-7]/g,'');
  let bits = 0, value = 0, out = [];
  for (const ch of clean) { value=(value<<5)|ALPHABET.indexOf(ch); bits+=5; if(bits>=8){bits-=8;out.push((value>>bits)&255);} }
  return Buffer.from(out);
}
function hotp(secret, counter) {
  const key=base32Decode(secret), buf=Buffer.alloc(8); buf.writeBigInt64BE(BigInt(counter));
  const h=crypto.createHmac('sha1',key).update(buf).digest(); const o=h[h.length-1]&15;
  const n=((((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3])>>>0); return String(n%1000000).padStart(6,'0');
}
function validCode(secret, code, now=Date.now()) {
  if(!/^\d{6}$/.test(String(code))) return false;
  const counter=Math.floor(now/30000);
  return [-1,0,1].some(i=>crypto.timingSafeEqual(Buffer.from(hotp(secret,counter+i)),Buffer.from(String(code))));
}
function randomSecret(){ let s=''; for(let i=0;i<32;i++) s+=ALPHABET[crypto.randomInt(ALPHABET.length)]; return s; }
function hashCode(code){ return crypto.createHash('sha256').update(code).digest('hex'); }
function backupCodes(){ return Array.from({length:8},()=>crypto.randomBytes(5).toString('hex')); }

export async function beginTwoFactor(userId, issuer='Chatnova') {
  await db.read(); const user=db.data.users.find(u=>u.id===userId); if(!user) throw new Error('User not found');
  const secret=randomSecret(); const label=encodeURIComponent(`${issuer}:${user.phone||user.id}`); const uri=`otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  user.twoFactor ||= {}; user.twoFactor.pendingSecret=secret; await db.write();
  return {secret, otpauthUri:uri};
}
export async function confirmTwoFactor(userId, code) {
  await db.read(); const user=db.data.users.find(u=>u.id===userId); const secret=user?.twoFactor?.pendingSecret; if(!secret) throw new Error('2FA setup not started');
  if(!validCode(secret,code)) throw new Error('Invalid verification code');
  const codes=backupCodes(); user.twoFactor={enabled:true,secret,backupCodesHashed:codes.map(hashCode),verifiedAt:Date.now(),pendingSecret:null}; await db.write(); return {enabled:true,backupCodes:codes};
}
export async function disableTwoFactor(userId, code) {
  await db.read(); const user=db.data.users.find(u=>u.id===userId); if(!user?.twoFactor?.enabled) return {enabled:false};
  if(!validCode(user.twoFactor.secret,code)) throw new Error('Invalid verification code');
  user.twoFactor={enabled:false,secret:null,backupCodesHashed:[],verifiedAt:null,pendingSecret:null}; await db.write(); return {enabled:false};
}
export async function verifyTwoFactor(userId, code) {
  await db.read(); const user=db.data.users.find(u=>u.id===userId); const tf=user?.twoFactor; if(!tf?.enabled) return {enabled:false,valid:true};
  if(validCode(tf.secret,code)) return {enabled:true,valid:true};
  const h=hashCode(String(code)); const i=(tf.backupCodesHashed||[]).indexOf(h); if(i>=0){tf.backupCodesHashed.splice(i,1); await db.write(); return {enabled:true,valid:true,usedBackupCode:true};}
  return {enabled:true,valid:false};
}
export async function getTwoFactorStatus(userId){ await db.read(); const tf=db.data.users.find(u=>u.id===userId)?.twoFactor; return {enabled:!!tf?.enabled,backupCodesRemaining:(tf?.backupCodesHashed||[]).length}; }
