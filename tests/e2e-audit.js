/* ブラウザE2Eテスト（Playwright + Chromium）その3: 監査で見つかった不具合の修正（項目1〜30）
 * 実行: node tests/e2e-audit.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES,sha}=H;
const fs=require('fs'),path=require('path');
const sw=require('../scripts/bump-sw.js');

// 再生呼び出しの記録／自動再生ブロックの再現（ユーザー操作があるまで音あり再生を拒否）
const SPY=opts=>{
  window.__plays=[];window.__ug=!opts.block;
  const op=HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play=function(){
    window.__plays.push({tag:this.tagName,muted:this.muted,connected:this.isConnected,t:performance.now(),src:this.currentSrc||this.src||''});
    if(opts.block&&!this.muted&&!window.__ug)return Promise.reject(new DOMException('blocked','NotAllowedError'));
    if(opts.failAudio&&this.tagName==='AUDIO'&&!window.__failOff)return Promise.reject(new DOMException('blocked','NotAllowedError'));
    return op.apply(this,arguments);
  };
  if(opts.block)['pointerdown','click','keydown'].forEach(e=>addEventListener(e,()=>{window.__ug=true},true));
};
const startLive=async page=>{await page.click('#startBtn')};
const curName=page=>H.text(page,'#curName');
const warnText=page=>H.text(page,'#outWarn');
const profiles=[];
async function session(base,opts={}){
  const prof=H.tmpProfile();profiles.push(prof);
  const ctx=await H.launch(prof,opts);
  await ctx.addInitScript(SPY,{block:!!opts.blockAutoplay,failAudio:!!opts.failAudio});
  if(opts.init)await ctx.addInitScript(opts.init);
  const page=await ctx.newPage();const st={};H.wire(page,st);if(opts.ignoreConsole)st.ignoreConsole=opts.ignoreConsole;
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  return {ctx,page,st,prof};
}
async function prep(base,name,files,opts={}){
  const s=await session(base,opts);
  await H.newProject(s.page,s.st,name);await H.openProject(s.page,s.st,name);
  if(files&&files.length)await H.addFiles(s.page,files);
  return s;
}
const readProjects=async page=>(await H.dumpDB(page)).projects;

(async()=>{
  const srv=await H.serve(H.ROOT);const base=srv.url;
  const video=H.makeVideo('VID-A',4,330),video2=H.makeVideo('VID-B',4,660),longAudio=H.makeAudio('LONG',8,523);
  const vf=v=>({name:v.name,mimeType:v.mimeType,buffer:v.buffer}),af=a=>({name:a.name,mimeType:a.mimeType,buffer:a.buffer});
  try{
    /* ---------- 1・9・16: 出力画面の自動再生ブロック／音声ブロック解除クリック／本番モード外の操作無効 ---------- */
    head('1・9・16: 自動再生ブロックの検出・復旧クリックは再開専用・本番モード外では進行しない');
    {
      const {ctx,page,st}=await prep(base,'再生ブロック班',[FILES.png1,vf(video),af(longAudio)],{blockAutoplay:true});
      const popup=await H.openOutput(ctx,page);
      // 16: 本番モード外の出力画面クリック・キーでは進まない
      await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
      await page.waitForFunction(()=>document.getElementById('curName').textContent.length>0&&document.getElementById('curName').textContent!=='—');
      const c0=await curName(page);
      await popup.mouse.click(200,200);await popup.keyboard.press('ArrowRight');await page.waitForTimeout(500);
      check('16: 本番モード外では、出力画面のクリック・→キーで進行しない',(await curName(page))===c0,await curName(page));
      // 1: 動画の自動再生がブロックされる
      await popup.evaluate(()=>{window.__ug=false}); // 16 のクリック・キー操作で「操作済み」になった状態を戻し、ブロックされた状態から始める
      const vi=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item .badge')].findIndex(b=>b.textContent==='動画')+1);
      await page.click(`#list-s .item:nth-child(${vi}) .ops button:nth-of-type(1)`);
      check('1: 動画の自動再生がブロックされたら、操作画面に警告が出る',await H.waitText(page,'#outWarn','/自動再生がブロック/.test(t)',8000),await warnText(page));
      check('1: 警告に復旧方法（出力画面をクリック）が示される',/出力画面を一度クリック/.test(await warnText(page)));
      check('1: 出力画面の映像は（無音で）動き続けている＝静止画のまま固まらない',await popup.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.muted},null,{timeout:6000}).then(()=>true).catch(()=>false));
      await startLive(page);
      const cBefore=await curName(page);
      await popup.mouse.click(300,300); // 復旧クリック
      check('1: 復旧クリックで音あり再生が始まる',await popup.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&!v.muted},null,{timeout:6000}).then(()=>true).catch(()=>false));
      await page.waitForTimeout(400);
      check('1: 復旧クリックでは次のキューへ進まない',(await curName(page))===cBefore,await curName(page));
      check('1: 再生が始まると警告が消える',await H.waitText(page,'#outWarn','!/自動再生がブロック/.test(t)',5000),await warnText(page));
      await popup.mouse.click(300,300);
      await page.waitForFunction(b=>document.getElementById('curName').textContent!==b,cBefore,{timeout:5000}).catch(()=>{});
      check('1: 復旧後の次のクリックは通常どおり「次へ」',(await curName(page))!==cBefore||(await H.itemCount(page,'s'))===0);
      // 9: 音声ブロック→クリックは音声再開専用
      await page.click('#endBtn');
      await popup.evaluate(()=>{window.__ug=false}); // 新しいユーザー操作が無い状態に戻す
      await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
      check('9: 出力画面で音声がブロックされたら警告が出る',await H.waitText(page,'#audioWarn','/出力画面で音が出せません/.test(t)',8000));
      await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
      await startLive(page);
      const cA=await curName(page);
      await popup.mouse.click(300,300);
      check('9: 音声ブロック解除のクリックで音声が再開される',await H.waitText(page,'#audioWarn','t===""',6000));
      await page.waitForTimeout(400);
      check('9: そのクリックでは画面キューが進まない（音声再開専用）',(await curName(page))===cA,await curName(page));
      check('ページエラーが無い',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
    }

    /* ---------- 2・7: 保存失敗の通知と巻き戻し ---------- */
    head('2・7: 保存失敗を通知し、中途半端なデータ・孤児を残さない');
    {
      const {ctx,page,st}=await prep(base,'保存失敗班',[FILES.png1]);
      st.ignoreConsole=/保存に失敗|追加に失敗/;
      await page.fill('#list-s .item:nth-child(1) input','新しい名前');
      // 名前変更の保存失敗（7）
      await page.evaluate(()=>{const o=IDBObjectStore.prototype.put;window.__o=o;IDBObjectStore.prototype.put=function(v){if(this.name==='projects')throw new DOMException('注入: 容量超過','QuotaExceededError');return o.apply(this,arguments)}});
      await page.dispatchEvent('#list-s .item:nth-child(1) input','change');
      check('7: キュー名の保存に失敗したら、その場で通知される（容量不足の理由つき）',await H.waitText(page,'#toasts','/保存に失敗/.test(t)&&/容量/.test(t)',5000),await H.toastText(page));
      await page.waitForTimeout(400);
      check('7: 失敗後、入力欄・表示は保存済みの名前に戻る（画面とDBが一致）',(await page.evaluate(()=>document.querySelector('#list-s .item input').value))===H.M.pngName);
      await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__o});
      check('7: DBの名前は変更されていない',(await readProjects(page))[0].cues[0].name===H.M.pngName);
      // ファイル追加の途中失敗（2）: 2件目のファイル保存で失敗
      const before=await H.dumpDB(page);
      await page.evaluate(()=>{const o=IDBObjectStore.prototype.put;window.__o=o;let n=0;IDBObjectStore.prototype.put=function(v){if(this.name==='files'&&v&&v.added&&++n===2)throw new DOMException('注入','QuotaExceededError');return o.apply(this,arguments)}});
      await H.addFiles(page,[FILES.png2,FILES.wav,{name:'x.txt',mimeType:'text/plain',buffer:Buffer.from('x')}]);
      await page.waitForSelector('#mdl');
      const t=await H.dlgText(page);
      check('2: 追加の途中失敗: 成功した件数と失敗したファイル名・理由が明示される',/追加できたファイル: 1件/.test(t)&&t.includes('追加できなかった')&&t.includes('wav')&&/容量/.test(t)&&t.includes('スキップ'),t.slice(0,300));
      await H.closeDlg(page);
      await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__o});
      const mid=await H.dumpDB(page);
      const pm=mid.projects[0];
      check('2: 成功分はキューとファイルが揃って保存され、参照切れ・孤児が無い',pm.cues.length===2&&mid.files.length===2&&[...pm.cues,...pm.audioCues].filter(c=>c.fileId).every(c=>mid.files.some(f=>f.id===c.fileId))&&mid.files.every(f=>[...pm.cues,...pm.audioCues].some(c=>c.fileId===f.id)));
      // プロジェクト記録の保存失敗 → 追加したファイルも残さない
      await page.evaluate(()=>{const o=IDBObjectStore.prototype.put;window.__o=o;IDBObjectStore.prototype.put=function(v){if(this.name==='projects')throw new DOMException('注入','QuotaExceededError');return o.apply(this,arguments)}});
      await H.addFiles(page,[FILES.wav]);
      await page.waitForSelector('#mdl');
      check('2: キュー情報の保存に失敗したら、追加は取り消されたと明示される',(await H.dlgText(page)).includes('キュー情報を保存できませんでした'));
      await H.closeDlg(page);await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__o});
      const aft=await H.dumpDB(page);
      check('2: 取り消し後、キュー・ファイルとも元のまま（孤児ファイルを残さない）',aft.files.length===2&&aft.projects[0].cues.length===2&&(await H.itemCount(page,'s'))===2&&(await H.itemCount(page,'a'))===0);
      // 並べ替え・特殊キューの保存失敗
      await page.evaluate(()=>{const o=IDBObjectStore.prototype.put;window.__o=o;IDBObjectStore.prototype.put=function(v){if(this.name==='projects')throw new DOMException('注入','QuotaExceededError');return o.apply(this,arguments)}});
      await page.click('[data-sp=black]');
      check('2: 特殊キューの追加に失敗しても通知され、画面は保存済みの状態に戻る',await H.waitText(page,'#toasts','/保存に失敗/.test(t)',5000)&&await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===2,null,{timeout:4000}).then(()=>true).catch(()=>false));
      await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__o});
      // 名前変更（プロジェクト）・ホームでの名前変更の失敗
      await page.evaluate(()=>{const o=IDBObjectStore.prototype.put;window.__o=o;IDBObjectStore.prototype.put=function(v){if(this.name==='projects')throw new DOMException('注入','QuotaExceededError');return o.apply(this,arguments)}});
      await page.evaluate(()=>{const t=document.getElementById('toasts');if(t)t.innerHTML=''}); // 前の手順の通知（20秒残る）を消して、この手順の通知だけを待つ
      st.promptText='改名後の班';await page.click('#projRen');
      check('7: プロジェクト名の変更に失敗したら通知され、元の名前に戻る',await H.waitText(page,'#toasts','/保存に失敗/.test(t)',5000)&&await page.waitForFunction(()=>document.getElementById('projSel').selectedOptions[0].textContent==='保存失敗班',null,{timeout:4000}).then(()=>true).catch(()=>false));
      await H.goHome(page);
      await page.evaluate(()=>{const t=document.getElementById('toasts');if(t)t.innerHTML=''});
      await page.click('.pcard .ren');
      check('7: ホームでの名前変更の保存失敗もその場で通知され、元の名前のまま',await H.waitText(page,'#toasts','/名前を変更できませんでした/.test(t)',5000)&&(await H.text(page,'.pcard .pn'))==='保存失敗班');
      await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__o});
      check('ページエラーが無い',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
    }

    /* ---------- 3・23・5・4: 壊れたレコードの隔離／IDB不可／孤児掃除／persist ---------- */
    head('3・4・5・23: 壊れたレコードの隔離・永続化要求・孤児ファイルの掃除・IndexedDBが使えない環境');
    {
      const prof=H.tmpProfile();profiles.push(prof);
      const ctx=await H.launch(prof);
      await ctx.addInitScript(()=>{window.__persist=0;if(navigator.storage){const o=navigator.storage.persist;navigator.storage.persist=function(){window.__persist++;return o?o.apply(this,arguments):Promise.resolve(false)}}});
      const page=await ctx.newPage();const st={};H.wire(page,st);
      const png=H.b64(FILES.png1),old=Date.now()-3600*1000,fresh=Date.now()-1000;
      await H.seedRaw(page,base,{
        projects:[
          {id:'good',name:'正常な班',cues:[{id:'c1',fileId:'fGood',name:'正常キュー',kind:'image'}],audioCues:[]},
          {id:'bad1',name:'壊れた班1',cues:'これは配列ではない',audioCues:[]},
          {id:'bad2',name:'壊れた班2',cues:[{id:'x',name:5,kind:'image',fileId:'fBad2'}],audioCues:[]},
          {id:'bad3',name:'壊れた班3',cues:null},
          {id:'bad4',name:'壊れた班4',cues:[{id:'k'}],audioCues:[]},
          {id:'encP',name:'旧パスワード班',enc:{v:1,iter:600000,salt:new Uint8Array(16),iv:new Uint8Array(12),ct:new Uint8Array(40)}},
        ],
        files:[
          {id:'fGood',projectId:'good',kind:'image',name:'good.png',type:'image/png',b64:png},
          {id:'fOrphan',projectId:'good',kind:'image',name:'orphan.png',type:'image/png',b64:png},
          {id:'fOrphan2',projectId:'gone',kind:'image',name:'orphan2.png',type:'image/png',b64:png},
          {id:'fFresh',projectId:'gone',kind:'image',name:'fresh.png',type:'image/png',b64:png,added:fresh},
          {id:'fBad2',projectId:'bad2',kind:'image',name:'bad2.png',type:'image/png',b64:png},
          {id:'fEnc',projectId:'encP',kind:'image',name:'enc.bin',type:'',b64:png,enc:1},
        ]});
      await page.goto(H.appUrl(base));
      await page.waitForSelector('#pgrid .pcard',{timeout:15000});
      await page.waitForTimeout(800);
      check('3: 壊れたプロジェクトレコードがあってもアプリが起動し、一覧が表示される',(await page.$$('.pcard')).length===6);
      const cards=await page.evaluate(()=>[...document.querySelectorAll('.pcard')].map(c=>({n:c.querySelector('.pn').textContent,m:c.querySelector('.pm').textContent,bad:c.classList.contains('bad'),del:!!c.querySelector('.del'),ren:!!c.querySelector('.ren')})));
      check('3: 壊れたものは一覧でエラー表示され、削除ボタンがある（開く・名前変更は出ない）',cards.filter(c=>c.bad).length===4&&cards.filter(c=>c.bad).every(c=>/壊れている/.test(c.m)&&c.del&&!c.ren),JSON.stringify(cards));
      check('3: 他のプロジェクトは通常どおり表示される（正常な班は件数つき）',cards.some(c=>c.n==='正常な班'&&/画面キュー 1件/.test(c.m)));
      await H.openCard(page,'正常な班');await H.waitProjectOpen(page);
      check('3: 正常なプロジェクトは通常どおり開ける',(await H.itemCount(page,'s'))===1);
      check('3: ヘッダーのプロジェクト一覧には壊れたもの・未変換のものは出ない',(await page.evaluate(()=>document.getElementById('projSel').options.length))===1);
      await H.goHome(page);
      const dump=await H.dumpDB(page);
      check('5: 起動時、どのプロジェクトからも参照されていない孤児ファイルが掃除される',!dump.files.some(f=>f.id==='fOrphan'||f.id==='fOrphan2'),dump.files.map(f=>f.id).join());
      check('5: 参照されているファイル・直近に追加されたファイル・壊れた/未変換プロジェクトのファイルは消えない',['fGood','fFresh','fBad2','fEnc'].every(id=>dump.files.some(f=>f.id===id)),dump.files.map(f=>f.id).join());
      check('4: 起動時に navigator.storage.persist() でデータ永続化を要求している',(await page.evaluate(()=>window.__persist))>=1||(await page.evaluate(()=>!navigator.storage||!navigator.storage.persist)));
      // 壊れたレコードを削除（ファイルも消える）
      await page.evaluate(()=>{[...document.querySelectorAll('.pcard.bad')].find(c=>c.querySelector('.pn').textContent.includes('壊れた班2')).querySelector('.del').click()});
      await page.waitForFunction(()=>document.querySelectorAll('.pcard').length===5);
      const d2=await H.dumpDB(page);
      check('3: 壊れたプロジェクトを一覧から削除でき、そのファイルも消える',!d2.projects.some(p=>p.id==='bad2')&&!d2.files.some(f=>f.id==='fBad2')&&d2.projects.length===5);
      check('3: 削除しても他のプロジェクト・ファイルに影響しない',d2.projects.some(p=>p.id==='good')&&d2.files.some(f=>f.id==='fGood')&&d2.files.some(f=>f.id==='fEnc'));
      check('ページエラーが無い',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
      // 5: 削除の順序（記録を先に更新 → ファイル削除が失敗・中断しても見えるデータは壊れない）
      const s2=await prep(base,'削除順序班',[FILES.png1,FILES.png2]);
      s2.st.ignoreConsole=/ファイルの削除に失敗/;
      await s2.page.evaluate(()=>{const o=IDBObjectStore.prototype.delete;window.__d=o;IDBObjectStore.prototype.delete=function(k){if(this.name==='files')throw new Error('注入: 中断');return o.apply(this,arguments)}});
      await s2.page.click('#list-s .item:nth-child(1) .danger');
      await s2.page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===1);
      await s2.page.waitForTimeout(300);
      const dd=await H.dumpDB(s2.page);
      check('5: ファイル削除が中断しても、プロジェクト記録は先に更新済みで参照切れにならない（孤児ファイルだけが残る）',dd.projects[0].cues.length===1&&dd.files.length===2&&dd.projects[0].cues.every(c=>dd.files.some(f=>f.id===c.fileId)));
      await s2.page.evaluate(()=>{IDBObjectStore.prototype.delete=window.__d});
      await s2.page.evaluate(async()=>{const db=await new Promise(r=>{const q=indexedDB.open('stage-cue-player');q.onsuccess=()=>r(q.result)});const fs=await new Promise(r=>{const q=db.transaction('files').objectStore('files').getAll();q.onsuccess=()=>r(q.result)});await new Promise(r=>{const t=db.transaction('files','readwrite');fs.forEach(f=>{f.added=Date.now()-3600000;t.objectStore('files').put(f)});t.oncomplete=r});db.close()});
      await H.goHome(s2.page);await s2.page.reload();await s2.page.waitForSelector('#pgrid .pcard');await s2.page.waitForTimeout(500);
      check('5: 次回起動時に、残った孤児ファイルが掃除される',(await H.dumpDB(s2.page)).files.length===1);
      await s2.ctx.close();
      // 23: IndexedDB が使えない環境
      const s3=await session(base,{ignoreConsole:/DBを開けません/,init:()=>{Object.defineProperty(window,'indexedDB',{value:undefined,configurable:true})}});
      s3.st.ignoreConsole=/DBを開けません/;
      await s3.page.waitForSelector('#homeErr:not([hidden])');
      const he=await H.text(s3.page,'#homeErr');
      check('23: IndexedDBが開けない環境では、空のホームで行き止まりにせず読み込み失敗を表示する',/読み込みに失敗/.test(he)&&!!(await s3.page.$('#reloadBtn')),he.slice(0,100));
      check('23: その状態では「新しい班」「取り込み」が出ず、「プロジェクトがありません」とも表示しない',!(await s3.page.$('.pnew'))&&await s3.page.evaluate(()=>document.getElementById('impBtn').disabled&&document.getElementById('homeEmpty').hidden));
      check('23: ページエラーが無い（クラッシュしない）',s3.st.errors.length===0,s3.st.errors.join(' | '));
      await s3.ctx.close();
    }

    /* ---------- 6: 複数タブ ---------- */
    head('6: 複数タブ（データ上書き・通信の干渉を防ぐ）');
    {
      const {ctx,page:T1,st:s1}=await prep(base,'複数タブ班',[FILES.png1,FILES.png2]);
      const T2=await ctx.newPage();const s2={};H.wire(T2,s2);
      await T2.goto(H.appUrl(base));await T2.waitForSelector('#pgrid .pcard');
      await H.openProject(T2,s2,'複数タブ班');
      check('6: 同じプロジェクトを別タブでも開くと、両方のタブに警告が出る',await H.waitText(T1,'#outWarn','/別のタブでも開かれています/.test(t)',5000)&&await H.waitText(T2,'#outWarn','/別のタブでも開かれています/.test(t)',5000));
      await T1.fill('#list-s .item:nth-child(1) input','タブ1で変更');await T1.dispatchEvent('#list-s .item:nth-child(1) input','change');
      check('6: 一方のタブでの変更が、もう一方のタブに自動で反映される（古いデータで上書きしない）',await T2.waitForFunction(()=>document.querySelector('#list-s .item input').value==='タブ1で変更',null,{timeout:6000}).then(()=>true).catch(()=>false));
      await T2.click('[data-sp=white]');
      check('6: 反映後に別タブで追加した内容も、先の変更を失わず両方残る',await T1.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===3&&document.querySelector('#list-s .item input').value==='タブ1で変更',null,{timeout:6000}).then(()=>true).catch(()=>false)&&(await readProjects(T1))[0].cues[0].name==='タブ1で変更'&&(await readProjects(T1))[0].cues.length===3);
      // 通信路の分離
      const o1=await H.openOutput(ctx,T1);
      const ch1=new URL(o1.url()).searchParams.get('ch');
      const o2=await H.openOutput(ctx,T2);
      const ch2=new URL(o2.url()).searchParams.get('ch');
      check('6: 出力画面の通信路が操作タブごとに別（固定名ではない）',ch1&&ch2&&ch1!==ch2&&ch1.startsWith('scp-'),`${ch1} / ${ch2}`);
      await T1.click('#startBtn');await T2.click('#startBtn');
      const a1=await curName(T1),a2=await curName(T2);
      await o1.mouse.click(300,300);await T1.waitForFunction(b=>document.getElementById('curName').textContent!==b,a1,{timeout:5000});
      await T2.waitForTimeout(500);
      check('6: 出力画面1のクリックは操作タブ1だけを進め、タブ2は干渉されない',(await curName(T2))===a2,`${await curName(T1)} / ${await curName(T2)}`);
      check('ページエラーが無い',s1.errors.length===0&&s2.errors.length===0,[...s1.errors,...s2.errors].join(' | '));
      await ctx.close();
    }

    /* ---------- 8・27: 出力画面の再同期・ファイル取得失敗 ---------- */
    head('8・27: 出力画面の再同期（DB準備前・取得失敗）とファイル取得失敗の通知');
    {
      const {ctx,page,st}=await prep(base,'再同期班',[FILES.png1,FILES.png2]);
      // 出力画面のDBを、最初の1.2秒間だけ使えなくする（DB準備前に再同期が届く状況）
      await ctx.addInitScript(()=>{const t0=performance.now();const o=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(){if(/output=1/.test(location.search)&&performance.now()-t0<(window.__dbDelay||1200))throw new Error('注入: DB準備前');return o.apply(this,arguments)}}); // 出力画面（ポップアップ）だけ。ポップアップは最初の about:blank に仕込んだ処理が引き継がれる
      await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)'); // 先にキューを表示した状態にしておく
      const popup=await H.openOutput(ctx,page);
      check('8: 出力画面を開いた直後（DB準備前）に届いた再同期でも、リトライで画像が表示される（真っ黒のままにならない）',await popup.waitForFunction(()=>{const i=document.querySelector('#layer img');return i&&i.complete&&i.naturalWidth>0&&getComputedStyle(document.getElementById('layer')).opacity==='1'},null,{timeout:12000}).then(()=>true).catch(()=>false));
      // 取得に長く失敗 → 通知 → ハートビートで再送して復旧
      await popup.evaluate(()=>{window.__dbDelay=1e9;window.__t=performance.now()});
      await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(1)');
      check('27: 出力画面でファイルを取得できないとき、操作画面へ通知される',await H.waitText(page,'#outWarn','/出力画面でファイルを取得できません/.test(t)',15000),await warnText(page));
      await popup.evaluate(()=>{window.__dbDelay=0});
      check('8: 取得が回復すると、ハートビートの再同期で出力画面が正しい画像になる',await popup.waitForFunction(()=>{const i=document.querySelector('#layer img');return i&&i.complete&&i.naturalWidth>0},null,{timeout:12000}).then(()=>true).catch(()=>false));
      check('27: 回復すると警告が消える',await H.waitText(page,'#outWarn','!/取得できません/.test(t)',12000),await warnText(page));
      // 本当にファイルが無い場合
      await page.evaluate(async()=>{const db=await new Promise(r=>{const q=indexedDB.open('stage-cue-player');q.onsuccess=()=>r(q.result)});
        const ps=await new Promise(r=>{const q=db.transaction('projects').objectStore('projects').getAll();q.onsuccess=()=>r(q.result)});
        await new Promise(r=>{const t=db.transaction('files','readwrite');t.objectStore('files').delete(ps[0].cues[1].fileId);t.oncomplete=r});db.close()});
      await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');await page.waitForTimeout(500);
      await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(1)');
      check('27: ファイルが本当に無い場合も、操作画面へ通知される',await H.waitText(page,'#outWarn','/取得できません/.test(t)',15000));
      check('ページエラーが無い',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
    }

    /* ---------- 10・28・26: 出力画面を閉じた直後の音声・バックグラウンド判定・ポップアップブロック ---------- */
    head('10・26・28: 出力画面を閉じた直後の音声フォールバック・ポップアップブロック・裏タブの接続判定');
    {
      const {ctx,page,st}=await prep(base,'接続班',[FILES.png1,af(longAudio)]);
      const popup=await H.openOutput(ctx,page);
      await popup.close();
      await page.waitForTimeout(200);
      check('10: 出力画面を閉じたら（約6秒待たず）すぐ「未接続」になる',(await H.text(page,'#status')).includes('未接続'),await H.text(page,'#status'));
      await page.evaluate(()=>{window.__plays.length=0});
      await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
      check('10: 閉じた直後でも音声はこの端末で再生され、再生を開始している',await page.waitForFunction(()=>window.__plays.some(p=>p.tag==='AUDIO'&&!p.muted),null,{timeout:4000}).then(()=>true).catch(()=>false)&&(await H.text(page,'#aCurLbl')).includes('再生中'));
      await page.keyboard.press('s');
      // 出力画面が開いているのに音声開始通知が来ない → ローカルへフォールバック
      const p2=await H.openOutput(ctx,page);
      await p2.evaluate(()=>{const o=bc.onmessage;bc.onmessage=e=>{if(e.data.type==='audio'||e.data.type==='audioStop')return;o(e)}});
      await page.evaluate(()=>{window.__plays.length=0});
      await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
      check('10: 出力画面が開始通知を返さないときは、約2.5秒でこの端末の再生へフォールバックする',await page.waitForFunction(()=>window.__plays.some(p=>p.tag==='AUDIO'&&!p.muted),null,{timeout:6000}).then(()=>true).catch(()=>false));
      await page.keyboard.press('s');
      // 28: 裏タブでは判定を緩め、表に戻ったら再判定
      await p2.evaluate(()=>{bc.onmessage=null}); // 以後 ack が来ない
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true})});
      await page.waitForTimeout(8500);
      check('28: タブが裏にある間は（タイマー間引きを見込んで）ack が古くても「接続中」のまま誤判定しない',(await H.text(page,'#status')).includes('接続中'),await H.text(page,'#status'));
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))});
      await page.waitForTimeout(250);
      const justAfter=await H.text(page,'#status');
      check('28: 表に戻った直後は確認の ack が届くまで猶予があり、すぐには「未接続」にしない',justAfter.includes('接続中'),justAfter);
      await page.waitForTimeout(3500);
      check('28: 猶予後も ack が無ければ、表にいるときの基準で「未接続」と判定する',(await H.text(page,'#status')).includes('未接続'),await H.text(page,'#status'));
      // 26: ポップアップブロック
      await page.evaluate(()=>{window.open=()=>null});
      await page.click('#openOut');
      check('26: ポップアップがブロックされたら、その旨と対処（許可方法・ステージ表示）を表示する',await H.waitText(page,'#outWarn','/ブロックされています/.test(t)&&/許可/.test(t)&&/ステージ表示/.test(t)',3000)&&/ポップアップ/.test(await H.toastText(page)));
      check('ページエラーが無い',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
    }

    /* ---------- 11・19・21・22・24・25 ---------- */
    head('11・19・21・22・24・25: 暗転中の次へ/前へ・暗転トグル・空の名前・再描画・Space・画面キュー削除時の音声');
    {
      const {ctx,page,st}=await prep(base,'操作班',[FILES.png1,FILES.png2,af(longAudio)]);
      const popup=await H.openOutput(ctx,page);
      await startLive(page);
      await page.click('#go');await page.click('#go');
      const second=await curName(page);
      await page.keyboard.press('b');
      check('11: 暗転する',(await curName(page))==='（暗転）');
      await page.keyboard.press('ArrowLeft');await page.waitForTimeout(250);
      check('11: 暗転中に「前へ」を押すと、暗転を保ったままキューだけ戻る（出力は黒のまま）',(await curName(page))==='（暗転）'&&(await H.text(page,'#nextName'))===second&&(await H.text(page,'#prevName'))==='（なし）',await H.text(page,'#nextName'));
      await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
      check('11: 暗転中に「次へ」を押すと、暗転を保ったままキューが進む',(await curName(page))==='（暗転）'&&(await H.text(page,'#prevName'))===H.M.pngName,await H.text(page,'#prevName'));
      check('11: 暗転中の前の画像・動画は、前のキューのまま（現在キューと同じにならない）',(await H.text(page,'#prevName'))!==second);
      await page.keyboard.press('b');
      await page.waitForFunction(()=>document.getElementById('curName').textContent!=='（暗転）');
      check('11: Bで暗転を解除すると、暗転中に進んだ先のキューが映る',(await curName(page))===second,await curName(page));
      check('11: 解除後は通常どおり前後へ進める',await (async()=>{await page.keyboard.press('ArrowLeft');await page.waitForTimeout(150);return (await curName(page))===H.M.pngName})());
      await page.click('#endBtn');
      // 25: 表示中の画面キューを削除しても音声は止まらない
      await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
      await page.click('#goA');
      await page.waitForFunction(()=>document.getElementById('aCurLbl').textContent.includes('再生中'));
      await popup.waitForFunction(()=>!!document.querySelector('#layer img'),null,{timeout:6000}).catch(()=>{});
      await page.click('#list-s .item:nth-child(1) .danger');
      await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===1);
      await page.waitForTimeout(500);
      check('25: 表示中の画面キューを削除すると、画面だけ黒くなる（出力画面の映像が消える）',(await curName(page))==='—'&&await popup.waitForFunction(()=>!document.querySelector('#layer img'),null,{timeout:4000}).then(()=>true).catch(()=>false));
      check('25: 再生中の音声は止まらない（再生中表示のまま・一時停止ボタンが有効）',(await H.text(page,'#aCurLbl')).includes('再生中')&&await page.evaluate(()=>!document.getElementById('aToggle').disabled));
      await page.keyboard.press('s');
      await H.goHome(page);
      // 19: 表示するキューが無い状態で暗転トグル
      await H.newProject(page,st,'空の班');await H.openProject(page,st,'空の班');
      const lab0=await H.text(page,'#black');
      await page.click('#black');
      check('19: 表示するキューが無いとき、暗転トグルを押しても状態表示が食い違わない（開始前の表示のまま）',(await H.text(page,'#black'))===lab0&&(await curName(page))==='—'&&await page.evaluate(()=>!document.getElementById('black').classList.contains('on')&&document.getElementById('black').classList.contains('idle')),`${lab0} → ${await H.text(page,'#black')} / ${await curName(page)}`);
      await H.goHome(page);await H.openProject(page,st,'操作班');
      // 21: 空の名前
      const nm21=await page.evaluate(()=>document.querySelector('#list-s .item input').value);
      await page.fill('#list-s .item:nth-child(1) input','');await page.dispatchEvent('#list-s .item:nth-child(1) input','change');
      await page.waitForTimeout(200);
      check('21: キュー名を空にして確定したら、入力欄に旧名が戻る（表示と保存内容が一致）',(await page.evaluate(()=>document.querySelector('#list-s .item input').value))===nm21&&(await readProjects(page)).find(p=>p.name==='操作班').cues[0].name===nm21);
      check('21: 空白だけの名前も確定されない',await (async()=>{const before=await page.evaluate(()=>document.querySelector('#list-s .item input').value);await page.fill('#list-s .item:nth-child(1) input','   ');await page.dispatchEvent('#list-s .item:nth-child(1) input','change');await page.waitForTimeout(150);return (await page.evaluate(()=>document.querySelector('#list-s .item input').value))===before})());
      // 22: 連続操作で古い描画が勝たない
      await H.addFiles(page,[{name:'c3.png',mimeType:'image/png',buffer:FILES.png1.buffer},{name:'c4.png',mimeType:'image/png',buffer:FILES.png2.buffer},{name:'c5.png',mimeType:'image/png',buffer:FILES.png1.buffer}]);
      await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===4);
      await page.evaluate(()=>{ // 待たずに連打（描画が重なる）
        const clicks=[['#list-s .item:nth-child(1) .ops button:nth-of-type(3)'],['#list-s .item:nth-child(2) .ops button:nth-of-type(3)'],['#list-s .item:nth-child(3) .ops button:nth-of-type(3)'],['#list-s .item:nth-child(1) .ops button:nth-of-type(3)']];
        for(const [s] of clicks){const b=document.querySelector(s);if(b&&!b.disabled)b.click()}
      });
      await page.waitForTimeout(1500);
      const domOrder=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value));
      const dbOrder=(await readProjects(page)).find(p=>p.name==='操作班').cues.map(c=>c.name);
      check('22: 連続操作しても、画面の並びが最終的な保存内容と一致する（古い描画が勝たない）',JSON.stringify(domOrder)===JSON.stringify(dbOrder)&&(await H.itemCount(page,'s'))===4,JSON.stringify([domOrder,dbOrder]));
      check('22: 番号・リストが重複描画されていない',await page.evaluate(()=>[...document.querySelectorAll('#list-s .item .no')].map(e=>e.textContent).join()==='1,2,3,4'));
      // 24: Space
      const sp=await page.evaluate(()=>{const e=new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true,cancelable:true});document.body.dispatchEvent(e);return e.defaultPrevented});
      const spIn=await page.evaluate(()=>{const e=new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true,cancelable:true});document.querySelector('#list-s .item input').dispatchEvent(e);return e.defaultPrevented});
      check('24: プロジェクト表示中は Space の既定動作（スクロール）が抑止される（ボタン外でも）',sp===true);
      check('24: ただし入力欄の中ではスペースを入力できる',spIn===false);
      await H.goHome(page);
      check('24: ホーム画面では Space を妨げない',await page.evaluate(()=>{const e=new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true,cancelable:true});document.body.dispatchEvent(e);return !e.defaultPrevented}));
      check('ページエラーが無い',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
    }

    /* ---------- 12・20: 動画の再生開始タイミング／ローカル音声 ---------- */
    head('12・20: ステージ/プレビューの動画はフェード完了（要素の差し替え）後に再生開始・ローカル音声の失敗表示');
    {
      const {ctx,page,st}=await prep(base,'動画班',[FILES.png1,vf(video),vf(video2),af(longAudio)]);
      await page.selectOption('#fadeSel','1');
      const vIdx=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item .badge')].map((b,i)=>b.textContent==='動画'?i+1:0).filter(Boolean));
      await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');await page.waitForTimeout(1400);
      await page.evaluate(()=>{window.__plays.length=0});
      await page.click(`#list-s .item:nth-child(${vIdx[0]}) .ops button:nth-of-type(1)`);
      await page.waitForTimeout(250);
      const early=await page.evaluate(()=>({pv:!!document.querySelector('#pvLayer video'),img:!!document.querySelector('#pvLayer img'),unmutedVideo:window.__plays.filter(p=>p.tag==='VIDEO'&&!p.muted).length}));
      check('12: プレビュー: フェードアウト中は旧画像が残り、動画はまだ表示されない',early.img&&!early.pv,JSON.stringify(early));
      check('12: プレビュー: フェード完了前に音あり再生が始まっていない（音の先行なし）',early.unmutedVideo===0,JSON.stringify(early));
      await page.waitForTimeout(1500);
      const late=await page.evaluate(()=>({pv:!!document.querySelector('#pvLayer video'),plays:window.__plays.filter(p=>p.tag==='VIDEO').map(p=>[p.muted,p.connected])}));
      check('12: プレビュー: 要素の差し替え後に動画が表示され再生される',late.pv&&late.plays.some(([m,c])=>c),JSON.stringify(late));
      // ステージ表示（音あり）
      await page.click('#stageBtn');await page.waitForTimeout(300);
      await page.evaluate(()=>{window.__plays.length=0});
      await page.click('#stage',{position:{x:1100,y:400}}); // 右半分=次へ（動画B）
      await page.waitForTimeout(250);
      const st1=await page.evaluate(()=>({unmutedDetached:window.__plays.filter(p=>p.tag==='VIDEO'&&!p.muted&&!p.connected).length,vid:!!document.querySelector('#stLayer video')}));
      check('12: ステージ表示: フェード完了前（要素差し替え前）に、新しい動画の音ありの再生が始まらない（音が旧映像に重ならない）',st1.unmutedDetached===0,JSON.stringify(st1));
      await page.waitForTimeout(1500);
      check('12: ステージ表示: 差し替え後に動画が再生される（音あり）',await page.evaluate(()=>{const v=document.querySelector('#stLayer video');return v&&!v.paused&&!v.muted&&v.currentTime>=0}));
      check('12: ステージ表示: 旧動画と重ならない（動画要素は常に1つ）',await page.evaluate(()=>document.querySelectorAll('#stLayer video').length===1));
      // 20: ローカル音声の失敗
      await page.evaluate(()=>{const op=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(this.tagName==='AUDIO')return Promise.reject(new DOMException('b','NotAllowedError'));return op.apply(this,arguments)}});
      await page.click('#stA');
      check('20: ローカル音声が実際に始まらなかったら「再生中」表示を戻す（警告つき）',await H.waitText(page,'#audioWarn','/再生できませんでした/.test(t)',5000)&&!(await H.text(page,'#aCurLbl')).includes('再生中')&&await page.evaluate(()=>document.getElementById('aToggle').disabled&&document.getElementById('aToggle').disabled));
      await page.keyboard.press('Escape');
      check('ページエラーが無い',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
    }
    {
      const {ctx,page,st}=await prep(base,'音声班',[FILES.png1,af(longAudio)],{failAudio:true});
      await page.evaluate(()=>{window.__failOff=true});
      await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
      check('20: 出力画面が無いとき、音声はこの端末で再生される（サムネイル用URLの有無に依存しない）',await page.waitForFunction(()=>window.__plays.some(p=>p.tag==='AUDIO'&&!p.muted),null,{timeout:5000}).then(()=>true).catch(()=>false)&&(await H.text(page,'#aCurLbl')).includes('再生中'));
      await ctx.close();
    }

    /* ---------- 13・18: レイアウト・タップ対象 ---------- */
    head('13・18: ヘッダーが2行になる幅でも下部が切れない（ページ全体でスクロール）・タップ対象は44px以上');
    {
      const {ctx,page,st}=await prep(base,'レイアウト班',[FILES.png1,FILES.png2,FILES.wav]);
      for(const w of [901,1000,1100,1250,1400]){
        await page.setViewportSize({width:w,height:700});await page.waitForTimeout(250);
        const r=await page.evaluate(()=>{const m=document.querySelector('main').getBoundingClientRect(),h=document.querySelector('header').getBoundingClientRect(),de=document.documentElement;return {mainBottom:Math.round(m.bottom+scrollY),headerH:Math.round(h.height),vh:innerHeight,scroll:de.scrollHeight,docW:de.scrollWidth,cw:de.clientWidth}});
        // 縦はページ全体でスクロールする（枠内スクロールは作らない）。main の下端まで届き（切れない）、横にははみ出さない
        check(`13: 幅${w}px（ヘッダー高さ${r.headerH}px）でも main の下端までページ全体のスクロールで届き、横にはみ出さない`,r.scroll>=r.mainBottom-1&&r.docW<=r.cw,JSON.stringify(r));
      }
      await page.setViewportSize({width:1000,height:700});await page.click('#startBtn');await page.waitForTimeout(300);
      const lv=await page.evaluate(()=>({b:Math.round(document.querySelector('main').getBoundingClientRect().bottom+scrollY),scroll:document.documentElement.scrollHeight,docW:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth}));
      check('13: 本番モード（赤いバーあり）でも main の下端まで届き、横にはみ出さない',lv.scroll>=lv.b-1&&lv.docW<=lv.cw,JSON.stringify(lv));
      await page.click('#endBtn');
      const small=await page.evaluate(()=>{const q=s=>[...document.querySelectorAll(s)].map(e=>{const r=e.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]});return {ops:q('.ops button'),add:q('.drop button'),inp:q('.meta input')}});
      const ok=a=>a.length>0&&a.every(([w,h])=>w>=44&&h>=44);
      check('18: PC表示でも キューの上下・ジャンプ・削除ボタン（幅・高さ）／ファイル追加ボタン／名前入力欄が44px以上',ok(small.ops)&&ok(small.add)&&small.inp.every(([w,h])=>h>=44),JSON.stringify(small));
      await ctx.close();
      const m=await prep(base,'スマホ班2',[FILES.png1,FILES.wav],{viewport:{width:390,height:844},touch:true,mobile:true});
      const sm=await m.page.evaluate(()=>{const q=s=>[...document.querySelectorAll(s)].map(e=>{const r=e.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]});return {ops:q('.ops button'),add:q('.drop button'),inp:q('.meta input'),hdr:q('header button,header select').filter(([w,h])=>w>0&&h>0)}});
      check('18: スマホ幅でも 上下ボタン幅・追加ボタン・入力欄・ヘッダー操作がすべて44px以上',ok(sm.ops)&&ok(sm.add)&&sm.inp.every(([w,h])=>h>=44)&&sm.hdr.every(([w,h])=>h>=44),JSON.stringify(sm));
      // タッチ端末では本番再生の操作が出ず、本番モード・ステージ表示に入れない
      const vis=await m.page.evaluate(()=>['openOut','stageBtn','startBtn'].map(i=>getComputedStyle(document.getElementById(i)).display));
      check('スマホ: 「出力画面を開く」「ステージ表示」「スタート」が表示されない',vis.every(d=>d==='none'),JSON.stringify(vis));
      await m.page.evaluate(()=>{document.getElementById('startBtn').click();document.getElementById('stageBtn').click()});
      await m.page.waitForTimeout(300);
      const liveSt=await m.page.evaluate(()=>({live:document.body.classList.contains('live'),stage:document.body.classList.contains('stage')}));
      check('スマホ: 本番モード・ステージ表示に入れない',!liveSt.live&&!liveSt.stage,JSON.stringify(liveSt));
      check('スマホ: キュー一覧とプレビュー操作は残っている',await m.page.evaluate(()=>document.querySelectorAll('#list-s .item').length>0&&!!document.getElementById('exportBtn')));
      await m.ctx.close();
    }

    /* ---------- 15・29: プロジェクト削除の統一・名前の空白 ---------- */
    head('15・29: 削除はどちらの入口でも0件まで／空白だけのプロジェクト名は禁止');
    {
      const {ctx,page,st}=await prep(base,'削除班1',[FILES.png1]);
      st.promptText='   ';
      await H.goHome(page);
      await page.click('.pnew');
      await page.waitForFunction(()=>{const e=document.querySelector('#mdl .err');return e&&/空/.test(e.textContent)},null,{timeout:5000}).catch(()=>{});
      check('29: 空白だけのプロジェクト名では作成されず、ダイアログは開いたまま理由が表示される（開き直し不要）',(await page.$$('.pcard')).length===1&&!!(await page.$('#mdl'))&&/空/.test(await page.evaluate(()=>document.querySelector('#mdl .err').textContent)));
      await H.closeDlg(page);
      st.promptText='　　';await page.click('.pcard .ren');
      await page.waitForFunction(()=>{const e=document.querySelector('#mdl .err');return e&&/空/.test(e.textContent)},null,{timeout:5000}).catch(()=>{});
      check('29: 空白だけへの名前変更も拒否される（全角空白も）',(await H.text(page,'.pcard .pn'))==='削除班1'&&!!(await page.$('#mdl')));
      await H.closeDlg(page);
      st.promptText='  前後空白あり  ';await page.click('.pnew');await page.waitForTimeout(400);
      check('29: 前後の空白は取り除いて保存される',await page.evaluate(()=>[...document.querySelectorAll('.pcard .pn')].some(e=>e.textContent==='前後空白あり')));
      // ホームから1件ずつ削除して0件へ
      st.confirmAnswer=true;
      await page.click('.pcard .del');await page.waitForFunction(()=>document.querySelectorAll('.pcard').length===1);
      await page.click('.pcard .del');await page.waitForFunction(()=>document.querySelectorAll('.pcard').length===0);
      check('15: ホームの削除は最後の1件も削除できる（0件になり「プロジェクトがありません」が出る）',!(await page.evaluate(()=>document.getElementById('homeEmpty').hidden)));
      const d0=await H.dumpDB(page);
      check('15: 0件のとき、プロジェクト・ファイルがDBに残らない',d0.projects.length===0&&d0.files.length===0);
      // ヘッダー側
      await H.newProject(page,st,'ヘッダー削除班');await H.openProject(page,st,'ヘッダー削除班');await H.addFiles(page,[FILES.png1]);
      await page.click('#projDel');
      await page.waitForFunction(()=>document.body.classList.contains('home')&&document.querySelectorAll('.pcard').length===0,null,{timeout:8000});
      check('15: ヘッダーの削除も最後の1件を削除でき（拒否されず）、ホームへ戻る',true);
      const d1=await H.dumpDB(page);
      check('15: ヘッダー側の削除でも、プロジェクト記録・ファイルが残らない',d1.projects.length===0&&d1.files.length===0);
      check('ページエラーが無い',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
    }

    /* ---------- 30: サムネイルの読み込み失敗 ---------- */
    head('30: リストのサムネイルが読み込めないとき、壊れた画像を残さず除去する');
    {
      const prof=H.tmpProfile();profiles.push(prof);const ctx=await H.launch(prof);const page=await ctx.newPage();const st={};H.wire(page,st);
      await H.seedRaw(page,base,{projects:[{id:'thumb',name:'サムネ班',cues:[{id:'c1',fileId:'fBroken',name:'壊れた画像',kind:'image'},{id:'c2',fileId:'fOk',name:'正常な画像',kind:'image'}],audioCues:[]}],
        files:[{id:'fBroken',projectId:'thumb',kind:'image',name:'broken.png',type:'image/png',b64:Buffer.from('これは画像ではありません').toString('base64')},{id:'fOk',projectId:'thumb',kind:'image',name:'ok.png',type:'image/png',b64:H.b64(FILES.png1)}]});
      await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid .pcard');
      await H.openCard(page,'サムネ班');await H.waitProjectOpen(page);
      await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===2);
      const ok=await page.waitForFunction(()=>{const t=document.querySelectorAll('#list-s .thumb');return t.length===2&&!t[0].querySelector('img')&&t[0].textContent==='?'&&t[1].querySelector('img')&&t[1].querySelector('img').naturalWidth>0},null,{timeout:8000}).then(()=>true).catch(()=>false);
      check('30: 読み込めない画像のサムネイルは除去され「?」表示になり、正常なものは表示されたまま',ok);
      check('ページエラーが無い',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
    }

    /* ---------- 31: DB接続が閉じられていても最初の操作が失敗しない ---------- */
    head('31: IndexedDB接続が閉じられた直後でも、プロジェクト作成・ファイル追加が成功する');
    {
      const s=await session(base);
      await s.page.evaluate(()=>{ // 接続を閉じる（SW更新直後などの再現）。close() 後の transaction() は InvalidStateError
        const op=indexedDB.open;let last=null;
        indexedDB.open=function(){const r=op.apply(this,arguments);r.addEventListener('success',()=>{last=r.result;window.__dbs=(window.__dbs||[]).concat([r.result])});return r};
      });
      await s.page.reload();await s.page.waitForSelector('#pgrid',{state:'attached'});
      await s.page.evaluate(()=>{(window.__dbs||[]).forEach(d=>d.close())});
      await H.newProject(s.page,s.st,'接続切断班');
      await H.openProject(s.page,s.st,'接続切断班');
      await s.page.evaluate(()=>{(window.__dbs||[]).forEach(d=>d.close())});
      await H.addFiles(s.page,[af(longAudio)]);
      const ps=await readProjects(s.page);
      check('31: 接続を閉じた後でもプロジェクト作成・音声追加が成功する',ps.length===1&&ps[0].audioCues.length===1,JSON.stringify(ps.map(p=>p.name)));
      await s.ctx.close();
    }

    /* ---------- 32: 音声の自然終了後の再再生・本番モードのキュー▶ボタン ---------- */
    head('32: 音声が自然終了したら再再生でき、本番モード中の音声キュー▶は再生する（次へにならない）');
    {
      const short=H.makeAudio('SHORT',1,440);
      const s=await prep(base,'音声再生班',[af(short)]);
      const page=s.page;
      await page.click('#startBtn');
      await page.click('#list-a .item .ops button:first-child');
      await page.waitForFunction(()=>document.querySelector('#aCurLbl').textContent.includes('再生中'));
      const black0=await page.evaluate(()=>document.getElementById('black').classList.contains('on'));
      await page.waitForFunction(()=>!document.querySelector('#aCurLbl').textContent.includes('再生中'),null,{timeout:10000});
      check('32: 最後の音声が自然終了したら「音声を再生」ボタンは無効（次の音声が無い。Enterも何も起きない）',await page.evaluate(()=>document.getElementById('goA').disabled));
      await page.keyboard.press('Enter');await page.waitForTimeout(300);
      check('32: 終了後のEnterで最後の音声は繰り返さない',!(await page.evaluate(()=>document.querySelector('#aCurLbl').textContent.includes('再生中'))));
      await page.click('#list-a .item .ops button:first-child');
      await page.waitForFunction(()=>document.querySelector('#aCurLbl').textContent.includes('再生中'));
      check('32: 終了後は一覧の▶でもう一度再生できる',true);
      await page.waitForFunction(()=>!document.querySelector('#aCurLbl').textContent.includes('再生中'),null,{timeout:10000});
      await page.click('#list-a .item .ops button:first-child');
      await page.waitForFunction(()=>document.querySelector('#aCurLbl').textContent.includes('再生中'));
      const black1=await page.evaluate(()=>document.getElementById('black').classList.contains('on'));
      check('32: 本番モード中の音声キュー▶は再生し、暗転状態を変えない',black0===black1,`${black0}->${black1}`);
      // 実マウスクリック（el.click()ではなく座標クリック）で、▶の位置にある要素が▶自身であることも確認
      const hit=await page.evaluate(()=>{const b=document.querySelector('#list-a .item .ops button');const r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b});
      check('32: 本番モード中も▶ボタンが最前面にあり、実クリックが▶に届く（main に遮られない）',hit);
      const locked=await page.evaluate(()=>[...document.querySelectorAll('#list-a .item .ops button')].slice(1).every(b=>b.closest('[inert]'))&&[...document.querySelectorAll('#list-s .item .ops button')].every(b=>b.closest('[inert]'))&&[...document.querySelectorAll('[data-drop]')].every(d=>d.closest('[inert]')));
      check('32: 本番モード中、▶以外（↑↓削除・画面キュー一覧）は編集不可のまま',locked);
      await s.ctx.close();
    }

    /* ---------- 14・17: Service Worker ---------- */
    head('14・17: Service Worker（1ファイルの失敗で全体を失敗させない・正常応答のみキャッシュ・版の更新漏れ検出）');
    {
      const swRoot=H.fs.mkdtempSync(path.join(require('os').tmpdir(),'scp-sw-'));
      for(const f of H.fs.readdirSync(H.ROOT)){if(['.git','node_modules','tests','scripts'].includes(f))continue;fs.copyFileSync(path.join(H.ROOT,f),path.join(swRoot,f))}
      const sv=await H.serve(swRoot,{block:['icon-512.png','scp-legacy.js.map']});
      const prof=H.tmpProfile();profiles.push(prof);const ctx=await H.launch(prof);const page=await ctx.newPage();const st={};H.wire(page,st);
      await page.goto(H.appUrl(sv.url));await page.waitForSelector('#pgrid');
      const r=await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;const ks=await caches.keys();const c=await caches.open(ks[0]);const keys=(await c.keys()).map(k=>new URL(k.url).pathname.split('/').pop());return {active:!!reg.active,cacheName:ks[0],keys}});
      check('14: 1ファイル（icon-512.png）が取得できなくても、Service Worker は有効化される',r.active,JSON.stringify(r));
      check('14: アプリ本体とその他のファイルはキャッシュされている（失敗したものだけが欠ける）',r.keys.some(k=>decodeURIComponent(k)==='ショーケース.html')&&r.keys.includes('scp-package.js')&&r.keys.includes('icon-192.png')&&!r.keys.includes('icon-512.png'),JSON.stringify(r.keys));
      // 17: 404 はキャッシュしない
      const keysAfter=await page.evaluate(async()=>{await fetch('icon-512.png').catch(()=>{});await fetch('nothing-here.png').catch(()=>{});await new Promise(r=>setTimeout(r,500));const c=await caches.open((await caches.keys())[0]);return (await c.keys()).map(k=>new URL(k.url).pathname.split('/').pop())});
      check('17: 取得に失敗（404）した応答はキャッシュされない',!keysAfter.includes('icon-512.png')&&!keysAfter.includes('nothing-here.png'),JSON.stringify(keysAfter));
      await ctx.close();sv.srv.close();fs.rmSync(swRoot,{recursive:true,force:true});
      const c=sw.compute();
      check('17: キャッシュ名はアプリ本体ファイルの内容から作られ、sw.js の CACHE が最新（版上げ忘れの検出）',sw.current(c.sw)===c.name,`${sw.current(c.sw)} ≠ ${c.name}`);
    }
  }catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{srv.srv.close();for(const d of profiles)fs.rmSync(d,{recursive:true,force:true})}
  process.exit(H.summary()?1:0);
})();
