const KEY='pc_v8_offline_queue';
export function getQueue(){try{return JSON.parse(localStorage.getItem(KEY)||'[]')}catch{return[]}}
export function enqueue(item){const q=getQueue();q.push({...item,id:crypto.randomUUID?.()||String(Date.now()+Math.random())});localStorage.setItem(KEY,JSON.stringify(q));window.dispatchEvent(new Event('pc-v8-queue'));return q}
export function clearQueue(){localStorage.removeItem(KEY);window.dispatchEvent(new Event('pc-v8-queue'))}
export async function flushQueue(send){if(!navigator.onLine)return {sent:0,failed:0};if(typeof send!=='function')return {sent:0,failed:getQueue().length};let q=getQueue(),sent=0,failed=0;const remain=[];for(const item of q){try{await send(item);sent++}catch{failed++;remain.push(item)}};localStorage.setItem(KEY,JSON.stringify(remain));window.dispatchEvent(new Event('pc-v8-queue'));return {sent,failed}}
