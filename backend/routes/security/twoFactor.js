import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { beginTwoFactor, confirmTwoFactor, disableTwoFactor, getTwoFactorStatus } from '../../services/security/totpService.js';
const router=Router(); router.use(requireAuth);
router.get('/status',async(req,res)=>res.json(await getTwoFactorStatus(req.userId)));
router.post('/setup',async(req,res)=>{try{res.json(await beginTwoFactor(req.userId));}catch(e){res.status(400).json({error:e.message});}});
router.post('/confirm',async(req,res)=>{try{res.json(await confirmTwoFactor(req.userId,req.body?.code));}catch(e){res.status(400).json({error:e.message});}});
router.post('/disable',async(req,res)=>{try{res.json(await disableTwoFactor(req.userId,req.body?.code));}catch(e){res.status(400).json({error:e.message});}});
export default router;
