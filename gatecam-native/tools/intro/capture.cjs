// Films the walkthrough from the real app: node capture.cjs setup|mark|time <web folder> <track.mjpeg> <out folder> [port]
// Every frame is a picture of the app itself with a fingertip drawn on top; build.py turns them into gatecam/intro/*.webp
const {chromium}=require('playwright'),{spawn}=require('child_process'),fs=require('fs');
const [part,web,track,out,port='8391']=process.argv.slice(2), W=667,H=375, PT=[[140,420],[140,356],[820,420],[820,356]].map(([x,y])=>[x/960,y/540]);
(async()=>{
  const srv=spawn('python3',['-m','http.server',port,'-d',web],{stdio:'ignore'}); await new Promise(r=>setTimeout(r,600));
  const b=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-video-capture='+track]});
  const p=await (await b.newContext({viewport:{width:W,height:H},deviceScaleFactor:1.5,permissions:['camera'],serviceWorkers:'block',colorScheme:'dark',acceptDownloads:false})).newPage(); p.setDefaultTimeout(6000);
  p.on('pageerror',e=>console.log('page error',e.message));
  await p.addInitScript(()=>{ localStorage.setItem('gatecam.intro','1'); addEventListener('DOMContentLoaded',()=>{ const f=document.createElement('div'); f.id='fgr'; f.style.cssText='position:fixed;left:0;top:0;width:42px;height:42px;margin:-21px;border-radius:50%;background:rgba(255,255,255,.55);border:2.5px solid #fff;box-shadow:0 2px 14px rgba(0,0,0,.55);z-index:99999;pointer-events:none;opacity:0;transition:transform .42s cubic-bezier(.4,0,.2,1),opacity .2s;transform:translate(560px,420px)'; document.body.appendChild(f);
    window.__f=(x,y,s=1)=>{ f.style.opacity=1; f.style.transform=`translate(${x}px,${y}px) scale(${s})`; }; window.__fo=()=>{ f.style.opacity=0; }; const st=document.createElement('style'); st.textContent='#toast{display:none!important}'; document.head.appendChild(st); }); });
  let on=false,dir='',t0=0,off=0,n=0; const wait=ms=>p.waitForTimeout(ms);
  const loop=(async()=>{ while(!loop0.stop){ if(!on){ await new Promise(r=>setTimeout(r,15)); continue; } const t=Date.now()-t0-off; try{ const im=await p.screenshot({type:'jpeg',quality:92,scale:'device'}); if(on) fs.writeFileSync(`${dir}/${String(t).padStart(6,'0')}.jpg`,im), n++; }catch(e){} } });
  const loop0={stop:false}; const run=loop();
  const rec=d=>{ dir=out+'/'+d; fs.rmSync(dir,{recursive:true,force:true}); fs.mkdirSync(dir,{recursive:true}); t0=Date.now(); off=0; n=0; on=true; }, stop=()=>{ on=false; console.log(dir,n,'frames',((Date.now()-t0-off)/1000).toFixed(1)+' s'); };
  let cutAt=0; const cut=()=>{ on=false; cutAt=Date.now(); }, back=()=>{ off+=Date.now()-cutAt; on=true; };
  const at=q=>p.evaluate(q=>{ const e=typeof q==='string'?[...document.querySelectorAll(q)].find(x=>x.offsetParent||x.getClientRects().length):null; const r=e.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]; },q);
  const press=async(x,y,act)=>{ await p.evaluate(([x,y])=>__f(x,y),[x,y]); await wait(560); await p.evaluate(([x,y])=>__f(x,y,.72),[x,y]); await wait(170); await act(); await p.evaluate(([x,y])=>__f(x,y),[x,y]); await wait(120); };
  const tap=async(q,hold=0)=>{ const [x,y]=await at(q); await press(x,y,()=>p.evaluate(q=>[...document.querySelectorAll(q)].find(x=>x.offsetParent||x.getClientRects().length).click(),q)); if(hold) await wait(hold); };
  const type=async s=>{ for(const c of s){ await p.evaluate(c=>{ const i=document.querySelector('[data-whof] input'); i.value+=c; i.dispatchEvent(new Event('input',{bubbles:true})); },c); await wait(130); } };
  await p.goto(`http://localhost:${port}/`); await wait(1200); await p.evaluate(()=>{ document.documentElement.dataset.theme='dark'; });
  const wheel=async(from,to,ms)=>p.evaluate(([from,to,ms])=>new Promise(done=>{ const w=document.querySelector('#dwW'), h=w.firstChild.offsetHeight, ix=v=>[...w.children].findIndex(c=>+c.dataset.v===v), a=ix(from)*h, z=ix(to)*h, s=performance.now(), sn=w.style.scrollSnapType; w.style.scrollSnapType='none';
    const r=w.getBoundingClientRect(), cx=r.left+r.width/2, cy=r.top+r.height/2, dirn=Math.sign(z-a); const tick=()=>{ const k=Math.min(1,(performance.now()-s)/ms), e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2; w.scrollTop=a+(z-a)*e; if(ms>100){ const f=document.getElementById('fgr'); f.style.transition='opacity .2s'; __f(cx+26,cy+dirn*(26-52*e),.8); } if(k<1) requestAnimationFrame(tick); else { w.style.scrollSnapType=sn; document.getElementById('fgr').style.transition='transform .42s cubic-bezier(.4,0,.2,1),opacity .2s'; done(); } }; tick(); }),[from,to,ms]);
  try{
    await p.click('#tabNew'); await wait(500);
    if(part==='setup'){
      await p.evaluate(()=>document.querySelector('#evTiles [data-ev=fly]').click()); await wait(300); await p.evaluate(()=>document.querySelector('#evTiles [data-ev=sprint]').click()); await wait(200); await wait(300);
      rec('setup'); await wait(700); await tap('#evTiles [data-ev=fly]',500); const v=await p.evaluate(()=>+document.querySelector('#dwW .on').dataset.v); const [x,y]=await at('#dwW'); await p.evaluate(([x,y])=>__f(x+26,y+10),[x,y]); await wait(500); await wheel(v,10,1400); await wait(900); { const [x,y]=await at('#btnStart'); await press(x,y,async()=>{ await wait(300); stop(); }); }
    } else {
      await p.evaluate(()=>document.querySelector('#evTiles [data-ev=fly]').click()); await wait(500); await wheel(await p.evaluate(()=>+document.querySelector('#dwW .on').dataset.v),10,1); await wait(900); await p.click('#btnStart',{force:true}); await wait(1800); const bx=await p.evaluate(()=>{ const r=document.querySelector('#cv').getBoundingClientRect(); return [r.left,r.top,r.width,r.height]; });
      if(part==='mark'){ rec('mark'); await wait(1100); for(const [i,[x,y]] of PT.entries()){ const X=bx[0]+x*bx[2], Y=bx[1]+y*bx[3]; await press(X,Y,()=>p.mouse.click(X,Y)); await p.evaluate(([x,y])=>__f(x,y),[X+(x<.5?70:-70),Y+60]); await wait(i<3?750:200); } await p.evaluate(()=>__fo()); await wait(2300); stop(); }
      else {
        for(const [x,y] of PT){ await p.mouse.click(bx[0]+x*bx[2],bx[1]+y*bx[3]); await wait(150); }
        await p.evaluate(()=>document.querySelector('#dkBtns .dk-go').click()); await wait(500);
        rec('time'); await wait(500); const [x,y]=await at('[data-whof] input'); await press(x,y,()=>p.evaluate(()=>document.querySelector('[data-whof] input').focus())); await type('Ava'); await tap('[data-whof] button',250); await type('Ben'); await tap('[data-whof] button',450); await tap('#dkBtns .dk-go',300); await p.evaluate(()=>__fo()); await wait(900); const w0=Date.now()-t0-off;
        await p.waitForFunction(()=>/0\.00/.test((document.querySelector('.runcard')||{}).innerText||''),null,{timeout:24000,polling:15}); const w1=Date.now()-t0-off-1100, late=[];   // the empty wait comes out afterwards, up to a second before the runner
        await p.waitForSelector('#live.isdone',{timeout:24000}); await wait(1900); await tap('#lvSave',1300); stop();
        if(w1>w0) for(const f of fs.readdirSync(dir).sort()){ const t=parseInt(f); if(t<=w0) continue; if(t<w1) fs.unlinkSync(dir+'/'+f); else fs.renameSync(dir+'/'+f,dir+'/'+String(t-(w1-w0)).padStart(6,'0')+'.jpg'); }
        await p.waitForSelector('#live.isdone',{timeout:24000}); await wait(200); await p.evaluate(()=>document.querySelector('#lvSave').click()); await wait(1600);
        await p.evaluate(()=>document.querySelector('#lvEnd').click()); await wait(1200);
        await p.evaluate(()=>{ const x=document.querySelector('#v-results [data-srep]'); if(x&&!document.querySelector('.sr.open')) x.click(); }); await wait(300);
        const reps=await p.evaluate(()=>[...document.querySelectorAll('#v-results [data-srep]')].map(x=>x.dataset.srep)); console.log('runs',reps.length);
        rec('review'); await wait(900); await tap(`[data-srep="${reps[1]||reps[0]}"]`,1300); await tap(`[data-srep="${reps[0]}"]`,1500); await tap('#v-results [data-watch]',100); await p.evaluate(()=>__fo()); await wait(4200); stop();
        rec('share'); await wait(700); await tap('#wtShare',900); await tap('#clipGo',500); await p.evaluate(()=>__fo()); cut(); await p.waitForSelector('#clipSave',{timeout:30000}); await wait(300); back(); await wait(1500); stop();
        const b64=await p.evaluate(async()=>{ const b=await (await fetch(document.querySelector('.clip-prev').src)).blob(); return new Promise(r=>{ const f=new FileReader(); f.onload=()=>r(f.result.split(',')[1]); f.readAsDataURL(b); }); }); fs.writeFileSync(out+'/clip.mp4',Buffer.from(b64,'base64'));
      }
    }
  }catch(e){ console.log(part,'!!',e.message.slice(0,400)); await p.screenshot({path:out+'/fail-'+part+'.png'}); }
  on=false; loop0.stop=true; await run; await b.close(); srv.kill();
})();
