/* ブラウザE2Eテスト: 音声キューに何件でも追加できる（複数追加）／動画を止めた位置から再開する。再現テスト。
 * 実行: node tests/e2e-multi.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

async function mk(base,{touch=false,viewport,project='複数班',files=[]}={}){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport:viewport||{width:1366,height:768},hasTouch:touch,isMobile:touch});
  await ctx.addInitScript(()=>{try{window.showSaveFilePicker=undefined}catch(e){}window.__els=[];const op=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.__els.push(this);return op.apply(this,arguments)}});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,project);await H.openProject(page,st,project);
  if(files.length){await page.setInputFiles('#fileIn',files);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,files.length,{timeout:20000}).catch(()=>{})}
  return {ctx,page,st};
}
const names=(page,k)=>page.evaluate(k=>[...document.querySelectorAll('#list-'+k+' .item input')].map(i=>i.value),k);
const wav=i=>({...FILES.wav,name:'音声'+String(i).padStart(3,'0')+'.wav'});
async function pick(page,sel,files){
  const [fc]=await Promise.all([page.waitForEvent('filechooser',{timeout:8000}),page.click(sel)]);
  await fc.setFiles(files);
}

async function main(base){
  head('音声キューに何件でも追加できる（2つ目以降・複数・たくさん）');
  for(const touch of [false,true]){
    const tag=touch?'スマホ（タッチ）':'PC';
    const {ctx,page,st}=await mk(base,{touch,viewport:touch?{width:390,height:844}:undefined});
    // 2つ目・3つ目…を、毎回ファイル選択ダイアログから追加（「開く」）
    let okSeq=true;const seen=[];
    for(let i=1;i<=6;i++){
      await pick(page,'[data-add="a"]',[wav(i)]);
      await page.waitForFunction(n=>document.querySelectorAll('#list-a .item').length===n,i,{timeout:6000}).catch(()=>{});
      const n=await names(page,'a');seen.push(n.length);okSeq=okSeq&&n.length===i&&n[i-1]==='音声'+String(i).padStart(3,'0');
    }
    check(`${tag}: 音声キューへファイル選択（開く）で1つずつ6回追加すると、毎回その音声が末尾に増える（${seen.join('→')}）`,okSeq);
    check(`${tag}: 追加した2つ目以降も「次の音声」として順に出る（Enter／音声を再生で1→2→…）`,await (async()=>{
      const out=[];
      for(let i=0;i<3;i++){await page.click('#goA');await page.waitForFunction(n=>document.getElementById('aCurName').textContent===n,'音声'+String(i+1).padStart(3,'0'),{timeout:4000}).catch(()=>{});out.push(await H.text(page,'#aCurName'))}
      return out.join()==='音声001,音声002,音声003';
    })());
    check(`${tag}: 同じファイルをもう一度選んでも（同名・同内容）追加される`,await (async()=>{await pick(page,'[data-add="a"]',[wav(1)]);await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===7,null,{timeout:6000}).catch(()=>{});return (await names(page,'a')).length===7})());
    await pick(page,'[data-add="a"]',[wav(10),wav(11),wav(12)]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===10,null,{timeout:8000}).catch(()=>{});
    check(`${tag}: 一度に複数（3件）選んでも全部追加される（合計10件）`,(await names(page,'a')).length===10);
    // 画面キューの「ファイルを追加」から音声を選んでも音声キューへ
    await pick(page,'[data-add="s"]',[wav(20)]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===11,null,{timeout:6000}).catch(()=>{});
    check(`${tag}: 画面キューの「ファイルを追加」で音声を選んでも、音声キューに追加される（自動振り分け）`,(await names(page,'a')).length===11&&(await H.itemCount(page,'s'))===0);
    check(`${tag}: ページエラー・コンソールエラーが無い`,st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // 本番モード中: 音声キューの追加は編集ロック（ボタンは操作不可。押せたとしても黙って無視せず理由を通知する）
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,wav(1)]});
    await page.click('#startBtn');
    check('本番モード中は、音声キューの「ファイルを追加」と見出し・ドロップ枠が操作不可（画面キューと同じ編集ロック）',await page.evaluate(()=>{const sec=document.querySelectorAll('.left>section')[1];return !!sec.querySelector('[data-add]').closest('[inert]')&&!!document.querySelectorAll('.left>section')[0].querySelector('[data-add]').closest('[inert]')}));
    await page.evaluate(()=>document.querySelector('[data-add="a"]').click()); // 操作不可でもコードから押された場合
    check('本番モード中に追加しようとすると、黙って無視せず「本番モード中は追加できません」と通知される（ファイル選択も開かない）',await H.waitText(page,'#toasts','t.includes("本番モード中")',3000));
    await page.setInputFiles('#fileInA',[wav(2)]).catch(()=>{});
    await page.waitForTimeout(500);
    check('本番モード中は追加されない（編集ロックの維持）',(await H.itemCount(page,'a'))===1);
    await page.click('#endBtn');
    await pick(page,'[data-add="a"]',[wav(2)]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===2,null,{timeout:6000}).catch(()=>{});
    check('本番モードを終了すると、2つ目の音声を追加できる',(await H.itemCount(page,'a'))===2);
    await ctx.close();
  }
  {
    // たくさん（上限なし）: 一度に60件＋あとから20件。表示・並べ替え・順送り再生
    const {ctx,page,st}=await mk(base,{files:[FILES.png1]});
    const many=Array.from({length:60},(_,i)=>wav(i+1));
    await page.setInputFiles('#fileInA',many);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===60,null,{timeout:30000}).catch(()=>{});
    check('たくさん: 一度に60件の音声を追加でき、60件すべて音声キューに表示される',(await H.itemCount(page,'a'))===60);
    for(let k=0;k<4;k++){await pick(page,'[data-add="a"]',Array.from({length:5},(_,i)=>wav(61+k*5+i)));await page.waitForFunction(n=>document.querySelectorAll('#list-a .item').length===n,65+k*5,{timeout:15000}).catch(()=>{})}
    const nm=await names(page,'a');
    check('たくさん: あとから5件ずつ4回（計20件）追加して、80件になり順番も正しい',nm.length===80&&nm.every((x,i)=>x==='音声'+String(i+1).padStart(3,'0')),String(nm.length));
    check('たくさん: 番号が1〜80で連番',await page.evaluate(()=>[...document.querySelectorAll('#list-a .item .no')].map(e=>+e.textContent).every((n,i)=>n===i+1)));
    check('たくさん: 80件でも一覧の欄は枠内スクロールにならず縦に伸びる（全件が見える）',await page.evaluate(()=>{const l=document.getElementById('list-a');return l.scrollHeight<=l.clientHeight+1&&getComputedStyle(l).overflowY==='visible'}));
    check('たくさん: 80件でも横にはみ出さない',await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    // 並べ替え: 最後の音声を一番上へ（↑を連打せず、ドラッグ相当の reorder を ↑↓ で何度か）
    await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(3)');
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item input')[1].value==='音声001',null,{timeout:5000}).catch(()=>{});
    check('たくさん: 並べ替え（↓）が効く（1番目と2番目が入れ替わる）',(await names(page,'a')).slice(0,2).join()==='音声002,音声001');
    await page.click('#list-a .item:nth-child(80) .ops button:nth-of-type(2)');
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item input')[78].value==='音声080',null,{timeout:5000}).catch(()=>{});
    check('たくさん: 最後の音声の並べ替え（↑）が効く',(await names(page,'a'))[78]==='音声080'&&(await names(page,'a'))[79]==='音声079');
    // 保存（再読み込みしても80件）
    await page.reload();await page.waitForSelector('#pgrid',{state:'attached'});await H.openProject(page,st,'複数班');
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===80,null,{timeout:15000}).catch(()=>{});
    check('たくさん: 再読み込みしても80件が同じ順で残る',(await H.itemCount(page,'a'))===80&&(await names(page,'a')).slice(0,2).join()==='音声002,音声001');
    // Enterで80件を最後まで順送り
    await page.click('#startBtn');
    const order=await names(page,'a');
    let okAll=true;const bad=[];
    for(let i=0;i<80;i++){
      await page.keyboard.press('Enter');
      const ok=await page.waitForFunction(n=>document.getElementById('aCurName').textContent===n,order[i],{timeout:4000}).then(()=>true).catch(()=>false);
      if(!ok){okAll=false;bad.push(i+1);if(bad.length>3)break}
      await page.waitForTimeout(40);
    }
    check('たくさん: Enterを押すごとに、音声キューの1番目→2番目→…→80番目（最後）まで順に再生される（飛ばない・止まらない）',okAll,'止まった位置: '+bad.join());
    await page.keyboard.press('Enter');await page.waitForTimeout(500);
    check('たくさん: 最後（80番目）の次でEnter: 81番目は無いので最後の音声をもう一度再生する',(await H.text(page,'#aCurName'))===order[79]);
    check('たくさん: ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // ドラッグ＆ドロップでも複数追加できる
    const {ctx,page,st}=await mk(base,{files:[wav(1)]});
    const FL=n=>({name:n.name,type:n.mimeType,b64:n.buffer.toString('base64')});
    for(let k=0;k<3;k++){
      await page.evaluate(([fs])=>{const dt=new DataTransfer();for(const f of fs){dt.items.add(new File([Uint8Array.from(atob(f.b64),c=>c.charCodeAt(0))],f.name,{type:f.type}))}document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}))},[[FL(wav(2+k*2)),FL(wav(3+k*2))]]);
      await page.waitForFunction(n=>document.querySelectorAll('#list-a .item').length===n,3+k*2,{timeout:6000}).catch(()=>{});
    }
    check('ドラッグ＆ドロップを3回（2件ずつ）繰り返しても、音声キューに7件並ぶ',(await H.itemCount(page,'a'))===7,String(await H.itemCount(page,'a')));
    await ctx.close();
  }

  /* ================= 動画を止めた位置から再開 ================= */
  head('動画を止めて再び再生すると、止めた位置から再開する（出力画面・プレビュー）');
  const vid=H.makeVideo('RESUME-VID',30,330);
  if(vid){
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,vid,FILES.png2],project:'再開班'});
    const pop=await H.openOutput(ctx,page);await pop.setViewportSize({width:1280,height:720});await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight'); // 動画（2番目）
    const outT=()=>pop.evaluate(()=>{const v=document.querySelector('#layer video');return v?v.currentTime:-1});
    const pvT=()=>page.evaluate(()=>{const v=document.querySelector('#pvLayer video');return v?v.currentTime:-1});
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>3},null,{timeout:15000});
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.currentTime>2.5},null,{timeout:10000});
    // シークバーで10秒付近へ（シークも位置として引き継がれる）
    const b=await page.evaluate(()=>{const r=document.getElementById('vSeek').getBoundingClientRect();return {l:r.left,t:r.top,w:r.width,h:r.height}});
    await page.mouse.move(b.l+b.w*0.1,b.t+b.h/2);await page.mouse.down();await page.mouse.move(b.l+b.w*0.35,b.t+b.h/2,{steps:5});await page.mouse.up();
    await page.waitForTimeout(600);
    const tOut1=await outT(),tPv1=await pvT();
    await page.keyboard.press('b');
    check('動画を停止: 出力画面の動画が止まって暗転になる',await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:5000}).then(()=>true).catch(()=>false));
    await page.waitForTimeout(1500); // 停止中に時間が経っても位置は変わらない
    await page.keyboard.press('ArrowRight'); // 再び再生（暗転を解除＝同じ動画を再表示）
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    const o0=await outT();
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:8000});
    const p0=await pvT();
    check(`再開: 出力画面の動画が、止めた位置（${tOut1.toFixed(1)}秒）から再開する（最初の0秒からではない）。再開直後=${o0.toFixed(1)}秒`,o0>=tOut1-0.3&&o0<=tOut1+2.5&&o0>5,`stop=${tOut1} resume=${o0}`);
    check(`再開: 操作画面のプレビューの動画も、止めた位置（${tPv1.toFixed(1)}秒）から再開する。再開直後=${p0.toFixed(1)}秒`,p0>=tPv1-0.3&&p0<=tPv1+2.5&&p0>5,`stop=${tPv1} resume=${p0}`);
    check('再開: シークバーの位置・時間表示も止めた位置から続く',await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return +document.getElementById('vSeek').value>200&&!/^0:0\d \//.test(document.getElementById('vTime').textContent)},null,{timeout:4000}).then(()=>true).catch(()=>false));
    check('再開: 再開した動画は音ありで再生される',await pop.evaluate(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&!v.muted}));
    // 2回目の停止・再開（さらに進んだ位置から）
    await pop.waitForTimeout(2500);
    const tOut2=await outT();
    await page.keyboard.press('b');await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:5000});
    await page.keyboard.press('ArrowRight');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    const o2=await outT();
    check(`再開: 2回目の停止（${tOut2.toFixed(1)}秒）→再開も、その位置から続く（再開直後=${o2.toFixed(1)}秒。累積して進む）`,o2>=tOut2-0.3&&o2<=tOut2+2.5&&o2>tOut1+1,`stop=${tOut2} resume=${o2}`);
    // 暗転（B）で止めて解除しても、その位置から
    await pop.waitForTimeout(1500);
    const tOut3=await outT();
    await page.keyboard.press('b');await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:5000});
    await page.keyboard.press('b');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    const o3=await outT();
    check(`再開: 暗転（B）→解除でも、止まった位置（${tOut3.toFixed(1)}秒）から続く（再開直後=${o3.toFixed(1)}秒）`,o3>=tOut3-0.3&&o3<=tOut3+2.5&&o3>5,`stop=${tOut3} resume=${o3}`);
    // 一時停止・再開ボタン: 暗転せずに位置を保持して止まり、「再開」で止めた位置から続く
    await pop.waitForTimeout(1500);
    const tStop=await outT();
    await page.click('#vToggle');await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&v.paused},null,{timeout:5000});
    const stBtn=await page.evaluate(()=>({v:document.getElementById('vToggle').querySelector('.sl').textContent!=='再開',r:document.getElementById('vToggle').disabled,black:document.getElementById('black').classList.contains('on'),t:document.getElementById('vTime').textContent}));
    check('一時停止ボタン: 動画の表示中に押すと止まり（暗転しない）、「再開」が押せるようになる',stBtn.v&&!stBtn.r&&!stBtn.black&&!/^0:00 \//.test(stBtn.t),JSON.stringify(stBtn));
    await page.waitForTimeout(1200);
    await page.click('#vToggle');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    const oR=await outT();
    check(`再開ボタン: 止めた位置（${tStop.toFixed(1)}秒）から再開する（再開直後=${oR.toFixed(1)}秒）`,oR>=tStop-0.3&&oR<=tStop+2.5&&oR>3,`stop=${tStop} resume=${oR}`);
    check('再開ボタン: 再開後の動画は音ありで再生される',await pop.evaluate(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&!v.muted}));
    // 停止したあと別のキューへ移ると、ボタンは「動画を停止」（押せない）に戻る
    await page.keyboard.press('b');await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:5000});
    await page.keyboard.press('ArrowRight');await pop.waitForSelector('#layer img',{timeout:6000}).catch(()=>{});
    // ↑「次へ」は暗転解除（同じ動画の再表示）。もう一度「次へ」で画像へ
    await page.waitForFunction(()=>document.querySelector('#pvLayer video'),null,{timeout:6000}).catch(()=>{});
    await page.keyboard.press('ArrowRight');await pop.waitForSelector('#layer img',{timeout:6000});
    check('画像など動画以外のキューへ移ると、動画の操作ボタン（最初から・一時停止・再開）は押せない',await page.evaluate(()=>['vRestart','vToggle'].every(id=>document.getElementById(id).disabled)));
    await page.keyboard.press('ArrowLeft');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    // 別のキューへ移ってから戻ると、最初から（再開位置は「停止→すぐ再表示」のときだけ）
    await page.keyboard.press('ArrowRight'); // 3番目へ
    await pop.waitForSelector('#layer img',{timeout:6000});
    await page.keyboard.press('ArrowLeft');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    const o4=await outT();
    check(`別のキュー（3番目）へ進んでから戻ったときは、動画は最初から再生される（再開直後=${o4.toFixed(1)}秒）`,o4<2.5,String(o4));
    // 停止→別のキューへ→戻る も最初から
    await pop.waitForTimeout(3000);
    await page.keyboard.press('b');await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:5000});
    await page.keyboard.press('ArrowRight'); // 暗転解除=同じ動画（再開）
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    await page.keyboard.press('ArrowRight');await pop.waitForSelector('#layer img',{timeout:6000});
    await page.keyboard.press('ArrowLeft');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    check('一度再開したあと別のキューを経由して戻ると、また最初から（古い停止位置は残らない）',(await outT())<2.5,String(await outT()));
    // 停止中に音声キュー…は止まらない（従来）。止めたまま出力画面を開き直しても位置は引き継がない（暗転のまま）
    check('ページエラー・コンソールエラーが無い（動画の再開）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
    // 出力画面なし: プレビューだけでも止めた位置から再開（音はプレビューが鳴らす）
    const n=await mk(base,{files:[vid],project:'再開班2'});
    await n.page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await n.page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.currentTime>4},null,{timeout:15000});
    const t1=await n.page.evaluate(()=>document.querySelector('#pvLayer video').currentTime);
    await n.page.keyboard.press('b');await n.page.waitForFunction(()=>!document.querySelector('#pvLayer video'),null,{timeout:5000});
    await n.page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)'); // ▶（同じキューをもう一度）
    await n.page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:8000});
    const t2=await n.page.evaluate(()=>document.querySelector('#pvLayer video').currentTime);
    check(`出力画面なし: 一覧の▶（もう一度再生）でも、止めた位置（${t1.toFixed(1)}秒）から再開する（再開直後=${t2.toFixed(1)}秒）`,t2>=t1-0.3&&t2<=t1+2.5,`stop=${t1} resume=${t2}`);
    check('出力画面なし: ページエラー・コンソールエラーが無い',n.st.errors.length===0,n.st.errors.join(' | '));
    await n.ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
