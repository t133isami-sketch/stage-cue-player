/* ブラウザE2Eテスト: 実地確認（第2弾）の再現テスト
 * 音声だけのプロジェクトの末尾のEnter・ボタン無効化／暗転中の次へ（操作画面・ステージ表示）／出力画面を複数開く・閉じたときの接続表示／
 * 次への連打／ロック箇所のクリック／ステージ表示の✕で音声停止／出力画面のEsc／ドラッグ並べ替えの位置とEsc／ダイアログのEnter／
 * 本番終了時の状態リセット／S停止後の時間表示／動画スライダーのシーク後の再生継続／使い方の案内。
 * 実行: node tests/e2e-field2.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

async function newCtx(opt={}){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport:opt.viewport||{width:1366,height:768},acceptDownloads:true});
  await ctx.addInitScript(()=>{
    try{window.showSaveFilePicker=undefined}catch(e){}
    // 「シークすると再生が止まる」ブラウザの再現用（window.__pauseOnSeek が真のとき、currentTime の設定の直後に一時停止する）
    const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
    Object.defineProperty(HTMLMediaElement.prototype,'currentTime',{configurable:true,get(){return d.get.call(this)},set(v){d.set.call(this,v);if(window.__pauseOnSeek&&this.tagName==='VIDEO'){const me=this;Promise.resolve().then(()=>me.pause())}}});
  });
  return ctx;
}
async function mk(base,{files=[],project='第2弾班',wire=true,ctx,fade='0',audioFiles=[]}={}){
  ctx=ctx||await newCtx();
  const page=await ctx.newPage();const st={};if(wire)H.wire(page,st);else{st.errors=[];page.on('pageerror',e=>st.errors.push(e.message))}
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  if(wire){await H.newProject(page,st,project);await H.openProject(page,st,project)}
  const all=[...files,...audioFiles];
  if(all.length){await page.setInputFiles('#fileIn',all);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,all.length,{timeout:20000}).catch(()=>{})}
  await page.selectOption('#fadeSel',fade);
  return {ctx,page,st};
}
const cur=p=>H.text(p,'#curName');
const nameVals=(p,k='s')=>p.evaluate(k=>[...document.querySelectorAll('#list-'+k+' .item input')].map(i=>i.value),k);
const waitCur=(p,n,t=4000)=>p.waitForFunction(x=>document.getElementById('curName').textContent===x,n,{timeout:t}).then(()=>true).catch(()=>false);
const outState=pop=>pop.evaluate(()=>{const l=document.getElementById('layer');return {n:l.children.length,op:+getComputedStyle(l).opacity,tag:l.children[0]?l.children[0].tagName:null}});
const pngs=n=>Array.from({length:n},(_,i)=>({name:'P'+(i+1)+'.png',mimeType:'image/png',buffer:H.makePng('F2-'+i,[40*i%256,200-30*i,90+20*i])}));
const aState=p=>p.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,name:document.getElementById('aCurName').textContent,goA:document.getElementById('goA').disabled,next:document.getElementById('aNextName').textContent,time:document.getElementById('aTime').textContent}));
const vid=H.makeVideo('F2-VID',30,330);

async function main(base){
  /* ================= 音声だけのプロジェクト: 末尾のEnterとボタン無効化 ================= */
  head('音声だけのプロジェクト: 最後の音声のあとのEnterは何も起きず、「音声を再生」ボタンも無効（表示・ボタン・Enterが一致）');
  for(const withOut of [false,true]){
    const tag=withOut?'出力画面あり':'出力画面なし';
    const auds=[H.makeAudio('A1',1.2,440),H.makeAudio('A2',1.2,520),H.makeAudio('A3',1.2,600)];
    const {ctx,page}=await mk(base,{audioFiles:auds,project:'音声のみ'});
    const pop=withOut?await H.openOutput(ctx,page):null;
    await page.bringToFront();
    let s=await aState(page);
    check(`${tag}: 音声だけのプロジェクト・未再生: 「音声を再生」は有効、次の音声は1番目`,!s.goA&&s.next!=='（なし）',JSON.stringify(s));
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.getElementById('aCurLbl').textContent.includes('再生中'),null,{timeout:6000}).catch(()=>{});
    await page.keyboard.press('Enter');await page.waitForTimeout(300);
    await page.keyboard.press('Enter');await page.waitForTimeout(300);
    s=await aState(page);
    check(`${tag}: Enterを3回で3番目（最後）の音声が再生中。再生中のEnterは「次の音声へ」（仕様）`,s.name==='A3'&&s.lbl.includes('再生中'),JSON.stringify(s));
    check(`${tag}: 最後の音声の再生中は「次の音声（なし）」で、ボタンも無効`,s.next==='（なし）'&&s.goA,JSON.stringify(s));
    await page.waitForFunction(()=>!document.getElementById('aCurLbl').textContent.includes('再生中'),null,{timeout:8000}).catch(()=>{});
    s=await aState(page);
    check(`${tag}: 最後の音声が自然に終わった: 表示は「次の音声（なし）」・ボタン無効`,s.next==='（なし）'&&s.goA&&!s.lbl.includes('再生中'),JSON.stringify(s));
    await page.keyboard.press('Enter');await page.waitForTimeout(500);await page.keyboard.press('Enter');await page.waitForTimeout(500);
    s=await aState(page);
    check(`${tag}: 終了後にEnterを押しても最後の音声は繰り返し再生されない（終了状態のまま）`,!s.lbl.includes('再生中')&&s.name==='A3',JSON.stringify(s));
    check(`${tag}: 終了後のボタンをクリックしても何も起きない（無効）`,await page.evaluate(()=>{document.getElementById('goA').click();return !document.getElementById('aCurLbl').textContent.includes('再生中')}));
    await ctx.close();
  }

  /* ================= 暗転中の「次へ」・ステージ表示の✕ ================= */
  head('暗転中の「次へ」は1回目が暗転解除に使われる（仕様）／ステージ表示でも同じ／ステージ表示の✕で音声が止まる');
  {
    const {ctx,page}=await mk(base,{files:pngs(3),audioFiles:[H.makeAudio('SA',20,440)],project:'ステージ班'});
    const names=await nameVals(page);
    await page.click('#stageBtn');await page.waitForFunction(()=>document.body.classList.contains('stage'));
    await page.keyboard.press('ArrowRight');check('ステージ表示: →で1番目',await waitCur(page,names[0]));
    await page.keyboard.press('ArrowRight');check('ステージ表示: →で2番目',await waitCur(page,names[1]));
    await page.keyboard.press('b');await waitCur(page,'（暗転）');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    check('ステージ表示: 暗転中の「次へ」は、暗転を保ったままキューだけ進む（表示は暗転のまま・前が2番目になる）',(await cur(page))==='（暗転）'&&(await H.text(page,'#prevName'))===names[1],await cur(page));
    await page.keyboard.press('b');
    check('ステージ表示: Bで暗転を解除すると、暗転中に進んだ3番目が映る',await waitCur(page,names[2]));
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.getElementById('aCurLbl').textContent.includes('再生中'),null,{timeout:6000}).catch(()=>{});
    check('ステージ表示で音声を再生中',(await aState(page)).lbl.includes('再生中'));
    await page.click('#stX',{force:true}).catch(async()=>{await page.evaluate(()=>document.getElementById('stX').click())});
    await page.waitForFunction(()=>!document.body.classList.contains('stage'),null,{timeout:4000}).catch(()=>{});
    await page.waitForTimeout(400);
    const a=await aState(page);
    const playing=await page.evaluate(()=>(window.__aud||[]).length,null);
    check('ステージ表示を✕で閉じても、音声は再生中のまま引き継がれる（再生中の表示・トグルが保たれる）',a.lbl.includes('再生中'),JSON.stringify(a));
    await page.waitForTimeout(600);
    check('✕のあとも、音声は本当に鳴り続けている（時間表示が進む）',await page.evaluate(async()=>{const t=document.getElementById('aTime').textContent;await new Promise(r=>setTimeout(r,1500));return document.getElementById('aTime').textContent!==t}));
    await ctx.close();
  }
  {
    // 操作画面（本番モード）でも暗転中の次へ
    const {ctx,page}=await mk(base,{files:pngs(3),project:'暗転次へ班'});
    const names=await nameVals(page);
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await waitCur(page,names[0]);
    await page.keyboard.press('ArrowRight');await waitCur(page,names[1]);
    await page.keyboard.press('b');await waitCur(page,'（暗転）');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    check('本番モード: 暗転中の「次へ」は、暗転を保ったままキューだけ進む',(await cur(page))==='（暗転）'&&(await H.text(page,'#prevName'))===names[1],await cur(page));
    await page.keyboard.press('b');
    check('本番モード: Bで暗転を解除すると、進んだ先（3番目）が映る',await waitCur(page,names[2]));
    await ctx.close();
  }

  /* ================= 出力画面を複数開く／1つ閉じたときの接続表示 ================= */
  head('「出力画面を開く」は押すたびに新しい出力画面が開く／1つ閉じても、残りがあれば「未接続」と表示しない');
  multi:{
    const {ctx,page}=await mk(base,{files:pngs(3),project:'複数出力班'});
    const names=await nameVals(page);
    const [p1]=await Promise.all([ctx.waitForEvent('page'),page.click('#openOut')]);await p1.waitForLoadState();
    await page.waitForFunction(()=>document.getElementById('status').textContent.includes('接続中'),null,{timeout:15000});
    const [p2]=await Promise.all([ctx.waitForEvent('page',{timeout:6000}).catch(()=>null),page.click('#openOut')]);
    check('2回目に「出力画面を開く」を押すと、新しい出力画面（2つ目）が開く',!!p2);
    if(!p2){await ctx.close();break multi}
    await p2.waitForLoadState();await page.waitForTimeout(1200);
    const [p3]=await Promise.all([ctx.waitForEvent('page',{timeout:6000}).catch(()=>null),page.click('#openOut')]);
    check('3回目も新しい出力画面が開く',!!p3);
    if(p3)await p3.waitForLoadState();
    await page.bringToFront();await page.click('#startBtn');await page.keyboard.press('ArrowRight');await waitCur(page,names[0]);
    await page.waitForTimeout(500);
    const ss=await Promise.all([p1,p2,p3].filter(Boolean).map(outState));
    check('開いた出力画面すべてに同じ画面が映る',ss.every(x=>x.n===1&&x.op===1),JSON.stringify(ss));
    await page.evaluate(()=>{window.__stHist=[];const el=document.getElementById('status');new MutationObserver(()=>window.__stHist.push(el.textContent)).observe(el,{childList:true,characterData:true,subtree:true});setInterval(()=>window.__stHist.push(el.textContent),30)});
    await p1.close();
    await page.waitForTimeout(2500);
    const h=await page.evaluate(()=>window.__stHist);
    check('出力画面を1つ閉じても、残りが接続中なら「未接続」と表示されない（途中経過にも出ない）',!h.some(t=>t.includes('未接続'))&&(await H.text(page,'#status')).includes('接続中'),JSON.stringify([...new Set(h)]));
    await page.keyboard.press('ArrowRight');await waitCur(page,names[1]);await page.waitForTimeout(400);
    check('1つ閉じたあとも、残りの出力画面は操作に追随する',(await outState(p2)).n===1);
    await p2.close();if(p3)await p3.close();
    await page.waitForFunction(()=>document.getElementById('status').textContent.includes('未接続'),null,{timeout:8000}).then(()=>check('すべて閉じると「未接続」になる',true)).catch(()=>check('すべて閉じると「未接続」になる',false,H.text(page,'#status')));
    // 出力画面のURLを直接開いた2つ目（ボタン以外で開いたもの）が残るとき
    const [q1]=await Promise.all([ctx.waitForEvent('page'),page.click('#openOut')]);await q1.waitForLoadState();
    await page.waitForFunction(()=>document.getElementById('status').textContent.includes('接続中'),null,{timeout:15000});
    const q2=await ctx.newPage();await q2.goto(q1.url());await page.waitForTimeout(2500);
    await page.evaluate(()=>{window.__stHist=[]});
    await q1.close();await page.waitForTimeout(2500);
    const h2=await page.evaluate(()=>window.__stHist);
    check('URLを直接開いた出力画面が残っているときも、ボタンで開いた方を閉じて「未接続」にならない',!h2.some(t=>t.includes('未接続'))&&(await H.text(page,'#status')).includes('接続中'),JSON.stringify([...new Set(h2)]));
    await ctx.close();
  }

  /* ================= 次への連打 ================= */
  head('「次へ」の連打: 押した分はすべて数えられる（取りこぼしなし）。末尾の先は暗転、暗転中の次へは解除（仕様）');
  for(const fade of ['0','0.2']){
    for(const mode of ['key','button']){
      const {ctx,page}=await mk(base,{files:pngs(6),project:'連打班',fade});
      const names=await nameVals(page);
      const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
      const press=async n=>{for(let i=0;i<n;i++){if(mode==='key')await page.keyboard.press('ArrowRight');else await page.click('#go',{delay:0})}};
      await press(6);
      check(`フェード${fade}・${mode}: 6回連打で6番目（最後）のキュー`,await waitCur(page,names[5],5000),await cur(page));
      await press(1);
      check(`フェード${fade}・${mode}: 7回目で末尾の先の暗転に届く`,await waitCur(page,'（暗転）',3000),await cur(page));
      await page.waitForTimeout(600);
      let o=await outState(pop);
      check(`フェード${fade}・${mode}: 出力画面も暗転`,o.n===0||o.op===0,JSON.stringify(o));
      await page.keyboard.press('b'); // 終了（暗転中）の「次へ」は何も起きない。解除はB（または前へ）
      check(`フェード${fade}・${mode}: 暗転解除（B）で最後のキューが戻る（仕様）`,await waitCur(page,names[5],3000),await cur(page));
      await page.keyboard.press('b');await page.waitForTimeout(300);await page.keyboard.press('b');await page.waitForTimeout(700);
      o=await outState(pop);
      check(`フェード${fade}・${mode}: さらに2回（暗転→解除）。操作画面と出力画面の表示が一致`,(await cur(page))===names[5]&&o.n===1&&o.op===1,`${await cur(page)} ${JSON.stringify(o)}`);
      await ctx.close();
    }
  }
  {
    // 10回を間隔なしで連打（操作画面）: 数えどおり、6番目→暗転→解除→暗転→解除
    const {ctx,page}=await mk(base,{files:pngs(6),project:'連打10',fade:'0'});
    const names=await nameVals(page);
    const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await Promise.all(Array.from({length:10},()=>page.keyboard.press('ArrowRight')));
    await page.waitForTimeout(1200);
    const o=await outState(pop);
    check('10回の同時連打: 6番目→終了（暗転中）で止まり、それ以降の「次へ」は何も起きない。出力画面の表示（黒）が一致',(await cur(page))==='（暗転）'&&(o.n===0||o.op===0),`${await cur(page)} ${JSON.stringify(o)}`);
    // 出力画面側のキー連打
    await pop.bringToFront();
    await Promise.all(Array.from({length:3},()=>pop.keyboard.press('ArrowLeft')));
    await page.waitForTimeout(1000);
    check('出力画面のキー連打（←3回）も取りこぼされず、操作画面に反映される（終了（暗転中）から6番目→5番目→4番目）',(await cur(page))===names[3],await cur(page));
    await ctx.close();
  }

  /* ================= ロック箇所のクリック ================= */
  head('本番中、グレーアウトしたロック箇所（ファイル追加・プロジェクト選択・削除など）のクリックは、次へ／前へにならない');
  {
    const {ctx,page}=await mk(base,{files:pngs(4),project:'ロック班'});
    const names=await nameVals(page);
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');await waitCur(page,names[1]);
    const sels=['#projSel','#projNew','#projRen','#projDel','#exportBtn','#homeBtn','[data-add=s]','[data-add=a]','[data-sp]','.left>section:nth-of-type(1)>h2','#list-s .item input','#list-s .item .badge','#list-s .item .grip','#list-s .item .ops button:nth-child(2)'];
    let moved=[];
    for(const sel of sels){
      const pt=await page.evaluate(s=>{const e=document.querySelector(s);if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}},sel);
      if(!pt)continue;
      for(const b of ['left','right']){await page.mouse.click(pt.x,pt.y,{button:b});await page.waitForTimeout(120)}
      if((await cur(page))!==names[1])moved.push(sel+'→'+await cur(page));
    }
    check('ロック箇所を左クリック・右クリックしても、本番の表示位置は動かない',moved.length===0,moved.join(' / '));
    check('本番モードのまま（ロック箇所のクリックで終了・暗転・ダイアログにならない）',await page.evaluate(()=>document.body.classList.contains('live')&&!document.getElementById('mdl')&&!document.getElementById('black').classList.contains('on')));
    await ctx.close();
  }

  /* ================= 出力画面のEsc ================= */
  head('出力画面でもEscで本番を終了できる（操作画面のEscと同じ）。左クリック=次へ・右クリック=前へは変えない');
  {
    const {ctx,page}=await mk(base,{files:pngs(3),audioFiles:[H.makeAudio('EA',20,440)],project:'Esc班'});
    const names=await nameVals(page);
    const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');await page.keyboard.press('ArrowRight');await waitCur(page,names[0]);
    await page.keyboard.press('Enter');await page.waitForFunction(()=>document.getElementById('aCurLbl').textContent.includes('再生中'),null,{timeout:6000}).catch(()=>{});
    await pop.bringToFront();await pop.mouse.click(300,300);await waitCur(page,names[1]);
    await pop.mouse.click(300,300,{button:'right'});check('出力画面: 右クリックで前へ（従来どおり）',await waitCur(page,names[0]));
    await pop.keyboard.press('Escape');
    check('出力画面でEscを押すと本番が終了する',await page.waitForFunction(()=>!document.body.classList.contains('live'),null,{timeout:4000}).then(()=>true).catch(()=>false));
    await page.waitForTimeout(500);
    const o=await outState(pop),a=await aState(page);
    check('Escで終了すると、出力画面は暗転し、音声も止まる',(o.n===0||o.op===0)&&!a.lbl.includes('再生中'),JSON.stringify([o,a]));
    await pop.keyboard.press('Escape');await page.waitForTimeout(300);
    check('本番モードでないとき、出力画面のEscは何も起こさない',await page.evaluate(()=>!document.body.classList.contains('live')));
    await ctx.close();
  }

  /* ================= 本番終了時の状態リセット・S停止後の時間表示 ================= */
  head('本番を暗転のまま終了しても状態が残らない（開始前に戻る）／S停止後も曲の長さと位置が表示される');
  {
    const {ctx,page}=await mk(base,{files:pngs(4),audioFiles:[H.makeAudio('RA',4,440)],project:'リセット班'});
    const names=await nameVals(page);
    const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    for(let i=0;i<3;i++)await page.keyboard.press('ArrowRight');await waitCur(page,names[2]);
    await page.keyboard.press('b');await waitCur(page,'（暗転）');
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.body.classList.contains('live'),null,{timeout:4000});
    await page.waitForTimeout(500);
    let st=await page.evaluate(()=>({prev:document.getElementById('prevName').textContent,cur:document.getElementById('curName').textContent,black:document.getElementById('black').classList.contains('on')}));
    check('暗転のまま終了: 前のキューの名前が残らない（開始前の状態）',st.prev==='（なし）'&&st.cur==='—',JSON.stringify(st));
    await page.keyboard.press('b');await page.waitForTimeout(500);
    const o1=await outState(pop);
    check('終了後に B を押しても、古い最後のキューが出力画面に戻らない（出力は黒のまま）',o1.n===0||o1.op===0,JSON.stringify(o1));
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    check('スタートし直すと、1番目のキューから始まる',await waitCur(page,names[0]));
    await page.keyboard.press('ArrowRight');await waitCur(page,names[1]);
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.body.classList.contains('live'),null,{timeout:4000});
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    check('表示中（暗転でない）に終了した場合も、再スタートは1番目から（編集画面に位置が残らない）',await waitCur(page,names[0]));
    // S停止後の表示
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.body.classList.contains('live'),null,{timeout:4000});
    for(const withOut of [true,false]){
      if(!withOut){await pop.close();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('未接続'),null,{timeout:8000}).catch(()=>{})}
      await page.bringToFront();
      await page.click('#list-a .item .ops button:first-child');
      await page.waitForFunction(()=>document.getElementById('aCurLbl').textContent.includes('再生中'),null,{timeout:6000});
      await page.waitForFunction(()=>!document.getElementById('aSeek').disabled&&/^0:0[1-9] \//.test(document.getElementById('aTime').textContent),null,{timeout:8000}).catch(()=>{});
      await page.waitForTimeout(1300); // 前の周回の表示が残っていないよう、再生が実際に進むのを待つ
      await page.keyboard.press('s');await page.waitForTimeout(500);
      
      const a=await aState(page);
      check(`${withOut?'出力画面あり':'出力画面なし'}: Sで停止したあとも、曲の長さと止めた位置が表示される（0:00 / 0:00 に戻らない）`,/^0:0[1-9] \/ 0:0[34]$/.test(a.time),a.time);
    }
    await ctx.close();
  }

  /* ================= 動画スライダーのシーク後の再生継続 ================= */
  head('動画スライダーでシークしても、再生が続く（先頭=ちょうど0を含む。編集画面のプレビュー・本番の出力画面）');
  if(vid){
    for(const live of [false,true]){
      const {ctx,page}=await mk(base,{files:[vid],project:'シーク班'});
      const pop=live?await H.openOutput(ctx,page):null;
      await page.bringToFront();
      if(live){await page.click('#startBtn');await page.keyboard.press('ArrowRight')}else await page.click('#list-s .item .ops button');
      await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.currentTime>1.5&&!v.paused},null,{timeout:10000});
      await page.evaluate(()=>{window.__pauseOnSeek=true});
      if(pop)await pop.evaluate(()=>{window.__pauseOnSeek=true});
      const sk=await page.evaluate(()=>{const r=document.getElementById('vSeek').getBoundingClientRect();return {l:r.left,y:r.top+r.height/2,w:r.width}});
      for(const frac of [0,0.3,0]){
        const cv=await page.evaluate(()=>+document.getElementById('vSeek').value/1000);
        await page.mouse.move(sk.l+sk.w*cv,sk.y);await page.mouse.down();
        await page.mouse.move(sk.l+sk.w*frac+(frac===0?-30:0),sk.y,{steps:5});await page.mouse.up();
        await page.waitForTimeout(150);
        const t0=await page.evaluate(()=>document.querySelector('#pvLayer video').currentTime);
        await page.waitForTimeout(1500);
        const r=await page.evaluate(()=>{const v=document.querySelector('#pvLayer video');return {t:v.currentTime,p:v.paused}});
        check(`${live?'本番':'編集'}: スライダーを${frac===0?'先頭（0）':'3割あたり'}へシーク → 1.5秒後も再生が進んでいる`,!r.p&&r.t>t0+0.8,JSON.stringify({t0,...r}));
        if(pop){
          const ro=await pop.evaluate(()=>{const v=document.querySelector('#layer video');return v?{t:v.currentTime,p:v.paused}:null});
          check(`本番: 出力画面の動画も、シーク後に再生が続く（お客さん側の画面が止まらない）`,!!ro&&!ro.p&&ro.t>0.8,JSON.stringify(ro));
        }
      }
      // 一時停止中のシークは、止めたまま
      await page.evaluate(()=>{window.__pauseOnSeek=false});
      await page.click('#vToggle');await page.waitForTimeout(300);
      await page.evaluate(()=>{window.__pauseOnSeek=true});
      const cv=await page.evaluate(()=>+document.getElementById('vSeek').value/1000);
      await page.mouse.move(sk.l+sk.w*cv,sk.y);await page.mouse.down();await page.mouse.move(sk.l+sk.w*0.5,sk.y,{steps:4});await page.mouse.up();
      await page.waitForTimeout(800);
      const r2=await page.evaluate(()=>document.querySelector('#pvLayer video').paused);
      check(`${live?'本番':'編集'}: 一時停止していたときのシークは、止めたまま（勝手に再生しない）`,r2===true);
      await ctx.close();
    }
  }

  /* ================= ドラッグ並べ替え ================= */
  head('ドラッグ並べ替え: 行の中央付近へのドロップはその行の位置に入る（先頭行の中央=先頭）／ドラッグ中のEscはキャンセル');
  {
    const {ctx,page}=await mk(base,{files:pngs(3),project:'並べ替え班'});
    const drag=async(from,to,fy,esc)=>page.evaluate(([from,to,fy,esc])=>{
      const items=[...document.querySelectorAll('#list-s .item')];
      const src=items[from],dst=items[to];
      src.querySelector('.grip').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));
      const dt=new DataTransfer();
      src.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dt}));
      const r=dst.getBoundingClientRect(),y=r.top+r.height*fy;
      dst.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt,clientY:y,clientX:r.left+20}));
      const ind=dst.classList.contains('ins-after')?'after':dst.classList.contains('ins-before')?'before':'';
      if(esc)document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      dst.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientY:y,clientX:r.left+20}));
      src.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:dt}));
      return ind;
    },[from,to,fy,esc]);
    const order=async()=>(await nameVals(page));
    const base0=await order();
    await drag(2,0,0.5,false);await page.waitForTimeout(500);
    let o=await order();
    check('3番目を先頭行の中央にドロップ → 先頭になる（2番目にならない）',o[0]===base0[2]&&o[1]===base0[0]&&o[2]===base0[1],JSON.stringify(o));
    await drag(2,0,0.9,false);await page.waitForTimeout(500);
    o=await order();
    check('先頭行の下寄り（下端）にドロップ → その行の後ろ（2番目）に入る',o[1]===base0[1]&&o[0]===base0[2],JSON.stringify(o));
    const b2=await order();
    await drag(2,0,0.1,false);await page.waitForTimeout(500);
    o=await order();
    check('先頭行の上寄りにドロップ → 先頭の前（先頭）に入る',o[0]===b2[2],JSON.stringify(o));
    const b3=await order();
    const ind=await drag(0,2,0.5,false);await page.waitForTimeout(500);
    o=await order();
    check('下へ動かすとき、最後の行の中央にドロップ → 最後に入る',o[2]===b3[0],JSON.stringify(o));
    const b4=await order();
    await drag(2,0,0.1,true);await page.waitForTimeout(500);
    o=await order();
    check('ドラッグ中にEscを押すとキャンセルされ、並びは変わらない（その時点の挿入位置で確定しない）',JSON.stringify(o)===JSON.stringify(b4),JSON.stringify(o)+' / '+JSON.stringify(b4));
    await drag(2,0,0.1,false);await page.waitForTimeout(500);
    o=await order();
    check('Escでキャンセルしたあと、次のドラッグは通常どおり並べ替えできる',o[0]===b4[2],JSON.stringify(o));
    await ctx.close();
  }

  /* ================= ダイアログのEnter ================= */
  head('ダイアログのEnter: 名前入力欄のEnterは確定（標準どおり）／削除など危険な確認はEnterで実行しない');
  {
    const ctx=await newCtx();const page=await ctx.newPage();const st={errors:[]};page.on('pageerror',e=>st.errors.push(e.message));
    await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
    await page.click('.pnew');await page.waitForSelector('#mdl input[name=v]');
    await page.fill('#mdl input[name=v]','Enter作成班');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>!document.getElementById('mdl')&&document.querySelectorAll('.pcard').length>=1,null,{timeout:5000}).catch(()=>{});
    check('作成ダイアログ: 名前入力欄でEnter → そのまま作成される（フォームの標準挙動）',(await page.$$('.pcard')).length===1&&(await H.text(page,'.pcard .pn'))==='Enter作成班');
    await page.click('.pcard .del');await page.waitForSelector('#mdl');
    await page.keyboard.press('Enter');await page.waitForTimeout(500);
    check('削除ダイアログ: Enterだけでは削除されない（初期フォーカスはキャンセル＝Enterはキャンセルになる）',(await page.$$('.pcard')).length===1,String((await page.$$('.pcard')).length));
    await page.waitForTimeout(300);
    await ctx.close();
  }

  /* ================= 使い方の案内 ================= */
  head('ホームの使い方案内・対応形式・出力画面とステージ表示の違い・0件ホームの読みやすさ');
  {
    const ctx=await newCtx();const page=await ctx.newPage();const st={errors:[]};page.on('pageerror',e=>st.errors.push(e.message));
    await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
    const sm=await page.evaluate(()=>{const s=document.querySelector('#howto summary');const r=s.getBoundingClientRect();return {h:r.height,w:r.width,t:s.textContent,open:document.getElementById('howto').open}});
    check('プロジェクト0件のホーム: 「使い方」の見出しが目立つ位置に表示される（画面に収まるよう、最初は閉じている）',sm.h>=44&&sm.w>200&&/使い方/.test(sm.t)&&!sm.open,JSON.stringify(sm));
    await page.click('#howto summary');
    const g=await page.evaluate(()=>{const d=document.getElementById('howto');return {open:d.open,text:d.textContent,vis:d.getBoundingClientRect().height>0}});
    check('「使い方」を開くと、説明が読める',g.open&&g.vis);
    check('使い方: アプリの説明・「班」・「提出ファイル」がzipであること',/ショーケース/.test(g.text)&&/班（プロジェクト）/.test(g.text)&&/提出ファイル/.test(g.text)&&/zip/.test(g.text));
    check('使い方: 本番の回し方（出力画面を開く→スタート→クリックで進む）',/出力画面を開く/.test(g.text)&&/スタート/.test(g.text)&&/クリック/.test(g.text));
    check('使い方: 「出力画面を開く」と「ステージ表示」の違いの説明',/出力画面を開く[\s\S]*別ウィンドウ/.test(g.text)&&/ステージ表示[\s\S]*全画面/.test(g.text));
    check('使い方: 対応形式（拡張子）の一覧',/PNG/.test(g.text)&&/MP4/.test(g.text)&&/MP3/.test(g.text));
    const ctr=await page.evaluate(()=>{
      const lum=c=>{const m=c.match(/[\d.]+/g).map(Number);const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(m[0])+0.7152*f(m[1])+0.0722*f(m[2])};
      const e=document.getElementById('homeEmpty');const bg=getComputedStyle(e).backgroundColor,fg=getComputedStyle(e).color;
      const a=lum(fg),b=lum(bg);return {hidden:e.hidden,ratio:(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05),fg,bg}});
    check('0件ホームの案内文は読みやすいコントラスト（4.5以上）で表示される',!ctr.hidden&&ctr.ratio>=4.5,JSON.stringify(ctr));
    await page.click('.pnew');await page.waitForSelector('#mdl input[name=v]');await page.fill('#mdl input[name=v]','案内班');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>!document.getElementById('mdl')&&document.querySelectorAll('.pcard').length>=1);
    await page.click('#howto summary');
    check('プロジェクトがあるホーム: 使い方は開閉できる（もう一度押すと閉じる）',await page.evaluate(()=>!document.getElementById('howto').open));
    await page.evaluate(()=>document.querySelector('.pcard .open').click());await page.waitForFunction(()=>!document.body.classList.contains('home'));
    const t=await page.evaluate(()=>[...document.querySelectorAll('.drop')].map(d=>d.textContent).join('|'));
    check('画面キュー・音声キューの欄に、対応形式が表示される',/PNG/.test(t)&&/MP4/.test(t)&&/MP3/.test(t),t);
    const tt=await page.evaluate(()=>({o:document.getElementById('openOut').title,s:document.getElementById('stageBtn').title}));
    check('「出力画面を開く」「ステージ表示」のボタンに、違いが分かるツールチップがある',/別ウィンドウ/.test(tt.o)&&/全画面/.test(tt.s),JSON.stringify(tt));
    await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'));
    const ex=await page.evaluate(()=>document.querySelector('.pcard .exp').title);
    check('ホームの「書き出し」ボタンに説明（提出用ファイル zip）がある',/zip/.test(ex),ex);
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
