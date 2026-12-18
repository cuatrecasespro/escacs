import {test,expect} from '@playwright/test';
test('la PWA controla la pàgina i les dependències també sense xarxa',async({page,context})=>{
 await page.goto('/');
 const manifest=await page.locator('link[rel=manifest]').getAttribute('href');
 expect(manifest).toBeTruthy();
 const m=await (await page.request.get(manifest!)).json();
 expect(m.display).toBe('standalone'); expect(m.icons.map((i:{sizes:string})=>i.sizes)).toContain('512x512');
 expect(m.icons.some((i:{purpose:string})=>i.purpose==='maskable')).toBe(true);
 // iPhone/iPad ignore the manifest icons on «Afegeix a la pantalla d'inici»: they need apple-touch-icon.
 for(const sel of ['link[rel=apple-touch-icon]','link[rel=icon][type="image/svg+xml"]']){
  const href=await page.locator(sel).getAttribute('href');
  const r=await page.request.get(href!);expect(r.ok()).toBe(true);
 }
 for(const i of m.icons as {src:string}[]) expect((await page.request.get(new URL(i.src,page.url()).href)).ok()).toBe(true);
 await page.evaluate(async()=>{await navigator.serviceWorker.ready});
 await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
 await context.setOffline(true);
 await page.reload();
 await expect(page.locator('.brand')).toContainText('Escac');
 const result=await page.evaluate(async()=>{
  const r=await fetch('./engine/stockfish-19-lite-single.wasm');return [r.ok,(await r.arrayBuffer()).byteLength];
 });
 expect(result[0]).toBe(true);expect(result[1]).toBeGreaterThan(100000);
 // Stockfish funciona sense xarxa: una partida des d'una posició i la resposta del rival.
 await page.goto('./?pausa=0&fen='+encodeURIComponent('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3'));
 await expect(page.locator('#coach-actions.turn')).toBeVisible({timeout:30_000});
 await page.locator('#move-input').fill('g6'); await page.locator('#move-input').press('Enter');
 await expect(page.locator('#moves .mv')).toHaveCount(2,{timeout:30_000});
});

test('la veu local de reserva genera àudio català reproduïble sense xarxa',async({page,context})=>{
 await page.goto('/');
 await page.evaluate(async()=>{await navigator.serviceWorker.ready});
 await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
 await context.setOffline(true);
 const audio=await page.evaluate(()=>new Promise<{duration:number, bytes:number}>((resolve,reject)=>{
  const w=new Worker('./voice-worker.js',{type:'module'});
  w.onerror=e=>{w.terminate();reject(new Error(e.message));};
  w.onmessage=async({data})=>{
   w.terminate(); if(!(data instanceof ArrayBuffer)){reject(new Error(JSON.stringify(data)));return;}
   const context=new AudioContext();
   try{const length=data.byteLength; const decoded=await context.decodeAudioData(data);resolve({duration:decoded.duration,bytes:length});}
   catch(e){reject(e);}finally{void context.close();}
  };
  w.postMessage('Quina amenaça tenen les negres? Mira el cavall i la dama.');
 }));
 expect(audio.duration).toBeGreaterThan(1);expect(audio.bytes).toBeGreaterThan(20000);
});
