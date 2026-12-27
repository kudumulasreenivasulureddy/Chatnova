import { db } from '../../db.js';
export async function getWatchFeed(userId){ await db.read(); const chats=db.data.chats.filter(c=>c.members?.includes(userId)); return chats.map(c=>{const m=db.data.messages.filter(x=>x.chatId===c.id).sort((a,b)=>b.time-a.time)[0];return {chatId:c.id,title:c.name||'Chat',preview:m?.text||'',time:m?.time||null};}).filter(x=>x.preview).slice(0,20); }
