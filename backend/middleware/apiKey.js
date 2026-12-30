import { authenticateApiKey, recordApiUsage } from '../services/devplatform/developerService.js';
import crypto from 'crypto';
export async function requireApiKey(req,res,next){
  const raw=(req.headers.authorization||'').startsWith('Bearer ')?req.headers.authorization.slice(7):req.headers['x-api-key'];
  if(!raw) return res.status(401).json({error:'API key required'});
  const auth=await authenticateApiKey(raw); if(!auth) return res.status(401).json({error:'Invalid or revoked API key'});
  req.apiApp=auth.app; req.apiKey=auth.key; req.apiScopes=new Set(auth.app.scopes||[]);
  const original=res.status.bind(res); let status=200; res.status=(code)=>{status=code; return original(code)};
  const originalSend = res.send.bind(res);
  res.send = (body) => { status = res.statusCode || status; return originalSend(body); };
  const storedKeyHash = Buffer.from(String(auth.key.keyHash || ''), 'hex');
  const suppliedKeyHash = Buffer.from(crypto.createHash('sha256').update(raw).digest('hex'), 'hex');
  if (storedKeyHash.length !== suppliedKeyHash.length || !crypto.timingSafeEqual(storedKeyHash, suppliedKeyHash)) return res.status(401).json({error:'Invalid API key'});
  res.on('finish',()=>recordApiUsage(auth.app.id,req.path,status<400).catch(()=>{})); next();
}
export function requireApiScope(scope){ return (req,res,next)=> req.apiScopes?.has(scope) ? next() : res.status(403).json({error:`Scope required: ${scope}`}); }
