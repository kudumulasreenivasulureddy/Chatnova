import express from 'express'; import {requireAuth} from '../middleware/auth.js'; import {getWatchFeed} from '../services/watch/watchService.js';
const r=express.Router();r.use(requireAuth);r.get('/feed',async(req,res)=>res.json({data:await getWatchFeed(req.userId)}));export default r;
