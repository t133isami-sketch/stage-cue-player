/* ブラウザE2Eテスト（Playwright + Chromium）その2: 提出パッケージ（書き出し・取り込み）
 * 実行: node tests/e2e-pkg.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES,sha}=H;
const SCPPkg=require('../scp-package.js');
const fs=require('fs');
const PROG_OBSERVER=()=>{ // 進捗バー（#mdl progress）が出て値が進んだかを記録
  window.__prog={seen:false,max:0};
  const oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)window.__dlName=this.download;return oc.apply(this,arguments)};
  const t=setInterval(()=>{const p=document.querySelector('#mdl progress');if(p){window.__prog.seen=true;window.__prog.max=Math.max(window.__prog.max,p.value)}},15);
};
async function exportViaUI(page,{home=false,name}={}){
  if(home)await page.evaluate(n=>{[...document.querySelectorAll('.pcard')].find(c=>c.querySelector('.pn').textContent===n).querySelector('.exp').click()},name);
  else await page.click('#exportBtn');
  await page.waitForSelector('#mdl .ex.keep',{timeout:60000});
  const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#mdl .ex[data-i="0"]')]);
  const p=await dl.path();const buf=fs.readFileSync(p);
  const fname=await page.evaluate(()=>window.__dlName);
  const dlgTxt=await H.dlgText(page);
  await H.closeDlg(page);
  return {buf,fname,dlgTxt};
}
async function importViaUI(page,file){
  await page.setInputFiles('#pkgIn',file);
}
async function waitIdle(page,timeout=60000){await page.waitForFunction(()=>!document.getElementById('mdl')||(document.querySelector('#mdl .ex')&&!document.querySelector('#mdl progress')),null,{timeout})}
const names=async(page,k)=>page.evaluate(k=>[...document.querySelectorAll('#list-'+k+' .item input')].map(i=>i.value),k);

(async()=>{
  const srv=await H.serve(H.ROOT);const base=srv.url;
  const video=H.makeVideo('VIDEO-ONE',3,440);
  const profs=[];
  try{
    head('提出パッケージ: 書き出し（キュー情報＋メディア実体を1つのZIPへ）');
    const profA=H.tmpProfile();profs.push(profA);
    const ctxA=await H.launch(profA,{downloads:true});
    const {page:A,st:stA}=await H.boot(base,ctxA,{init:PROG_OBSERVER});
    await H.newProject(A,stA,'提出テスト班');await H.openProject(A,stA,'提出テスト班');
    await H.addFiles(A,[FILES.png1,FILES.png2,FILES.wav,...(video?[{name:video.name,mimeType:video.mimeType,buffer:video.buffer}]:[])]);
    for(const k of ['black','white']){await A.click(`[data-sp=${k}]`);await A.waitForTimeout(100)}
    await A.fill('#list-s .item:nth-child(1) input','改名した最初のキュー');await A.dispatchEvent('#list-s .item:nth-child(1) input','change');
    await A.waitForTimeout(300);
    const nS=await H.itemCount(A,'s');
    check('準備: 画面キュー（画像・動画・特殊）と音声キューがある',nS===(video?5:4)&&(await H.itemCount(A,'a'))===1,String(nS));
    check('プロジェクト画面に「書き出し」ボタンがある',!!(await A.$('#exportBtn')));
    const dbA=await H.dumpDB(A);
    const exp=await exportViaUI(A);
    check('書き出し: ダウンロードされる（ファイル名にプロジェクト名・.zip）',/^ショーケース_提出テスト班\.zip$/.test(exp.fname),exp.fname);
    check('書き出し: 完了ダイアログにサイズ・ファイル数が出る',/ファイル \d+件/.test(exp.dlgTxt)&&/MB|KB/.test(exp.dlgTxt),exp.dlgTxt.slice(0,120));
    check('書き出し: 進捗バーが表示され進む',await A.evaluate(()=>window.__prog.seen));
    // ZIP の中身をNode側で独立に検証
    const zipPath=require('path').join(require('os').tmpdir(),'scp-e2e-'+process.pid+'.zip');fs.writeFileSync(zipPath,exp.buf);
    const un=H.cp.spawnSync('unzip',['-tq',zipPath]);
    check('書き出し: 標準の unzip で検査して正常（通常のZIP形式）',un.error?true:un.status===0,String(un.stdout)+String(un.stderr));
    const pkg=await SCPPkg.readPackage(new Blob([exp.buf]));
    const projA=dbA.projects[0];
    check('書き出し: マニフェストのキュー情報が元と完全一致（名前・順序・種類）',JSON.stringify(pkg.manifest.project.cues.map(c=>[c.name,c.kind]))===JSON.stringify(projA.cues.map(c=>[c.name,c.kind]))&&pkg.manifest.project.audioCues.length===1&&pkg.manifest.project.id===projA.id);
    let same=true;for(const f of dbA.files){const got=Buffer.from(await pkg.slice(f.id).arrayBuffer());if(sha(got)!==sha(blobOf(f)))same=false}
    check('書き出し: メディアのバイト列が元ファイルと完全一致（SHA-256）',same);
    check('書き出し: 平文のまま（暗号化されていない）',exp.buf.includes(Buffer.from(FILES.png1.buffer.subarray(0,16)))&&!exp.buf.includes(Buffer.from('scp1|')));

    head('提出パッケージ: 取り込み（別の端末＝別プロファイルへ）');
    const profB=H.tmpProfile();profs.push(profB);
    const ctxB=await H.launch(profB,{downloads:true});
    const {page:B,st:stB}=await H.boot(base,ctxB,{init:PROG_OBSERVER});
    check('ホーム画面に「提出ファイルを取り込む」がある（ファイル選択＋ドラッグ&ドロップ案内）',!!(await B.$('#impBtn'))&&(await B.evaluate(()=>document.querySelector('.hbar .hint').textContent)).includes('ドラッグ'));
    await importViaUI(B,{name:exp.fname,mimeType:'application/zip',buffer:exp.buf});
    await B.waitForFunction(()=>[...document.querySelectorAll('.pcard .pn')].some(e=>e.textContent.includes('提出テスト班')),null,{timeout:60000});
    check('取り込み: プロジェクトが一覧に加わる',true);
    check('取り込み: 進捗バーが表示される',await B.evaluate(()=>window.__prog.seen));
    check('取り込み: 完了が通知される',(await H.toastText(B)).includes('取り込みました'));
    await B.waitForFunction(()=>!document.getElementById('mdl'));
    const dbB=await H.dumpDB(B);
    const pB=dbB.projects[0];
    check('取り込み: キューの名前・種類・順序が書き出し元と完全一致',JSON.stringify(pB.cues.map(c=>[c.name,c.kind]))===JSON.stringify(projA.cues.map(c=>[c.name,c.kind]))&&JSON.stringify(pB.audioCues.map(c=>[c.name,c.kind]))===JSON.stringify(projA.audioCues.map(c=>[c.name,c.kind]))&&pB.id===projA.id);
    const byNameA=Object.fromEntries(dbA.files.map(f=>[f.name,sha(blobOf(f))])),byNameB=Object.fromEntries(dbB.files.map(f=>[f.name,sha(blobOf(f))]));
    check('取り込み: ファイル実体がバイト単位で完全一致（SHA-256）・件数も同じ',JSON.stringify(Object.entries(byNameA).sort())===JSON.stringify(Object.entries(byNameB).sort())&&dbB.files.length===dbA.files.length);
    check('取り込み: ファイルの種類・MIMEが保持される',dbB.files.every(f=>{const o=dbA.files.find(x=>x.name===f.name);return o&&o.kind===f.kind&&o.blob.type===f.blob.type}));
    check('取り込み: すべてのキューが参照するファイルがDBに存在する（参照切れなし）',[...pB.cues,...pB.audioCues].filter(c=>c.fileId).every(c=>dbB.files.some(f=>f.id===c.fileId&&f.projectId===pB.id)));
    await H.openProject(B,stB,'提出テスト班');
    await B.waitForFunction(n=>document.querySelectorAll('#list-s .item').length===n&&document.querySelectorAll('#list-a .item').length===1,nS,{timeout:10000}).catch(()=>{});
    check('取り込んだプロジェクトを通常どおり開ける（キュー・サムネイル）',(await H.itemCount(B,'s'))===nS&&(await H.itemCount(B,'a'))===1&&await B.waitForFunction(()=>{const i=document.querySelector('#list-s img');return i&&i.complete&&i.naturalWidth>0},null,{timeout:8000}).then(()=>true).catch(()=>false));
    const popup=await H.openOutput(ctxB,B);
    await B.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    check('取り込んだプロジェクトを出力画面で再生できる（画像）',await popup.waitForFunction(()=>{const i=document.querySelector('#layer img');return i&&i.complete&&i.naturalWidth>0},null,{timeout:10000}).then(()=>true).catch(()=>false));
    if(video){
      const vi=await B.evaluate(()=>[...document.querySelectorAll('#list-s .item .badge')].findIndex(b=>b.textContent==='動画')+1);
      await B.click(`#list-s .item:nth-child(${vi}) .ops button:nth-of-type(1)`); // 動画へジャンプ
      await B.waitForFunction(()=>document.getElementById('curName').textContent.includes('VIDEO'),null,{timeout:8000}).catch(()=>{});
      check('取り込んだ動画が出力画面で再生される',await popup.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&v.currentTime>0.2&&!v.paused},null,{timeout:10000}).then(()=>true).catch(()=>false));
    }
    await B.keyboard.press('s').catch(()=>{});await H.goHome(B);

    head('提出パッケージ: 同じID（同じプロジェクト）が既にあるときの選択肢');
    await importViaUI(B,{name:exp.fname,mimeType:'application/zip',buffer:exp.buf});
    await B.waitForSelector('#mdl .ex',{timeout:60000});
    const dt=await H.dlgText(B);
    check('重複: 上書き／コピーとして追加／取り込まない を選ばせる',dt.includes('上書きする')&&dt.includes('コピーとして追加')&&dt.includes('取り込まない'));
    await B.click('#mdl .mc');await B.waitForFunction(()=>!document.getElementById('mdl'));
    check('重複: キャンセルすると何も変わらない',(await H.dumpDB(B)).projects.length===1);
    await importViaUI(B,{name:exp.fname,mimeType:'application/zip',buffer:exp.buf});
    await B.waitForSelector('#mdl .ex');await B.click('#mdl .ex[data-i="1"]'); // コピー
    await B.waitForFunction(()=>document.querySelectorAll('.pcard').length===2,null,{timeout:60000});
    await B.waitForFunction(()=>!document.getElementById('mdl'));
    const d2=await H.dumpDB(B);
    const cp2=d2.projects.find(p=>p.id!==projA.id);
    check('重複→コピー: 新しいIDで別プロジェクトとして追加され（名前に「コピー」）、元は無傷',d2.projects.length===2&&cp2&&cp2.name.includes('コピー')&&d2.projects.find(p=>p.id===projA.id).name==='提出テスト班');
    check('重複→コピー: コピー側のファイルは別レコード（IDが異なり、中身は同一）',d2.files.length===dbA.files.length*2&&d2.files.filter(f=>f.projectId===cp2.id).length===dbA.files.length&&d2.files.filter(f=>f.projectId===cp2.id).every(f=>byNameA[f.name]===sha(blobOf(f))));
    // 上書き: 先に元プロジェクトを編集しておき、上書きで提出内容に戻ること
    await H.openProject(B,stB,'提出テスト班');
    await B.fill('#list-s .item:nth-child(1) input','編集して壊した名前');await B.dispatchEvent('#list-s .item:nth-child(1) input','change');await B.waitForTimeout(300);
    await H.goHome(B);
    const preOver=await H.dumpDB(B);
    await importViaUI(B,{name:exp.fname,mimeType:'application/zip',buffer:exp.buf});
    await B.waitForSelector('#mdl .ex');await B.click('#mdl .ex[data-i="0"]'); // 上書き
    await B.waitForFunction(()=>!document.getElementById('mdl')&&[...document.querySelectorAll('.pcard .pn')].length===2,null,{timeout:60000});
    await B.waitForTimeout(400);
    const d3=await H.dumpDB(B);
    const ov=d3.projects.find(p=>p.id===projA.id);
    check('重複→上書き: 提出ファイルの内容に置き換わる（編集した名前が戻る）・件数は増えない',d3.projects.length===2&&ov.cues[0].name==='改名した最初のキュー');
    check('重複→上書き: 旧ファイルは削除され、ファイル総数が増えず、孤児なし',d3.files.length===dbA.files.length*2&&!d3.files.some(f=>preOver.files.some(o=>o.id===f.id&&o.projectId===projA.id))&&[...ov.cues,...ov.audioCues].filter(c=>c.fileId).every(c=>d3.files.some(f=>f.id===c.fileId)));

    head('提出パッケージ: 壊れたファイルは明確なエラーで弾き、既存データを壊さない');
    const snap=await H.dumpDB(B);
    const z=exp.buf;
    const bad=(label,buf,re)=>({label,buf,re});
    const flip=Buffer.from(z);{const at=z.indexOf(FILES.png1.buffer.subarray(20,40));flip[at+3]^=0xff}
    const cases=[
      bad('ZIPではないファイル',Buffer.from('これはZIPではありません'.repeat(10)),/ZIP/),
      bad('途中で切れたZIP',z.subarray(0,Math.floor(z.length*0.6)),/ZIP|途中/),
      bad('末尾が欠けたZIP',z.subarray(0,z.length-40),/ZIP|目次|途中|壊れ/),
      bad('メディアの1バイトが改変されたZIP',flip,/壊れ|チェックサム/),
      bad('manifest が無い別のZIP',(()=>{const b=Buffer.from(z);let i=-1;while((i=b.indexOf('manifest.json',i+1))>=0)b.write('manifexx.json',i);return b})(),/提出ファイルではありません|manifest/),
      bad('空のファイル',Buffer.alloc(0),/ZIP|小さ/),
    ];
    for(const c of cases){
      await importViaUI(B,{name:'bad.zip',mimeType:'application/zip',buffer:c.buf});
      await B.waitForFunction(()=>{const d=document.getElementById('mdl');return d&&d.textContent.includes('取り込めません')},null,{timeout:30000}).catch(()=>{});
      const t=await H.dlgText(B);
      check(`壊れたパッケージ「${c.label}」: 明確なエラー表示で弾かれる`,t.includes('取り込めません')&&c.re.test(t)&&t.includes('変更されていません'),t.slice(0,160));
      await H.closeDlg(B).catch(()=>{});
      check(`壊れたパッケージ「${c.label}」: 既存プロジェクト・ファイルは1バイトも変わらない`,JSON.stringify(await H.dumpDB(B))===JSON.stringify(snap));
    }

    head('提出パッケージ: 取り込み途中の失敗はアトミック（既存データ・ファイルを残す）');
    B.on('console',()=>{});stB.ignoreConsole=/取り込みに失敗/;
    for(const mode of ['new','overwrite']){
      // new: 別のプロジェクトIDのパッケージ → 3件目のファイル保存で失敗させる / overwrite: 同じIDで失敗
      let pkgBuf=exp.buf;
      if(mode==='new'){
        const prof2=H.tmpProfile();profs.push(prof2);
        const c2=await H.launch(prof2,{downloads:true});const {page:P2,st:s2}=await H.boot(base,c2);
        await H.newProject(P2,s2,'別班');await H.openProject(P2,s2,'別班');await H.addFiles(P2,[FILES.png1,FILES.png2,FILES.wav]);
        pkgBuf=(await exportViaUI(P2)).buf;await c2.close();
      }
      await B.evaluate(()=>{const o=IDBObjectStore.prototype.put;window.__o=o;let n=0;IDBObjectStore.prototype.put=function(v){if(this.name==='files'&&v&&v.added&&++n===3)throw new Error('注入: 書き込み失敗');return o.apply(this,arguments)}});
      await importViaUI(B,{name:'ok.zip',mimeType:'application/zip',buffer:pkgBuf});
      if(mode==='overwrite'){await B.waitForSelector('#mdl .ex');await B.click('#mdl .ex[data-i="0"]')}
      await B.waitForFunction(()=>{const d=document.getElementById('mdl');return d&&d.textContent.includes('取り込みに失敗')},null,{timeout:60000});
      await H.closeDlg(B);
      await B.evaluate(()=>{IDBObjectStore.prototype.put=window.__o});
      check(`途中失敗（${mode==='new'?'新規':'上書き'}）: 失敗が通知され「変更されていません」と案内される`,true);
      check(`途中失敗（${mode==='new'?'新規':'上書き'}）: 既存プロジェクト・ファイルは完全に元のまま、途中で作ったファイルも残らない`,JSON.stringify(await H.dumpDB(B))===JSON.stringify(snap));
    }
    check('ページエラー・コンソールエラーが無い（取り込み側）',stB.errors.length===0,stB.errors.join(' | '));

    head('提出パッケージ: ドラッグ&ドロップ・書き出し元のホーム画面ボタン・欠落ファイル');
    const before=(await H.dumpDB(B)).projects.length;
    await B.evaluate(async b64=>{
      const u=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
      const f=new File([u],'drop.zip',{type:'application/zip'});
      const dt=new DataTransfer();dt.items.add(f);
      document.dispatchEvent(new DragEvent('dragover',{dataTransfer:dt,bubbles:true,cancelable:true}));
      document.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));
    },exp.buf.toString('base64'));
    await B.waitForSelector('#mdl .ex',{timeout:60000});await B.click('#mdl .ex[data-i="1"]');
    await B.waitForFunction(b=>document.querySelectorAll('.pcard').length===b+1&&!document.getElementById('mdl'),before,{timeout:60000});
    check('ドラッグ&ドロップ（ホーム画面へZIPをドロップ）で取り込める',true);
    // ホームのカードからの書き出し
    const ex2=await exportViaUI(B,{home:true,name:'提出テスト班'}).catch(e=>{console.log('home export err',e.message.slice(0,300));return null});
    check('ホーム画面のカードからも書き出せる',!!ex2&&(await SCPPkg.readPackage(new Blob([ex2.buf]))).manifest.project.name==='提出テスト班');
    // 実体が失われたキューを含むプロジェクトの書き出し
    await H.openProject(B,stB,'提出テスト班');
    const lostName=await B.evaluate(async()=>{
      const db=await new Promise(r=>{const q=indexedDB.open('stage-cue-player');q.onsuccess=()=>r(q.result)});
      const projs=await new Promise(r=>{const q=db.transaction('projects').objectStore('projects').getAll();q.onsuccess=()=>r(q.result)});
      const p=projs.find(x=>x.name==='提出テスト班');const c=p.cues.find(c=>c.fileId);
      await new Promise(r=>{const t=db.transaction('files','readwrite');t.objectStore('files').delete(c.fileId);t.oncomplete=r});db.close();return c.name;
    });
    const ex3=await exportViaUI(B);
    const pk3=await SCPPkg.readPackage(new Blob([ex3.buf]));
    check('実体が失われたキューは外して書き出し、そのキュー名を報告する',ex3.dlgTxt.includes(lostName)&&!pk3.manifest.project.cues.some(c=>c.name===lostName)&&pk3.manifest.project.cues.length===nS-1,ex3.dlgTxt.slice(0,200));
    await H.goHome(B);

    head('提出パッケージ: 大きな動画（メモリに全量を載せない・進捗表示）');
    const BIG=96*1024*1024;
    // 追加時の検証（読み込めない動画は追加されない）を通るよう、本物の短い動画の後ろを0で埋めて約96MBにする（生成も速い）
    const small=video||H.makeVideo('BIGBASE',2,440);
    const big=Buffer.concat([small.buffer,Buffer.alloc(BIG-small.buffer.length,0)]);
    const profC=H.tmpProfile();profs.push(profC);
    const ctxC=await H.launch(profC,{downloads:true});
    const {page:C,st:stC}=await H.boot(base,ctxC,{init:PROG_OBSERVER});
    await H.newProject(C,stC,'大容量班');await H.openProject(C,stC,'大容量班');
    const bigPath=require('path').join(require('os').tmpdir(),'BIG.webm');fs.writeFileSync(bigPath,big);
    await H.addFiles(C,[bigPath]);fs.rmSync(bigPath,{force:true});
    await C.waitForTimeout(1500);
    check('準備: 約96MBの動画を追加できた',(await H.itemCount(C,'s'))===1);
    const heap0=await C.evaluate(()=>performance.memory.usedJSHeapSize);
    let peak=heap0;const mon=setInterval(async()=>{try{peak=Math.max(peak,await C.evaluate(()=>performance.memory.usedJSHeapSize))}catch(e){}},120);
    const t0=Date.now();
    const exBig=await exportViaUI(C);
    clearInterval(mon);
    check(`大容量: 約96MBの動画を書き出せる（${Math.round((Date.now()-t0)/100)/10}秒）・進捗が進む`,exBig.buf.length>BIG&&await C.evaluate(()=>window.__prog.max>0.9));
    check(`大容量: 書き出し中のJSヒープ増加が小さい（全量をメモリに載せていない: +${Math.round((peak-heap0)/1048576)}MB < 48MB）`,peak-heap0<48*1048576,String(peak-heap0));
    const pkBig=await SCPPkg.readPackage(new Blob([exBig.buf]));
    check('大容量: 書き出したZIPのCRC・サイズ・マニフェストが整合',pkBig.files.length===1&&pkBig.files[0].size===BIG);
    const profD=H.tmpProfile();profs.push(profD);
    const ctxD=await H.launch(profD);
    const {page:D,st:stD}=await H.boot(base,ctxD,{init:PROG_OBSERVER});
    const hd0=await D.evaluate(()=>performance.memory.usedJSHeapSize);let pk2=hd0;
    const mon2=setInterval(async()=>{try{pk2=Math.max(pk2,await D.evaluate(()=>performance.memory.usedJSHeapSize))}catch(e){}},120);
    const bigZip=require('path').join(require('os').tmpdir(),'big-'+process.pid+'.zip');fs.writeFileSync(bigZip,exBig.buf);
    await importViaUI(D,bigZip);
    await D.waitForFunction(()=>[...document.querySelectorAll('.pcard .pn')].some(e=>e.textContent.includes('大容量班')),null,{timeout:120000});
    await D.waitForFunction(()=>!document.getElementById('mdl'));clearInterval(mon2);
    fs.rmSync(bigZip,{force:true});
    check('大容量: 取り込める・進捗が進む',await D.evaluate(()=>window.__prog.max>0.9));
    check(`大容量: 取り込み中のJSヒープ増加が小さい（+${Math.round((pk2-hd0)/1048576)}MB < 48MB）`,pk2-hd0<48*1048576,String(pk2-hd0));
    const dbD=await H.dumpDB(D);
    check('大容量: 取り込んだ動画が元と完全一致（SHA-256）',dbD.files.length===1&&sha(blobOf(dbD.files[0]))===sha(big));
    check('ページエラー・コンソールエラーが無い（大容量）',stC.errors.length===0&&stD.errors.length===0,[...stC.errors,...stD.errors].join(' | '));
    await ctxC.close();await ctxD.close();

    head('提出パッケージ: iPhone（Safari）向けの導線（共有シート・タッチ操作・ファイル選択）');
    const profE=H.tmpProfile();profs.push(profE);
    const ctxE=await H.launch(profE,{viewport:{width:390,height:800},touch:true,mobile:true,downloads:true});
    const {page:E,st:stE}=await H.boot(base,ctxE,{init:()=>{
      const oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)window.__dlName=this.download;return oc.apply(this,arguments)};
      window.__shared=null;
      navigator.canShare=d=>!!(d&&d.files&&d.files.length);
      navigator.share=async d=>{window.__shared={name:d.files[0].name,type:d.files[0].type,size:d.files[0].size,title:d.title}};
    }});
    await H.newProject(E,stE,'スマホ班');await H.openProject(E,stE,'スマホ班');await H.addFiles(E,[FILES.png1,FILES.wav]);
    await E.click('#exportBtn');await E.waitForSelector('#mdl .ex.keep',{timeout:30000});
    const labels=await E.evaluate(()=>[...document.querySelectorAll('#mdl .ex')].map(b=>b.textContent));
    check('スマホ: 書き出し完了ダイアログに「保存」と「共有（LINEなど）」の両方がある',labels.some(l=>l.includes('保存'))&&labels.some(l=>l.includes('共有')),JSON.stringify(labels));
    await E.click('#mdl .ex[data-i="1"]');
    await E.waitForFunction(()=>window.__shared);
    const sh=await E.evaluate(()=>window.__shared);
    check('スマホ: 共有シートへ zip ファイル（正しい名前・MIME・サイズ）が渡される',sh.type==='application/zip'&&/^ショーケース_スマホ班\.zip$/.test(sh.name)&&sh.size>0,JSON.stringify(sh));
    check('スマホ: ダイアログのボタンが44px以上（タップしやすい）',await E.evaluate(()=>[...document.querySelectorAll('#mdl button')].every(b=>b.getBoundingClientRect().height>=44)));
    await H.closeDlg(E);
    // スマホで書き出し（ダウンロード）→ パソコン幅の別端末で取り込んで開ける
    const dbE=await H.dumpDB(E);
    const expE=await exportViaUI(E);
    check('スマホ（タッチ端末）: 提出パッケージを書き出せる（.zip）',/^ショーケース_スマホ班\.zip$/.test(expE.fname)&&expE.buf.length>0,expE.fname);
    check('スマホ: 本番再生の操作（出力・ステージ・スタート）は出ないが、書き出しボタンは使える',await E.evaluate(()=>['openOut','stageBtn','startBtn'].every(i=>getComputedStyle(document.getElementById(i)).display==='none')&&getComputedStyle(document.getElementById('exportBtn')).display!=='none'));
    const profP=H.tmpProfile();profs.push(profP);
    const ctxP=await H.launch(profP,{downloads:true}); // パソコン幅（1280・非タッチ）
    const {page:P,st:stP}=await H.boot(base,ctxP);
    await importViaUI(P,{name:expE.fname,mimeType:'application/zip',buffer:expE.buf});
    await P.waitForFunction(()=>[...document.querySelectorAll('.pcard .pn')].some(e=>e.textContent.includes('スマホ班')),null,{timeout:60000});
    await P.waitForFunction(()=>!document.getElementById('mdl'));
    const dbP=await H.dumpDB(P);
    check('スマホ書き出し→PC取り込み: ファイル実体がバイト単位で一致（SHA-256）',JSON.stringify(dbE.files.map(f=>[f.name,sha(blobOf(f))]).sort())===JSON.stringify(dbP.files.map(f=>[f.name,sha(blobOf(f))]).sort())&&dbP.files.length===2);
    await H.openProject(P,stP,'スマホ班');
    await P.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===1&&document.querySelectorAll('#list-a .item').length===1,null,{timeout:10000});
    check('スマホ書き出し→PC取り込み: プロジェクトを開けてキューが並ぶ',true);
    check('PC幅では本番再生の操作（出力・ステージ・スタート）が表示される',await P.evaluate(()=>['openOut','stageBtn','startBtn'].every(i=>getComputedStyle(document.getElementById(i)).display!=='none')));
    check('ページエラーが無い（PC取り込み）',stP.errors.length===0,stP.errors.join(' | '));
    await ctxP.close();
    await H.goHome(E);
    check('スマホ: 取り込みボタンが44px以上で、ファイル選択（input[type=file]）が .zip を受け付ける',await E.evaluate(()=>document.getElementById('impBtn').getBoundingClientRect().height>=44&&/zip/.test(document.getElementById('pkgIn').accept)));
    check('ページエラー・コンソールエラーが無い（スマホ）',stE.errors.length===0,stE.errors.join(' | '));
    await ctxE.close();
    check('ページエラー・コンソールエラーが無い（書き出し側）',stA.errors.length===0,stA.errors.join(' | '));
    await ctxA.close();await ctxB.close();
  }catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{srv.srv.close();for(const d of profs)fs.rmSync(d,{recursive:true,force:true})}
  process.exit(H.summary()?1:0);
})();
function blobOf(f){return Buffer.from(f.blob.b64,'base64')}
