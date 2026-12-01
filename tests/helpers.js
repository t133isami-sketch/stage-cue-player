/* E2E 共通ヘルパー（Playwright + Chromium） */
'use strict';
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path'),os=require('os'),zlib=require('zlib'),crypto=require('crypto'),cp=require('child_process');
const ROOT=path.resolve(__dirname,'..');
const APPFILE='ショーケース.html';

const results=[];let section='';
const check=(name,ok,detail)=>{results.push({section,name,ok:!!ok,detail});console.log((ok?'  ✔ ':'  ✘ ')+name+(ok||!detail?'':'  → '+detail))};
const head=t=>{section=t;console.log('\n■ '+t)};
const info=t=>console.log('  ℹ '+t);
function summary(){
  const pass=results.filter(r=>r.ok).length,fail=results.length-pass;
  console.log(`\n===== 結果: 成功 ${pass} / 失敗 ${fail} / 合計 ${results.length} =====`);
  if(fail)for(const r of results.filter(r=>!r.ok))console.log(' ✘ ['+r.section+'] '+r.name+(r.detail?' → '+r.detail:''));
  return fail;
}

/* ---- テスト用データ ---- */
function crcChunk(type,data){const t=Buffer.from(type),l=Buffer.alloc(4);l.writeUInt32BE(data.length);const c=Buffer.alloc(4);c.writeUInt32BE(zlib.crc32(Buffer.concat([t,data]))>>>0);return Buffer.concat([l,t,data,c])}
function makePng(marker,rgb){
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(2,0);ihdr.writeUInt32BE(2,4);ihdr[8]=8;ihdr[9]=2;
  const raw=Buffer.concat([0,1,2,3].map(()=>Buffer.from([0,...rgb,...rgb])));
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),crcChunk('IHDR',ihdr),crcChunk('tEXt',Buffer.from('Comment\0'+marker)),crcChunk('IDAT',zlib.deflateSync(raw.subarray(0,2*7))),crcChunk('IEND',Buffer.alloc(0))]);
}
function makeWav(marker){
  const n=800,data=Buffer.alloc(n*2);for(let i=0;i<n;i++)data.writeInt16LE(Math.round(Math.sin(i/8)*8000),i*2);
  const list=Buffer.concat([Buffer.from('INFO'),Buffer.from('ICMT'),(()=>{const b=Buffer.alloc(4);b.writeUInt32LE(marker.length+1);return b})(),Buffer.from(marker+'\0')]);
  const fmt=Buffer.alloc(16);fmt.writeUInt16LE(1,0);fmt.writeUInt16LE(1,2);fmt.writeUInt32LE(8000,4);fmt.writeUInt32LE(16000,8);fmt.writeUInt16LE(2,12);fmt.writeUInt16LE(16,14);
  const ch=(id,d)=>{const h=Buffer.alloc(8);h.write(id);h.writeUInt32LE(d.length,4);return Buffer.concat([h,d,d.length%2?Buffer.alloc(1):Buffer.alloc(0)])};
  const body=Buffer.concat([Buffer.from('WAVE'),ch('fmt ',fmt),ch('data',data),ch('LIST',list)]);
  const h=Buffer.alloc(8);h.write('RIFF');h.writeUInt32LE(body.length,4);return Buffer.concat([h,body]);
}
const M={pngName:'IMG-ALPHA',wavName:'SND-BETA',pngBody:'CONTENTMARK-PNG-0xA1B2C3',wavBody:'CONTENTMARK-WAV-0xD4E5F6'};
const FILES={
  png1:{name:M.pngName+'.png',mimeType:'image/png',buffer:makePng(M.pngBody,[200,30,30])},
  png2:{name:'PLAINPNG-two.png',mimeType:'image/png',buffer:makePng('CONTENTMARK-PNG2-0x77',[30,200,30])},
  wav:{name:M.wavName+'.wav',mimeType:'audio/wav',buffer:makeWav(M.wavBody)},
};
// 本物の動画（音声つき WebM）を ffmpeg で生成（無ければ null）
function makeVideo(name,secs=3,freq=440){
  const out=path.join(os.tmpdir(),`scp-${process.pid}-${name}.webm`);
  const r=cp.spawnSync('ffmpeg',['-loglevel','error','-y','-f','lavfi','-i','testsrc=size=160x90:rate=10','-f','lavfi','-i',`sine=frequency=${freq}:sample_rate=22050`,'-t',String(secs),'-c:v','libvpx','-b:v','200k','-c:a','libvorbis',out]);
  if(r.status!==0||!fs.existsSync(out))return null;
  const buffer=fs.readFileSync(out);fs.rmSync(out,{force:true});
  return {name:name+'.webm',mimeType:'video/webm',buffer};
}
function makeAudio(name,secs=6,freq=523){
  const out=path.join(os.tmpdir(),`scp-${process.pid}-${name}.wav`);
  const r=cp.spawnSync('ffmpeg',['-loglevel','error','-y','-f','lavfi','-i',`sine=frequency=${freq}:sample_rate=22050`,'-t',String(secs),out]);
  if(r.status!==0||!fs.existsSync(out))return null;
  const buffer=fs.readFileSync(out);fs.rmSync(out,{force:true});
  return {name:name+'.wav',mimeType:'audio/wav',buffer};
}
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');

/* ---- 静的サーバー ---- */
function serve(dir,opt={}){
  return new Promise(res=>{
    const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
    const srv=http.createServer((rq,rs)=>{
      let p=decodeURIComponent(rq.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';
      const f=path.join(dir,p);
      if((opt.block&&opt.block.some(b=>p.endsWith(b)))||!f.startsWith(dir)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){rs.writeHead(404);rs.end('nf');return}
      rs.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});rs.end(fs.readFileSync(f));
    }).listen(0,'127.0.0.1',()=>res({srv,url:`http://127.0.0.1:${srv.address().port}/`}));
  });
}

/* ---- ブラウザ操作ヘルパー ---- */
async function launch(profileDir,opt={}){
  const args=opt.autoplayBlocked?[]:['--autoplay-policy=no-user-gesture-required'];
  const ctx=await chromium.launchPersistentContext(profileDir,{headless:true,args,acceptDownloads:!!opt.downloads,viewport:opt.viewport||{width:1280,height:800},hasTouch:!!opt.touch,isMobile:!!opt.mobile});
  // 本物のブラウザの保存ダイアログ（showSaveFilePicker）は自動操作できないため、通常のテストでは「ダウンロード」の経路を使う
  // （保存ダイアログ自体は tests/e2e-controls.js が差し替えて検証する）
  await ctx.addInitScript(()=>{try{window.showSaveFilePicker=undefined}catch(e){}});
  return ctx;
}
function tmpProfile(){return fs.mkdtempSync(path.join(os.tmpdir(),'scp-prof-'))}
function wire(page,state){
  state.errors=[];state.alerts=[];state.promptText='';state.confirmAnswer=true;
  page.on('pageerror',e=>{if(!/注入/.test(e.message))state.errors.push('pageerror: '+e.message)});
  page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|favicon/.test(m.text())&&!(state.ignoreConsole&&state.ignoreConsole.test(m.text())))state.errors.push('console: '+m.text())});
  // アプリは標準ダイアログを使わずページ内モーダル（#mdl[data-ask]）を出す。テストでは state の値で自動応答する
  page.exposeFunction('__scpAsk',()=>({text:state.promptText,yes:state.confirmAnswer})).catch(()=>{});
  page.addInitScript(()=>{
    const answer=async ov=>{
      const a=await window.__scpAsk();
      if(ov.dataset.ask==='text'){ov.querySelector('input[name=v]').value=a.text;ov.querySelector('.mok').click()}
      else ov.querySelector(a.yes?'.mok':'.mc').click();
    };
    new MutationObserver(ms=>{for(const m of ms)for(const n of m.addedNodes)if(n.id==='mdl'&&n.dataset.ask)setTimeout(()=>answer(n),0)})
      .observe(document,{childList:true,subtree:true});
  });
  page.on('dialog',async d=>{state.alerts.push(d.message());await d.accept()}); // 標準ダイアログが出たら記録（出ないのが正）
}
const appUrl=base=>base+encodeURI(APPFILE);
async function boot(base,ctx,opt={}){
  const page=await ctx.newPage();const st={};wire(page,st);
  if(opt.init)await page.addInitScript(opt.init);
  await page.goto(appUrl(base));await page.waitForSelector('#pgrid');
  return {page,st};
}
async function newProject(page,st,name){st.promptText=name;await page.click('.pnew');await page.waitForFunction(n=>[...document.querySelectorAll('.pcard .pn')].some(e=>e.textContent.includes(n)),name)}
async function openCard(page,name){
  await page.evaluate(n=>{[...document.querySelectorAll('.pcard')].find(c=>c.querySelector('.pn').textContent.includes(n)).querySelector('.open').click()},name);
}
async function waitProjectOpen(page){await page.waitForFunction(()=>!document.body.classList.contains('home')&&document.getElementById('projSel').value)}
async function openProject(page,st,name){await openCard(page,name);await waitProjectOpen(page)}
async function addFiles(page,files){await page.setInputFiles('#fileIn',files);await page.waitForTimeout(250)}
const itemCount=(page,k)=>page.evaluate(k=>document.querySelectorAll('#list-'+k+' .item').length,k);
const text=(page,sel)=>page.evaluate(s=>document.querySelector(s).textContent,sel);
async function goHome(page){await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'))}
async function waitText(page,sel,pred,timeout=8000){return page.waitForFunction(([s,p])=>{const e=document.querySelector(s);return e&&new Function('t','return '+p)(e.textContent)},[sel,pred],{timeout}).then(()=>true).catch(()=>false)}
// IndexedDB の中身を丸ごと読み出す（Blob は base64 に）
async function dumpDB(page){
  return page.evaluate(async()=>{
    const db=await new Promise((res,rej)=>{const r=indexedDB.open('stage-cue-player');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
    const b64=u8=>{let s='';for(let i=0;i<u8.length;i+=32768)s+=String.fromCharCode.apply(null,u8.subarray(i,i+32768));return btoa(s)};
    async function ser(v){
      if(v instanceof Blob){const u=new Uint8Array(await v.arrayBuffer());return {__blob:u.length,type:v.type,b64:b64(u)}}
      if(v instanceof ArrayBuffer){const u=new Uint8Array(v);return {__ab:u.length,b64:b64(u)}}
      if(ArrayBuffer.isView(v)){const u=new Uint8Array(v.buffer,v.byteOffset,v.byteLength);return {__u8:u.length,b64:b64(u)}}
      if(Array.isArray(v)){const o=[];for(const x of v)o.push(await ser(x));return o}
      if(v&&typeof v==='object'){const o={};for(const k of Object.keys(v))o[k]=await ser(v[k]);return o}
      return v;
    }
    const out={};
    for(const s of [...db.objectStoreNames]){
      const rows=await new Promise(res=>{const r=db.transaction(s).objectStore(s).getAll();r.onsuccess=()=>res(r.result)});
      out[s]=[];for(const row of rows)out[s].push(await ser(row));
    }
    db.close();
    return out;
  });
}
const blobBuf=o=>Buffer.from(o.b64,'base64');
// 出力画面を開く（ポップアップ）。接続まで待つ
async function openOutput(ctx,page){
  const [popup]=await Promise.all([ctx.waitForEvent('page'),page.click('#openOut')]);
  await popup.waitForLoadState();
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('接続中'),null,{timeout:15000}).catch(()=>{});
  return popup;
}
async function dlgText(page){return page.evaluate(()=>{const e=document.getElementById('mdl');return e?e.textContent:''})}
async function closeDlg(page){await page.waitForSelector('#mdl .mc');await page.click('#mdl .mc');await page.waitForFunction(()=>!document.getElementById('mdl'))}
async function toastText(page){return page.evaluate(()=>[...document.querySelectorAll('#toasts .toast span')].map(e=>e.textContent).join('\n'))}
// 旧バージョン（パスワード機能つき）の保存形式をDBへ書き込む（tests/helpers/legacy-crypto-fixture.js を注入して使う）
async function seedLegacy(page,base,spec){
  await page.goto(base+'tests/helpers/blank.html');
  await page.addScriptTag({url:base+'tests/helpers/legacy-crypto-fixture.js'});
  return page.evaluate(async spec=>{
    const u8=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
    const db=await new Promise((res,rej)=>{const r=indexedDB.open('stage-cue-player',1);r.onupgradeneeded=()=>{r.result.createObjectStore('projects',{keyPath:'id'});r.result.createObjectStore('files',{keyPath:'id'})};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
    const put=(s,v)=>new Promise((res,rej)=>{const t=db.transaction(s,'readwrite');t.objectStore(s).put(v);t.oncomplete=res;t.onerror=()=>rej(t.error)});
    for(const p of spec.projects){
      if(!p.password){ // 平文のプロジェクト
        const cues=[],audioCues=[];
        for(const f of p.files){await put('files',{id:f.id,projectId:p.id,kind:f.kind,blob:new Blob([u8(f.b64)],{type:f.type}),name:f.name});(f.kind==='audio'?audioCues:cues).push({id:'c-'+f.id,fileId:f.id,name:f.cue,kind:f.kind})}
        await put('projects',{id:p.id,name:p.name,cues,audioCues});
        continue;
      }
      const kdf=SCPCrypto.newKdf(),key=await SCPCrypto.deriveKey(p.password,kdf);
      const cues=[],audioCues=[];
      for(const f of p.files){
        const blob=new Blob([u8(f.b64)],{type:f.type});
        await put('files',await SCPCrypto.encryptFile(key,f.id,p.id,{kind:f.kind,name:f.name,blob}));
        (f.kind==='audio'?audioCues:cues).push({id:'c-'+f.id,fileId:f.id,name:f.cue,kind:f.kind});
      }
      cues.push({id:'c-sp',fileId:null,name:'黒画面',kind:'black'});
      await put('projects',{id:p.id,name:p.name,enc:await SCPCrypto.sealProject(key,kdf,p.id,{cues,audioCues})});
    }
    db.close();
  },spec);
}
const b64=f=>f.buffer.toString('base64');
// 追加時の検証（読み込めないファイルは追加されない）を通さずに、キューへ直接追加する（「壊れたファイルが入ってしまった後」の本番での警告を検証するため）
async function addRaw(page,files){
  // 開いているプロジェクトのDBレコードへ直接書き込み、再読み込みして同じプロジェクトを開き直す
  const pname=await page.evaluate(()=>{const s=document.getElementById('projSel');return s.options[s.selectedIndex].text.replace(/（.*$/,'')});
  await page.evaluate(async({files,pname})=>{
    const db=await new Promise((res,rej)=>{const r=indexedDB.open('stage-cue-player',1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
    const all=await new Promise(res=>{const r=db.transaction('projects').objectStore('projects').getAll();r.onsuccess=()=>res(r.result)});
    const p=all.find(x=>x.name===pname);
    const kindOfName=(n,t)=>/^image/.test(t)?'image':/^video/.test(t)?'video':'audio';
    for(const f of files){
      const u=Uint8Array.from(atob(f.b64),c=>c.charCodeAt(0));
      const kind=kindOfName(f.name,f.mime),id='raw-'+Math.random().toString(36).slice(2);
      await new Promise((res,rej)=>{const t=db.transaction('files','readwrite');t.objectStore('files').put({id,projectId:p.id,kind,blob:new Blob([u],{type:f.mime}),name:f.name,added:Date.now()});t.oncomplete=res;t.onerror=()=>rej(t.error)});
      (kind==='audio'?(p.audioCues=p.audioCues||[]):p.cues).push({id:'rc-'+id,fileId:id,name:f.name.replace(/\.[^.]+$/,''),kind});
    }
    await new Promise((res,rej)=>{const t=db.transaction('projects','readwrite');t.objectStore('projects').put(p);t.oncomplete=res;t.onerror=()=>rej(t.error)});
    db.close();
  },{files:files.map(f=>({name:f.name,mime:f.mimeType,b64:f.buffer.toString('base64')})),pname});
  await page.reload();await page.waitForSelector('#pgrid',{state:'attached'});
  await openProject(page,{},pname);
}
// 任意のレコードをDBへ直接書き込む（壊れたレコード・孤児ファイル等の再現用）。files[].b64 は Blob 化される
async function seedRaw(page,base,{projects=[],files=[]}){
  await page.goto(base+'tests/helpers/blank.html');
  await page.evaluate(async({projects,files})=>{
    const u8=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
    const db=await new Promise((res,rej)=>{const r=indexedDB.open('stage-cue-player',1);r.onupgradeneeded=()=>{r.result.createObjectStore('projects',{keyPath:'id'});r.result.createObjectStore('files',{keyPath:'id'})};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
    const put=(s,v)=>new Promise((res,rej)=>{const t=db.transaction(s,'readwrite');t.objectStore(s).put(v);t.oncomplete=res;t.onerror=()=>rej(t.error)});
    for(const f of files){const {b64,type,...rest}=f;await put('files',{...rest,blob:new Blob([u8(b64)],{type:type||''})})}
    for(const p of projects)await put('projects',p);
    db.close();
  },{projects,files});
}
module.exports={addRaw,chromium,http,fs,path,os,cp,ROOT,APPFILE,results,check,head,info,summary,FILES,M,makeVideo,makeAudio,makePng,makeWav,sha,serve,launch,tmpProfile,wire,appUrl,boot,newProject,openCard,waitProjectOpen,openProject,addFiles,itemCount,text,goHome,waitText,dumpDB,blobBuf,openOutput,dlgText,closeDlg,toastText,seedLegacy,b64,seedRaw};
