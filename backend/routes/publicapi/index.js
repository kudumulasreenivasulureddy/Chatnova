import express from 'express';
import { requireApiKey, requireApiScope } from '../../middleware/apiKey.js';
import { db } from '../../db.js';
const router=express.Router(); router.use(requireApiKey);
router.get('/v1/profile',requireApiScope('profile.read'),async(req,res)=>{await db.read();const u=db.data.users.find(x=>x.id===req.apiApp.userId);res.json({id:u?.id,name:u?.name,status:u?.status||''});});
router.get('/v1/chats',requireApiScope('chats.read'),async(req,res)=>{await db.read();const chats=db.data.chats.filter(c=>c.members?.includes(req.apiApp.userId)).map(c=>({id:c.id,type:c.type,name:c.name||null,members:c.members}));res.json({data:chats});});
router.get('/v1/messages/:chatId',requireApiScope('messages.read'),async(req,res)=>{await db.read();const chat=db.data.chats.find(c=>c.id===req.params.chatId&&c.members?.includes(req.apiApp.userId));if(!chat)return res.status(404).json({error:'Chat not found'});res.json({data:db.data.messages.filter(m=>m.chatId===chat.id).map(m=>({id:m.id,chatId:m.chatId,from:m.from,text:m.text,time:m.time,kind:m.kind}))});});
export default router;
