import { db, uuid } from '../../db.js';
export async function createSession(userId,payload){await db.read();const s={id:uuid(),chatId:payload.chatId,creatorId:userId,type:payload.type==='vr_meeting'?'vr_meeting':'ar_call',participants:[userId],status:'ready',createdAt:Date.now()};db.data.arvrSessions.push(s);await db.write();return s;}
export async function listSessions(userId){await db.read();return db.data.arvrSessions.filter(s=>s.creatorId===userId||s.participants.includes(userId));}
