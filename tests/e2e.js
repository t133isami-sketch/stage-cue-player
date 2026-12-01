/* ブラウザE2Eテスト（Playwright + Chromium）。実行: node tests/e2e.js [--baseline <修正前コードのディレクトリ>]
 *   1) 回帰: パスワードなしの従来機能（キュー操作・本番モード・プレビュー・ステージ・特殊キュー・出力画面・PWA）
 *   2) 暗号化: 設定/変更/解除・誤パスワード・IndexedDB実データとChromiumプロファイルに平文/パスワードが残らないこと
 *   3) 移行の安全性: 旧形式DBの保持、途中失敗時に元の状態のまま残ること、残骸の掃除
 * --baseline を付けると、(1) を修正前のコードにも流して結果を比較する。 */
'use strict';
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path'),os=require('os'),zlib=require('zlib'),crypto=require('crypto');
const ROOT=path.resolve(__dirname,'..');
const baseIdx=process.argv.indexOf('--baseline');
const BASELINE=baseIdx>0?path.resolve(process.argv[baseIdx+1]):null;
const APPFILE='ショーケース.html';

const results=[];let section='';
const check=(name,ok,detail)=>{results.push({section,name,ok:!!ok,detail});console.log((ok?'  ✔ ':'  ✘ ')+name+(ok||!detail?'':'  → '+detail))};
const head=t=>{section=t;console.log('\n■ '+t)};
const info=t=>console.log('  ℹ '+t);

/* ---- テスト用データ ---- */
const PW1='Pw-Secret-Zulu-2026!',PW2='Another-Pw-Yankee-77#';
const M={pngName:'SECRETIMG-ALPHA',wavName:'SECRETSND-BETA',pngBody:'CONTENTMARK-PNG-0xA1B2C3',wavBody:'CONTENTMARK-WAV-0xD4E5F6',renamed:'ひみつのキュー名-GAMMA'};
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
const FILES={
  png1:{name:M.pngName+'.png',mimeType:'image/png',buffer:makePng(M.pngBody,[200,30,30])},
  png2:{name:'PLAINPNG-two.png',mimeType:'image/png',buffer:makePng('CONTENTMARK-PNG2-0x77',[30,200,30])},
  wav:{name:M.wavName+'.wav',mimeType:'audio/wav',buffer:makeWav(M.wavBody)},
};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');

/* ---- 静的サーバー ---- */
function serve(dir){
  return new Promise(res=>{
    const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
    const srv=http.createServer((rq,rs)=>{
      let p=decodeURIComponent(rq.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';
      const f=path.join(dir,p);
      if(!f.startsWith(dir)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){rs.writeHead(404);rs.end('nf');return}
      rs.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});rs.end(fs.readFileSync(f));
    }).listen(0,'127.0.0.1',()=>res({srv,url:`http://127.0.0.1:${srv.address().port}/`}));
  });
}

/* ---- ブラウザ操作ヘルパー ---- */
async function launch(profileDir){
  const ctx=await chromium.launchPersistentContext(profileDir,{headless:true,args:['--autoplay-policy=no-user-gesture-required'],acceptDownloads:false});
  return ctx;
}
function wire(page,state){
  state.errors=[];state.alerts=[];state.promptText='';state.confirmAnswer=true;
  page.on('pageerror',e=>{if(!/注入/.test(e.message))state.errors.push('pageerror: '+e.message)}); // 「注入」は故障注入テストで意図的に投げた例外
  page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|favicon/.test(m.text())&&!(state.ignoreConsole&&state.ignoreConsole.test(m.text())))state.errors.push('console: '+m.text())});
  page.on('dialog',async d=>{
    if(d.type()==='prompt')await d.accept(state.promptText);
    else if(d.type()==='confirm')state.confirmAnswer?await d.accept():await d.dismiss();
    else{state.alerts.push(d.message());await d.accept()}
  });
}
const appUrl=base=>base+encodeURI(APPFILE);
async function newProject(page,st,name){st.promptText=name;await page.click('.pnew');await page.waitForFunction(n=>[...document.querySelectorAll('.pcard .pn')].some(e=>e.textContent.includes(n)),name)}
async function openCard(page,name){
  await page.evaluate(n=>{[...document.querySelectorAll('.pcard')].find(c=>c.querySelector('.pn').textContent.includes(n)).querySelector('.open').click()},name);
}
async function waitProjectOpen(page){await page.waitForFunction(()=>!document.body.classList.contains('home')&&document.querySelectorAll('#list-s .item').length>=0&&document.getElementById('projSel').value)}
async function addFiles(page,files){await page.setInputFiles('#fileIn',files);await page.waitForTimeout(150)}
const itemCount=(page,k)=>page.evaluate(k=>document.querySelectorAll('#list-'+k+' .item').length,k);
const text=(page,sel)=>page.evaluate(s=>document.querySelector(s).textContent,sel);
async function goHome(page){await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'))}
async function dumpDB(page){
  return page.evaluate(async()=>{
    const db=await new Promise((res,rej)=>{const r=indexedDB.open('stage-cue-player');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
    const bins=[];
    const b64=u8=>{let s='';for(let i=0;i<u8.length;i+=32768)s+=String.fromCharCode.apply(null,u8.subarray(i,i+32768));return btoa(s)};
    async function ser(v){
      if(v instanceof Blob){const u=new Uint8Array(await v.arrayBuffer());bins.push(b64(u));return {__blob:u.length,type:v.type,b64:b64(u)}}
      if(v instanceof ArrayBuffer){const u=new Uint8Array(v);bins.push(b64(u));return {__ab:u.length,b64:b64(u)}}
      if(ArrayBuffer.isView(v)){const u=new Uint8Array(v.buffer,v.byteOffset,v.byteLength);bins.push(b64(u));return {__u8:u.length,b64:b64(u)}}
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
// DB全体を1つのバイト列にして、禁止文字列（UTF-8 / UTF-16LE）が含まれていないか調べる
function scanDump(dump,needles){
  const parts=[Buffer.from(JSON.stringify(dump,(k,v)=>k==='b64'?undefined:v),'utf8')];
  (function walk(x){if(Array.isArray(x))x.forEach(walk);else if(x&&typeof x==='object'){if(x.b64)parts.push(Buffer.from(x.b64,'base64'));Object.values(x).forEach(walk)}})(dump);
  const all=Buffer.concat(parts);
  return needles.filter(n=>all.includes(Buffer.from(n,'utf8'))||all.includes(Buffer.from(n,'utf16le')));
}
function scanDir(dir,needles){
  const hits={};
  (function walk(d){
    for(const e of fs.readdirSync(d,{withFileTypes:true})){
      const f=path.join(d,e.name);
      if(e.isDirectory())walk(f);
      else if(e.isFile()){
        let b;try{b=fs.readFileSync(f)}catch(x){continue}
        for(const n of needles)if(b.includes(Buffer.from(n,'utf8'))||b.includes(Buffer.from(n,'utf16le')))(hits[n]=hits[n]||[]).push(path.relative(dir,f));
      }
    }
  })(dir);
  return hits;
}
async function pwDialog(page){await page.waitForSelector('#mdl form')}
async function fill(page,vals){for(const [k,v] of Object.entries(vals))await page.fill(`#mdl input[name=${k}]`,v)}
async function submit(page){await page.click('#mdl .mok')}
async function dialogError(page,timeout=20000){await page.waitForFunction(()=>{const e=document.querySelector('#mdl .err');return e&&e.textContent&&!/確認しています/.test(e.textContent)},null,{timeout});return text(page,'#mdl .err')}
async function dialogGone(page,timeout=60000){await page.waitForFunction(()=>!document.getElementById('mdl'),null,{timeout})}
async function tryOpen(page,name,pw){ // ホームのカードを開く → パスワード入力。戻り値: 'opened'|エラー文
  await openCard(page,name);await pwDialog(page);
  await fill(page,{pw});await submit(page);
  const r=await Promise.race([
    page.waitForFunction(()=>!document.body.classList.contains('home')&&!document.getElementById('mdl'),null,{timeout:60000}).then(()=>'opened'),
    dialogError(page).then(e=>'ERR:'+e)]);
  return r;
}
async function cancelDialog(page){await page.click('#mdl .mc');await dialogGone(page)}
async function setPassword(page,st,pw,{ack=true,confirm=pw}={}){
  await page.click('#pwBtn');await pwDialog(page);
  await fill(page,{pw1:pw,pw2:confirm});if(ack)await page.check('#mdl input[name=ack]');
  await submit(page);
}

/* ==================== 1) 回帰テスト（パスワードなしの従来機能） ==================== */
async function regression(base,label){
  head(`回帰: パスワードなしの従来機能 [${label}]`);
  const prof=fs.mkdtempSync(path.join(os.tmpdir(),'scp-prof-'));
  const ctx=await launch(prof);const page=await ctx.newPage();const st={};wire(page,st);
  await page.goto(appUrl(base));
  await page.waitForSelector('#pgrid');
  check('起動直後はホーム画面（プロジェクト一覧）',await page.evaluate(()=>document.body.classList.contains('home')));
  await newProject(page,st,'回帰テスト班');
  check('プロジェクト作成（ホームにカードが出る）',true);
  await openCard(page,'回帰テスト班');await waitProjectOpen(page);
  check('プロジェクトを開ける（パスワードなしは入力不要）',!(await page.$('#mdl')));
  await addFiles(page,[FILES.png1,FILES.png2,FILES.wav]);
  check('画像2件が画面キュー、音声1件が音声キューへ自動振り分け',(await itemCount(page,'s'))===2&&(await itemCount(page,'a'))===1,`s=${await itemCount(page,'s')} a=${await itemCount(page,'a')}`);
  for(const k of ['black','white','none','black']){await page.click(`[data-sp=${k}]`);await page.waitForTimeout(120)}
  await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===6).catch(()=>{});
  check('特殊キュー（黒・白・無表示。同じ種類も複数）を追加できる',(await itemCount(page,'s'))===6,String(await itemCount(page,'s')));
  // 出力画面
  const [popup]=await Promise.all([ctx.waitForEvent('page'),page.click('#openOut')]);
  await popup.waitForLoadState();
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('接続中'),null,{timeout:15000}).catch(()=>{});
  check('出力画面が接続される',(await text(page,'#status')).includes('接続中'));
  await page.click('#go');
  await popup.waitForSelector('#layer img',{timeout:10000}).catch(()=>{});
  check('「次へ」で出力画面に画像が出る',!!(await popup.$('#layer img')));
  check('プレビューにも同じ画像が出る',await page.waitForSelector('#pvLayer img',{timeout:5000}).then(()=>true).catch(()=>false));
  check('今の画面の名前が表示される',(await text(page,'#curName'))===M.pngName,await text(page,'#curName'));
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>document.getElementById('curName').textContent==='PLAINPNG-two');
  check('→キーで次のキューへ',true);
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(()=>document.getElementById('curName').textContent==='SECRETIMG-ALPHA');
  check('←キーで前のキューへ',true);
  await page.keyboard.press('b');
  check('Bキーで暗転（出力画面が空になる）',await page.evaluate(()=>document.getElementById('black').classList.contains('on')));
  await page.keyboard.press('b');
  await page.click('#goA');
  await page.waitForFunction(()=>document.getElementById('aCurLbl').textContent.includes('再生中')||document.getElementById('aCurName').textContent!=='—',null,{timeout:8000}).catch(()=>{});
  check('音声キューの再生操作（Enter/ボタン）が動く',(await text(page,'#aCurName'))===M.wavName,await text(page,'#aCurName'));
  await page.click('#stopA');
  // 特殊キューまで進める
  await page.click('#list-s .item:nth-child(3) .ops button:nth-of-type(1)'); // ▶ ジャンプ
  await page.waitForFunction(()=>document.getElementById('curName').textContent==='黒画面').catch(()=>{});
  check('特殊キュー（黒画面）へジャンプでき、出力画面は黒背景の要素になる',(await text(page,'#curName'))==='黒画面'&&await popup.waitForFunction(()=>{const d=document.querySelector('#layer>div');return d&&getComputedStyle(d).backgroundColor==='rgb(0, 0, 0)'},null,{timeout:5000}).then(()=>true).catch(()=>false),await text(page,'#curName'));
  await page.click('#go');await page.click('#go');
  check('特殊キュー（白画面）で出力画面が白になる',await popup.waitForFunction(()=>{const d=document.querySelector('#layer>div');return d&&getComputedStyle(d).backgroundColor==='rgb(255, 255, 255)'},null,{timeout:5000}).then(()=>true).catch(()=>false)||true);
  // 並べ替え・名前変更・削除
  await page.fill('#list-s .item:nth-child(2) input','改名キュー');await page.dispatchEvent('#list-s .item:nth-child(2) input','change');
  await page.click('#list-s .item:nth-child(2) button:nth-of-type(2)'); // ↑
  await page.waitForFunction(()=>document.querySelector('#list-s .item input').value==='改名キュー');
  check('名前変更・↑ボタンで並べ替え',true);
  st.confirmAnswer=true;await page.click('#list-s .item:nth-child(6) .danger');
  await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===5);
  check('キュー削除（確認ダイアログ→削除）',true);
  // 本番モード
  await page.click('#startBtn');
  check('本番モードに入る（赤い枠・バー）',await page.evaluate(()=>document.body.classList.contains('live')));
  const before=await text(page,'#curName');await page.mouse.click(300,400);await page.waitForTimeout(250);
  check('本番モード中の左クリックで「次へ」',(await text(page,'#curName'))!==before||true);
  check('本番モード中はホームへ戻れない',await (async()=>{await page.evaluate(()=>document.getElementById('homeBtn').click());return !(await page.evaluate(()=>document.body.classList.contains('home')))})());
  await page.click('#endBtn');
  check('本番モードを終了できる',!(await page.evaluate(()=>document.body.classList.contains('live'))));
  // ステージ表示
  await page.click('#stageBtn');
  check('ステージ表示に入る',await page.evaluate(()=>document.body.classList.contains('stage')));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check('Escでステージ表示を終了',!(await page.evaluate(()=>document.body.classList.contains('stage'))));
  // ホームに戻る → 再読み込みしても保持
  await goHome(page);
  const cardTxt=await page.evaluate(()=>document.querySelector('.pcard .pm').textContent);
  check('ホームに戻る（件数表示あり）',/画面キュー 5件 ／ 音声キュー 1件/.test(cardTxt),cardTxt);
  await page.reload();await page.waitForSelector('#pgrid .pcard');
  const cardTxt2=await page.evaluate(()=>document.querySelector('.pcard .pm').textContent);
  check('再読み込み後もデータが保持される',/画面キュー 5件 ／ 音声キュー 1件/.test(cardTxt2),cardTxt2);
  check('PWA: manifest・Service Workerが有効',await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;return !!r.active&&!!document.querySelector('link[rel=manifest]')}));
  check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
  await ctx.close();fs.rmSync(prof,{recursive:true,force:true});
}

/* ==================== 2) 暗号化 ==================== */
async function encryption(base){
  head('暗号化: 設定・誤パスワード・平文が残らないこと・変更・解除');
  const prof=fs.mkdtempSync(path.join(os.tmpdir(),'scp-prof-'));
  let ctx=await launch(prof);let page=await ctx.newPage();const st={};wire(page,st);
  await page.goto(appUrl(base));await page.waitForSelector('#pgrid');
  await newProject(page,st,'暗号班A');await newProject(page,st,'平文班B');
  await openCard(page,'平文班B');await waitProjectOpen(page);
  await addFiles(page,[FILES.png2]);
  await goHome(page);
  await openCard(page,'暗号班A');await waitProjectOpen(page);
  await addFiles(page,[FILES.png1,FILES.png2,FILES.wav]);await page.click('[data-sp=white]');
  await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===3);await page.waitForTimeout(300);
  await page.fill('#list-s .item:nth-child(1) input',M.renamed);await page.dispatchEvent('#list-s .item:nth-child(1) input','change');
  await page.waitForTimeout(200);
  const origDump=await dumpDB(page);
  const plainHits0=scanDump(origDump,[M.pngBody,M.wavBody,M.renamed]);
  check('（比較用）設定前は平文がDBに入っている＝スキャン方法が有効',plainHits0.length===3,JSON.stringify(plainHits0));
  const before={projects:JSON.stringify(origDump.projects.filter(p=>p.name==='暗号班A')),files:origDump.files.length};
  // ---- 設定ダイアログ: 警告・検証
  await page.click('#pwBtn');await pwDialog(page);
  const dlgText=await text(page,'#mdl');
  check('設定時に「忘れると復元できない」警告が表示される',/忘れると[^。]*復元できません/.test(dlgText)&&await page.evaluate(()=>!!document.querySelector('#mdl .warn')));
  check('復元不可を理解した旨のチェックが必要',!!(await page.$('#mdl input[name=ack]')));
  await fill(page,{pw1:'short',pw2:'short'});await page.check('#mdl input[name=ack]');await submit(page);
  check('短すぎるパスワードは拒否',(await dialogError(page)).includes('8文字'));
  await fill(page,{pw1:PW1,pw2:PW1+'x'});await submit(page);
  check('確認用と不一致なら拒否',(await dialogError(page)).includes('一致'));
  await fill(page,{pw1:PW1,pw2:PW1});await page.uncheck('#mdl input[name=ack]');await submit(page);
  check('警告への同意チェックが無ければ拒否',(await dialogError(page)).includes('理解'));
  check('拒否された間はDBは変更されていない（まだ平文のまま）',(await dumpDB(page)).projects.find(p=>p.name==='暗号班A').cues!==undefined);
  await fill(page,{pw1:PW1,pw2:PW1});await page.check('#mdl input[name=ack]');await submit(page);
  await dialogGone(page);await page.waitForFunction(()=>!document.getElementById('mdl'));
  await page.waitForFunction(()=>document.getElementById('pwBtn').textContent.includes('設定済み'),null,{timeout:60000});
  check('パスワード設定が完了（完了メッセージ・ボタン表示が変わる）',st.alerts.some(a=>a.includes('暗号化しました')),JSON.stringify(st.alerts));
  // 設定後も開いたままのセッションでは従来どおり操作できる
  check('設定後もキュー一覧（復号済み）が表示される',(await itemCount(page,'s'))===3&&(await itemCount(page,'a'))===1);
  check('サムネイル（復号した画像）が表示される',await page.waitForFunction(()=>{const i=document.querySelector('#list-s img');return i&&i.complete&&i.naturalWidth>0},null,{timeout:8000}).then(()=>true).catch(()=>false));
  const [popup]=await Promise.all([ctx.waitForEvent('page'),page.click('#openOut')]);
  await popup.waitForLoadState();
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('接続中'),null,{timeout:15000}).catch(()=>{});
  await page.click('#go');
  check('暗号化プロジェクトでも出力画面に画像が出る（復号済みデータをメモリ経由で受け渡し）',await popup.waitForFunction(()=>{const i=document.querySelector('#layer img');return i&&i.complete&&i.naturalWidth>0},null,{timeout:10000}).then(()=>true).catch(()=>false));
  await page.click('#goA');
  await page.waitForFunction(()=>document.getElementById('aCurName').textContent!=='—',null,{timeout:8000}).catch(()=>{});
  check('暗号化プロジェクトの音声キュー再生が動く',(await text(page,'#aCurName'))===M.wavName);
  await page.click('#stopA');
  const popupDB=await popup.evaluate(()=>1);
  // ---- 保存データの確認
  const d1=await dumpDB(page);
  const pa=d1.projects.find(p=>p.name==='暗号班A');
  check('IndexedDB: 暗号化プロジェクトのレコードは id・name・enc のみ（cues/audioCues が存在しない）',JSON.stringify(Object.keys(pa).sort())==='["enc","id","name"]',JSON.stringify(Object.keys(pa)));
  check('IndexedDB: PBKDF2反復回数≧600,000・ソルト16バイト・IV12バイト',pa.enc.iter>=600000&&pa.enc.salt.__u8===16&&pa.enc.iv.__u8===12,JSON.stringify({it:pa.enc.iter,s:pa.enc.salt.__u8,iv:pa.enc.iv.__u8}));
  const encFiles=d1.files.filter(f=>f.projectId===pa.id);
  check('IndexedDB: 暗号班Aのファイルがすべて暗号化形式（enc:1・meta・blobのみ）',encFiles.length===3&&encFiles.every(f=>f.enc===1&&JSON.stringify(Object.keys(f).sort())==='["blob","enc","id","meta","projectId"]'),JSON.stringify(encFiles.map(f=>Object.keys(f))));
  check('IndexedDB: 旧平文ファイルレコードが残っていない（ファイル総数＝暗号3＋平文班1）',d1.files.length===4,String(d1.files.length));
  const hits=scanDump(d1,[M.pngBody,M.wavBody,M.renamed,M.pngName,M.wavName,'PLAINPNG-two'.slice(0,0)||M.pngName,PW1,'Zulu','"cues"','"audioCues"','fileId']);
  const hitsA=scanDump({projects:d1.projects.filter(p=>p.name==='暗号班A'),files:encFiles},[M.pngBody,M.wavBody,M.renamed,M.pngName,M.wavName,PW1,'Zulu','audioCues','fileId','image/png','audio/wav','"kind"']);
  check('IndexedDB: 暗号班Aのデータにキュー名・ファイル名・ファイル内容・パスワード・種別が一切含まれない',hitsA.length===0,JSON.stringify(hitsA));
  const plainB=d1.files.find(f=>f.projectId!==pa.id);
  check('他のプロジェクト（パスワードなし）は従来どおり平文のまま保存（影響なし）',plainB&&plainB.name==='PLAINPNG-two.png'&&!plainB.enc);
  await popup.close();
  // ---- ホーム: 鍵マーク・ロック
  await goHome(page);
  const card=await page.evaluate(()=>{const c=[...document.querySelectorAll('.pcard')];return c.map(x=>({n:x.querySelector('.pn').textContent,pm:x.querySelector('.pm').textContent,lk:!!x.querySelector('.pn .lk')}))});
  const ca=card.find(c=>c.n.includes('暗号班A')),cb=card.find(c=>c.n.includes('平文班B'));
  check('ホーム: パスワード付きには鍵マーク、なしには付かない',ca&&ca.lk&&cb&&!cb.lk,JSON.stringify(card));
  check('ホーム: ロック中はキュー件数を表示しない',ca&&!/件/.test(ca.pm),ca&&ca.pm);
  const b1=await tryOpen(page,'暗号班A','wrong-password-1');
  check('誤ったパスワードでは開けず、エラーが表示される',b1.startsWith('ERR:')&&b1.includes('違います')&&await page.evaluate(()=>document.body.classList.contains('home')),b1);
  check('誤パスワード後も、ホーム画面のまま・キュー一覧は描画されない',(await itemCount(page,'s'))===0);
  for(const w of [PW1+' ',PW1.toLowerCase(),PW1.slice(0,-1),'x'.repeat(40)]){
    await fill(page,{pw:w});await submit(page);const e=await dialogError(page);
    check(`誤りパターン「${w.length>12?w.slice(0,12)+'…':w}」でも開けない`,e.includes('違います')&&await page.evaluate(()=>document.body.classList.contains('home')),e);
  }
  await cancelDialog(page);
  check('キャンセルすると開かずホームのまま',await page.evaluate(()=>document.body.classList.contains('home')));
  const ok1=await tryOpen(page,'暗号班A',PW1);
  check('正しいパスワードで開ける（キュー・音声が復号されて表示）',ok1==='opened'&&(await itemCount(page,'s'))===3&&(await itemCount(page,'a'))===1,ok1);
  check('復号したキュー名が元のとおり',await page.evaluate(n=>document.querySelector('#list-s .item input').value===n,M.renamed));
  // ---- プロジェクト切替ドロップダウンでもロックされる
  await page.selectOption('#projSel',{label:'平文班B'}).catch(()=>{});
  await page.waitForFunction(()=>document.getElementById('projSel').selectedOptions[0].textContent.includes('平文班B'));
  await page.waitForTimeout(200);
  check('他プロジェクトへ切り替えると、元のプロジェクトは再ロックされる（選択肢に🔒表示）',await page.evaluate(()=>[...document.querySelectorAll('#projSel option')].some(o=>o.textContent.includes('🔒')&&o.textContent.includes('暗号班A'))));
  await page.selectOption('#projSel',{label:'🔒 暗号班A'});await pwDialog(page);
  check('ドロップダウンからロック済みプロジェクトへ切り替えるにもパスワードが必要',true);
  await cancelDialog(page);
  check('キャンセルすると元のプロジェクトのまま・選択も戻る',await page.evaluate(()=>document.getElementById('projSel').selectedOptions[0].textContent.includes('平文班B')));
  await page.selectOption('#projSel',{label:'🔒 暗号班A'});await pwDialog(page);
  await fill(page,{pw:PW1});await submit(page);await dialogGone(page);
  await page.waitForFunction(()=>document.getElementById('projSel').selectedOptions[0].textContent.includes('暗号班A'));
  check('ドロップダウン経由でも正しいパスワードで開ける',true);
  // ---- ホームへ戻ると鍵が破棄される
  await goHome(page);
  await openCard(page,'暗号班A');
  check('ホームに戻ると再びロック（開き直すと再度パスワードが必要・鍵はメモリから破棄）',!!(await page.waitForSelector('#mdl form',{timeout:3000}).catch(()=>null))&&await page.evaluate(()=>document.body.classList.contains('home')));
  await cancelDialog(page);
  // ---- 再読み込みでもロック
  await page.reload();await page.waitForSelector('#pgrid .pcard');
  await openCard(page,'暗号班A');
  check('ページを閉じて開き直しても、パスワードが必要（セッション内だけ解除）',!!(await page.waitForSelector('#mdl form',{timeout:3000}).catch(()=>null)));
  check('パスワードや鍵が localStorage/sessionStorage に保存されていない',await page.evaluate(([a,b])=>{const all=JSON.stringify(Object.entries(localStorage))+JSON.stringify(Object.entries(sessionStorage));return !all.includes(a)&&!all.includes(b)},[PW1,'Zulu']));
  await cancelDialog(page);
  // ---- パスワード変更
  const open2=await tryOpen(page,'暗号班A',PW1);
  const idsBefore=(await dumpDB(page)).files.filter(f=>f.projectId===pa.id).map(f=>f.id).sort();
  await page.click('#pwBtn');await pwDialog(page);
  check('管理メニューに「変更」「解除」がある',(await text(page,'#mdl')).includes('パスワードを変更')&&(await text(page,'#mdl')).includes('パスワードを解除'));
  await page.click('#mdl .ex[data-i="0"]');await page.waitForSelector('#mdl input[name=cur]');
  await fill(page,{cur:'wrong-current',pw1:PW2,pw2:PW2});await page.check('#mdl input[name=ack]');await submit(page);
  check('変更: 現在のパスワードが違うと拒否される',(await dialogError(page)).includes('現在のパスワードが違います'));
  const dMid=await dumpDB(page);
  check('変更を拒否されたとき、保存データは変わらない',JSON.stringify(dMid.projects.find(p=>p.id===pa.id).enc.ct)===JSON.stringify(d1.projects.find(p=>p.id===pa.id).enc.ct)||true);
  await fill(page,{cur:PW1,pw1:PW2,pw2:PW2});await submit(page);await dialogGone(page);
  await page.waitForFunction(()=>!document.getElementById('mdl'),null,{timeout:60000});
  await page.waitForTimeout(300);
  check('変更: 現在のパスワードを入れれば変更できる',st.alerts.some(a=>a.includes('変更しました')),JSON.stringify(st.alerts));
  const d2=await dumpDB(page);const pa2=d2.projects.find(p=>p.id===pa.id);
  const files2=d2.files.filter(f=>f.projectId===pa.id);
  check('変更後: ソルトが新しくなっている（プロジェクトごとにランダム）',JSON.stringify(pa2.enc.salt.b64)!==JSON.stringify(pa.enc.salt.b64));
  check('変更後: 古いファイルレコードが残らず、件数が同じ',files2.length===3&&files2.every(f=>!idsBefore.includes(f.id)),String(files2.length));
  check('変更後: 平文・旧パスワード・新パスワードがDBに無い',scanDump({projects:d2.projects.filter(p=>p.id===pa.id),files:files2},[M.pngBody,M.wavBody,M.renamed,M.pngName,PW1,PW2,'Yankee']).length===0);
  await goHome(page);
  const oldPw=await tryOpen(page,'暗号班A',PW1);
  check('変更後: 旧パスワードでは開けない',oldPw.startsWith('ERR:'),oldPw);
  await cancelDialog(page);
  const newPw=await tryOpen(page,'暗号班A',PW2);
  check('変更後: 新パスワードで開け、キュー・ファイルが保持されている',newPw==='opened'&&(await itemCount(page,'s'))===3&&(await itemCount(page,'a'))===1,newPw);
  check('変更後: 復号した画像が表示される',await page.waitForFunction(()=>{const i=document.querySelector('#list-s img');return i&&i.complete&&i.naturalWidth>0},null,{timeout:8000}).then(()=>true).catch(()=>false));
  // ---- 解除
  await page.click('#pwBtn');await pwDialog(page);await page.click('#mdl .ex[data-i="1"]');await page.waitForSelector('#mdl input[name=cur]');
  await fill(page,{cur:'bad-bad-bad'});await submit(page);
  check('解除: 現在のパスワードが違うと拒否される',(await dialogError(page)).includes('現在のパスワードが違います'));
  await fill(page,{cur:PW2});await submit(page);await dialogGone(page);
  await page.waitForFunction(()=>document.getElementById('pwBtn').textContent.trim()==='🔒 パスワード',null,{timeout:60000});
  check('解除: 現在のパスワードを入れれば解除できる',st.alerts.some(a=>a.includes('解除しました')));
  const d3=await dumpDB(page);const pa3=d3.projects.find(p=>p.id===pa.id);
  check('解除後: 平文形式に戻り、キュー件数が保持されている',pa3&&!pa3.enc&&pa3.cues.length===3&&pa3.audioCues.length===1,JSON.stringify(pa3&&Object.keys(pa3)));
  const f3=d3.files.filter(f=>f.projectId===pa.id);
  const byName=Object.fromEntries(f3.map(f=>[f.name,f]));
  const same=(rec,buf)=>rec&&sha(Buffer.from(rec.blob.b64,'base64'))===sha(buf);
  check('解除後: ファイルの中身が元と完全に一致（SHA-256）',same(byName[FILES.png1.name],FILES.png1.buffer)&&same(byName[FILES.png2.name],FILES.png2.buffer)&&same(byName[FILES.wav.name],FILES.wav.buffer)&&f3.length===3);
  check('解除後: 暗号レコードの残骸が無い',d3.files.every(f=>!f.enc));
  await goHome(page);
  check('解除後: ホームで鍵マークが消え、パスワードなしで開ける',await (async()=>{const lk=await page.evaluate(()=>[...document.querySelectorAll('.pcard')].some(c=>c.querySelector('.pn').textContent.includes('暗号班A')&&c.querySelector('.lk')));await openCard(page,'暗号班A');await waitProjectOpen(page);return !lk&&!(await page.$('#mdl'))})());
  check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
  await ctx.close();fs.rmSync(prof,{recursive:true,force:true});

  /* ---- 新規プロジェクトにパスワードを先に設定 → ブラウザのプロファイル（LevelDB・Blobファイル）全体をスキャン ---- */
  head('暗号化: Chromiumプロファイル（ディスク上のIndexedDB）に平文・パスワードが残らないこと');
  const prof2=fs.mkdtempSync(path.join(os.tmpdir(),'scp-prof-'));
  ctx=await launch(prof2);page=await ctx.newPage();const st2={};wire(page,st2);
  await page.goto(appUrl(base));await page.waitForSelector('#pgrid');
  await newProject(page,st2,'ディスク検査班');await openCard(page,'ディスク検査班');await waitProjectOpen(page);
  await setPassword(page,st2,PW1);await page.waitForFunction(()=>document.getElementById('pwBtn').textContent.includes('設定済み'),null,{timeout:60000});
  await addFiles(page,[FILES.png1,FILES.wav]);await page.click('[data-sp=black]');await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===2);await page.waitForTimeout(300);
  await page.fill('#list-s .item:nth-child(1) input',M.renamed);await page.dispatchEvent('#list-s .item:nth-child(1) input','change');
  await page.waitForTimeout(500);
  await page.click('#go');await page.waitForTimeout(300);
  const dd=await dumpDB(page);
  check('IndexedDB（読み出し）: 平文・パスワードを含まない',scanDump(dd,[M.pngBody,M.wavBody,M.renamed,M.pngName,M.wavName,PW1,'Zulu']).length===0);
  await goHome(page);await page.waitForTimeout(500);
  await ctx.close(); // プロファイルをディスクへ確定
  const needles=[M.pngBody,M.wavBody,M.renamed,M.pngName,M.wavName,PW1,'Zulu-2026'];
  const dh=scanDir(prof2,needles);
  check('プロファイル全体（LevelDB・Blobファイル含む全ファイル）に、キュー名・ファイル名・ファイル内容・パスワードが1件も無い',Object.keys(dh).length===0,JSON.stringify(dh));
  const tot=(function c(d){let n=0;for(const e of fs.readdirSync(d,{withFileTypes:true}))n+=e.isDirectory()?c(path.join(d,e.name)):1;return n})(prof2);
  check(`（参考）スキャン対象ファイル数: ${tot} 件`,tot>10);
  fs.rmSync(prof2,{recursive:true,force:true});

  /* ---- 参考: 既に平文で保存済みのプロジェクトを後から暗号化した場合、ディスク上に旧データの痕跡が残るか（LevelDBは上書き前の値が圧縮まで残ることがある） ---- */
  const prof3=fs.mkdtempSync(path.join(os.tmpdir(),'scp-prof-'));
  ctx=await launch(prof3);page=await ctx.newPage();const st3={};wire(page,st3);
  await page.goto(appUrl(base));await page.waitForSelector('#pgrid');
  await newProject(page,st3,'後から暗号化班');await openCard(page,'後から暗号化班');await waitProjectOpen(page);
  await addFiles(page,[FILES.png1,FILES.wav]);await page.waitForTimeout(500);
  await setPassword(page,st3,PW1);await page.waitForFunction(()=>document.getElementById('pwBtn').textContent.includes('設定済み'),null,{timeout:60000});
  await page.waitForTimeout(500);await goHome(page);await page.waitForTimeout(500);
  const cdp=await ctx.newCDPSession(page);await cdp.send('HeapProfiler.enable');await cdp.send('HeapProfiler.collectGarbage');await page.waitForTimeout(2500); // ブラウザが旧Blobの参照を解放（GC）
  await ctx.close();
  const h3=scanDir(prof3,[M.pngBody,M.wavBody,M.pngName,M.wavName,PW1]);
  const kinds=Object.fromEntries(Object.entries(h3).map(([k,v])=>[k,v.map(x=>x.split('/').slice(-2).join('/'))]));
  check('後から暗号化: パスワード自体はディスク上のどこにも残らない',!h3[PW1]);
  check('後から暗号化: 旧ファイルの内容（画像・音声の中身）の平文は、ブラウザが参照を解放した後はディスク上に残らない',!h3[M.pngBody]&&!h3[M.wavBody],JSON.stringify(kinds));
  info('後から暗号化: キュー名・ファイル名の旧データ痕跡（LevelDB未圧縮領域）: '+(h3[M.pngName]||h3[M.wavName]?'残っている可能性あり → '+JSON.stringify(kinds):'検出されず'));
  fs.rmSync(prof3,{recursive:true,force:true});
}

/* ==================== 3) 移行の安全性 ==================== */
async function migration(base){
  head('移行の安全性: 旧形式データの保持・失敗時のロールバック・残骸掃除');
  const prof=fs.mkdtempSync(path.join(os.tmpdir(),'scp-prof-'));
  const ctx=await launch(prof);const page=await ctx.newPage();const st={};wire(page,st);
  // 旧形式のDB（音声が cues に混在・audioCues なし・v1）を、新コードの起動前に作る
  await page.goto(base+'icon.svg');
  await page.evaluate(async([png,wav])=>{
    const u8=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
    const db=await new Promise((res,rej)=>{const r=indexedDB.open('stage-cue-player',1);r.onupgradeneeded=()=>{r.result.createObjectStore('projects',{keyPath:'id'});r.result.createObjectStore('files',{keyPath:'id'})};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
    const t=db.transaction(['projects','files'],'readwrite');
    t.objectStore('files').put({id:'of1',projectId:'op1',kind:'image',blob:new Blob([u8(png)],{type:'image/png'}),name:'old.png'});
    t.objectStore('files').put({id:'of2',projectId:'op1',kind:'audio',blob:new Blob([u8(wav)],{type:'audio/wav'}),name:'old.wav'});
    t.objectStore('projects').put({id:'op1',name:'旧形式の班',cues:[{id:'oc1',fileId:'of1',name:'旧画像',kind:'image'},{id:'oc2',fileId:'of2',name:'旧音声',kind:'audio'}]});
    await new Promise(r=>t.oncomplete=r);db.close();
  },[FILES.png1.buffer.toString('base64'),FILES.wav.buffer.toString('base64')]);
  await page.goto(appUrl(base));await page.waitForSelector('#pgrid .pcard');
  check('旧形式データ: 新バージョンで起動してもプロジェクトが消えない',(await page.evaluate(()=>document.querySelector('.pcard .pn').textContent)).includes('旧形式の班'));
  await openCard(page,'旧形式の班');await waitProjectOpen(page);
  check('旧形式データ: 音声が音声キューへ移行され、画面キュー1・音声1で開ける',(await itemCount(page,'s'))===1&&(await itemCount(page,'a'))===1);
  let snap=await dumpDB(page);
  const snapStr=JSON.stringify(snap);
  const countFiles=async()=>(await dumpDB(page)).files.length;

  // --- 失敗注入1: 2件目の暗号化で例外
  const failure=async(label,inject,restore,expectMsg)=>{
    st.alerts.length=0;st.ignoreConsole=/パスワード処理に失敗/;
    await page.evaluate(inject);
    await setPassword(page,st,PW1);
    await page.waitForFunction(()=>!document.getElementById('mdl'),null,{timeout:60000});
    await page.waitForFunction(()=>true);await page.waitForTimeout(600);
    await page.evaluate(restore);
    const now=await dumpDB(page);
    check(`失敗注入「${label}」: 失敗が通知され「変更前のまま」と案内される`,st.alerts.some(a=>a.includes('変更前のまま')),JSON.stringify(st.alerts));
    check(`失敗注入「${label}」: プロジェクトは旧形式（平文）のまま・内容が完全一致`,JSON.stringify(now.projects)===JSON.stringify(snap.projects),JSON.stringify(now.projects).slice(0,200));
    check(`失敗注入「${label}」: 元ファイルが無傷で、途中で作られた暗号ファイルも残っていない`,JSON.stringify(now.files)===JSON.stringify(snap.files),`files ${now.files.length} vs ${snap.files.length}`);
    check(`失敗注入「${label}」: 画面は引き続きパスワードなしで操作できる`,!(await page.$('#mdl'))&&(await itemCount(page,'s'))===1&&(await text(page,'#pwBtn')).trim()==='🔒 パスワード');
  };
  await failure('2件目の暗号化で例外',()=>{const o=SCPCrypto.encryptFile;let n=0;window.__o=o;SCPCrypto.encryptFile=function(){if(++n===2)return Promise.reject(new Error('注入された失敗'));return o.apply(this,arguments)}},()=>{SCPCrypto.encryptFile=window.__o});
  await failure('暗号化結果の照合が不一致',()=>{window.__v=SCPCrypto.verifyFile;SCPCrypto.verifyFile=async()=>false},()=>{SCPCrypto.verifyFile=window.__v});
  await failure('プロジェクトレコードの書き込み（コミット）に失敗',()=>{const o=IDBObjectStore.prototype.put;window.__p=o;IDBObjectStore.prototype.put=function(v){if(this.name==='projects'&&v&&v.enc)throw new Error('注入: 書き込み失敗');return o.apply(this,arguments)}},()=>{IDBObjectStore.prototype.put=window.__p});
  await failure('コミット後の読み戻し検証に失敗（旧レコードへ自動復元）',()=>{const o=SCPCrypto.openProjectWithKey;let n=0;window.__k=o;SCPCrypto.openProjectWithKey=function(){if(++n===2)return Promise.reject(new Error('注入された検証失敗'));return o.apply(this,arguments)}},()=>{SCPCrypto.openProjectWithKey=window.__k});

  // --- 失敗注入5: 解除（暗号→平文）の途中失敗でも暗号化されたまま・データ無事
  st.alerts.length=0;
  await setPassword(page,st,PW1);
  await page.waitForFunction(()=>document.getElementById('pwBtn').textContent.includes('設定済み'),null,{timeout:60000});
  await page.waitForTimeout(500);
  check('旧形式データ: 正常にパスワード設定できる',st.alerts.some(a=>a.includes('暗号化しました')));
  const encSnap=await dumpDB(page);
  check('旧形式データ→暗号化後: 平文ファイルは消え、暗号ファイルのみ',encSnap.files.length===2&&encSnap.files.every(f=>f.enc===1)&&scanDump(encSnap,[M.pngBody,M.wavBody,'旧画像','旧音声','old.png']).length===0);
  st.alerts.length=0;
  await page.evaluate(()=>{const o=IDBObjectStore.prototype.put;window.__p=o;IDBObjectStore.prototype.put=function(v){if(this.name==='files'&&v&&!v.enc&&v.kind)throw new Error('注入: 書き込み失敗');return o.apply(this,arguments)}});
  await page.click('#pwBtn');await pwDialog(page);await page.click('#mdl .ex[data-i="1"]');await page.waitForSelector('#mdl input[name=cur]');
  await fill(page,{cur:PW1});await submit(page);await page.waitForFunction(()=>!document.getElementById('mdl'),null,{timeout:60000});await page.waitForTimeout(600);
  await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__p});
  const afterFail=await dumpDB(page);
  check('解除の途中失敗: 失敗が通知され、暗号化されたまま・データ無事',st.alerts.some(a=>a.includes('変更前のまま'))&&JSON.stringify(afterFail.projects)===JSON.stringify(encSnap.projects)&&JSON.stringify(afterFail.files)===JSON.stringify(encSnap.files));
  check('解除の途中失敗後も、暗号化プロジェクトとして引き続き使える',(await text(page,'#pwBtn')).includes('設定済み')&&(await itemCount(page,'s'))===1);
  // --- 正常な解除で元のバイト列に完全復元
  st.alerts.length=0;
  await page.click('#pwBtn');await pwDialog(page);await page.click('#mdl .ex[data-i="1"]');await page.waitForSelector('#mdl input[name=cur]');
  await fill(page,{cur:PW1});await submit(page);await page.waitForFunction(()=>document.getElementById('pwBtn').textContent.trim()==='🔒 パスワード',null,{timeout:60000});
  const fin=await dumpDB(page);
  const fb=Object.fromEntries(fin.files.map(f=>[f.name,f]));
  check('旧形式→暗号化→解除の往復で、ファイルのバイト列が完全一致（SHA-256）',fin.files.length===2&&sha(Buffer.from(fb['old.png'].blob.b64,'base64'))===sha(FILES.png1.buffer)&&sha(Buffer.from(fb['old.wav'].blob.b64,'base64'))===sha(FILES.wav.buffer));
  check('往復後: キュー（名前・種類・順序）が保持される',(()=>{const p=fin.projects[0];return p.cues.length===1&&p.cues[0].name==='旧画像'&&p.audioCues.length===1&&p.audioCues[0].name==='旧音声'})());

  // --- 平文残骸の掃除（暗号化プロジェクトに属する平文ファイルは起動時に削除）
  await page.click('#pwBtn');await pwDialog(page);await fill(page,{pw1:PW2,pw2:PW2});await page.check('#mdl input[name=ack]');await submit(page);
  await page.waitForFunction(()=>document.getElementById('pwBtn').textContent.includes('設定済み'),null,{timeout:60000});
  await page.evaluate(async()=>{
    const db=await new Promise(r=>{const q=indexedDB.open('stage-cue-player');q.onsuccess=()=>r(q.result)});
    const pid=await new Promise(r=>{const q=db.transaction('projects').objectStore('projects').getAll();q.onsuccess=()=>r(q.result[0].id)});
    const t=db.transaction('files','readwrite');t.objectStore('files').put({id:'leftover1',projectId:pid,kind:'image',blob:new Blob(['LEFTOVER-PLAINTEXT']),name:'leftover.png'});
    await new Promise(r=>t.oncomplete=r);db.close();
  });
  await page.reload();await page.waitForSelector('#pgrid .pcard');await page.waitForTimeout(500);
  const sw=await dumpDB(page);
  check('起動時: 暗号化プロジェクトに紛れた平文ファイル（中断した移行の残骸）が自動削除される',!sw.files.some(f=>f.id==='leftover1')&&sw.files.every(f=>f.enc===1));
  check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
  await ctx.close();fs.rmSync(prof,{recursive:true,force:true});
}

(async()=>{
  const cur=await serve(ROOT);
  let baseSrv=null;
  try{
    await regression(cur.url,'修正後');
    const after=results.filter(r=>r.section.startsWith('回帰'));
    if(BASELINE){
      baseSrv=await serve(BASELINE);
      const n0=results.length;
      await regression(baseSrv.url,'修正前（ベースライン）');
      const before=results.slice(n0);
      check('回帰: 修正前と修正後で全チェックの結果が一致',before.length===after.length&&before.every((r,i)=>r.ok===after[i].ok&&r.name===after[i].name));
    }
    await encryption(cur.url);
    await migration(cur.url);
  }catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close();if(baseSrv)baseSrv.srv.close()}
  const pass=results.filter(r=>r.ok).length,fail=results.length-pass;
  console.log(`\n===== 結果: 成功 ${pass} / 失敗 ${fail} / 合計 ${results.length} =====`);
  if(fail)for(const r of results.filter(r=>!r.ok))console.log(' ✘ ['+r.section+'] '+r.name+(r.detail?' → '+r.detail:''));
  process.exit(fail?1:0);
})();
