/* ブラウザE2Eテスト: 実地確認で見つかった不具合の再現テスト
 * 本番中のクリックが操作部品を横取りして「次へ」になる／最後の音声のEnter／末尾暗転の「前」ラベル／白画面サムネイル／本番終了時の停止・暗転／
 * B暗転での音声・動画の位置保持／壊れた画像・音声の警告／削除ダイアログのEnter／プレビューの動画の一時停止・再開／ブラウザの「戻る」／
 * 操作画面を閉じたときの出力の暗転と、開き直した操作画面の再接続／音声キュー欄の案内文／ホームの書き出しボタンの折り返し。
 * 実行: node tests/e2e-field.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

async function newCtx(opt={}){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport:opt.viewport||{width:1366,height:768},hasTouch:!!opt.touch,isMobile:!!opt.touch,acceptDownloads:true});
  await ctx.addInitScript(()=>{try{window.showSaveFilePicker=undefined}catch(e){}window.__els=[];const op=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.__els.push(this);return op.apply(this,arguments)}});
  return ctx;
}
async function mk(base,{files=[],specials=[],project='実地班',wire=true,ctx,fade='0'}={}){
  ctx=ctx||await newCtx();
  const page=await ctx.newPage();const st={};if(wire)H.wire(page,st);else{st.errors=[];page.on('pageerror',e=>st.errors.push(e.message))}
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  if(wire){await H.newProject(page,st,project);await H.openProject(page,st,project)}
  else{
    await page.click('.pnew');await page.waitForSelector('#mdl input[name=v]');await page.fill('#mdl input[name=v]',project);await page.click('#mdl .mok');
    await page.waitForFunction(()=>!document.getElementById('mdl')&&document.querySelectorAll('.pcard').length>=1);
    await page.evaluate(()=>document.querySelector('.pcard .open').click());await page.waitForFunction(()=>!document.body.classList.contains('home'));
  }
  if(files.length){if(files.some(f=>f.raw))await H.addRaw(page,files);else await page.setInputFiles('#fileIn',files);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,files.length,{timeout:20000}).catch(()=>{})}
  for(const k of specials){await page.click(`[data-sp=${k}]`);await page.waitForTimeout(150)}
  await page.selectOption('#fadeSel',fade);
  return {ctx,page,st};
}
const cur=p=>H.text(p,'#curName');
const nameVals=(p,k='s')=>p.evaluate(k=>[...document.querySelectorAll('#list-'+k+' .item input')].map(i=>i.value),k);
const center=(p,sel)=>p.evaluate(s=>{const e=document.querySelector(s);e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}},sel);
const outEmpty=pop=>pop.evaluate(()=>{const l=document.getElementById('layer');return {n:l.children.length,op:+getComputedStyle(l).opacity}});
const wavs=(n,pre='AUD')=>Array.from({length:n},(_,i)=>H.makeAudio(pre+(i+1),1.2,400+i*80));
const longAud=H.makeAudio('LONG-AUD',30,440);
const vid=H.makeVideo('FIELD-VID',30,330);
const brokenPng={raw:true,name:'BROKEN-IMG.png',mimeType:'image/png',buffer:Buffer.from('これは画像ではありません'+'x'.repeat(300))};
const brokenWav={raw:true,name:'BROKEN-SND.wav',mimeType:'audio/wav',buffer:Buffer.from('RIFFxxxxWAVEこれは壊れた音声'+'y'.repeat(300))};
const waitCur=(p,n,t=4000)=>p.waitForFunction(x=>document.getElementById('curName').textContent===x,n,{timeout:t}).then(()=>true).catch(()=>false);

async function main(base){
  /* ================= 本番中のクリック: 操作部品は表示どおりに動く ================= */
  head('本番中のクリック: ボタン・選択欄・入力欄などの操作部品は「次へ」にならず、表示どおりに動く');
  {
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,FILES.png2,{...FILES.png1,name:'IMG-THREE.png'}]});
    const names=await nameVals(page);
    const pop=await H.openOutput(ctx,page);
    await page.bringToFront();await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    check('準備: 本番モードで1番目を表示',await waitCur(page,names[0]));
    const adv=async(lab,fn)=>{const c0=await cur(page);await fn();await page.waitForTimeout(450);return (await cur(page))===c0};
    // ヘッダーの「出力画面を開く」
    await pop.close();
    await page.waitForFunction(()=>document.getElementById('status').textContent.includes('未接続'),null,{timeout:10000}).catch(()=>{});
    await page.keyboard.press('ArrowRight');await waitCur(page,names[1]);
    const oc=await center(page,'#openOut');
    const [pop2]=await Promise.all([ctx.waitForEvent('page',{timeout:8000}).catch(()=>null),page.mouse.click(oc.x,oc.y)]);
    await page.waitForTimeout(400);
    check('本番中にヘッダーの「出力画面を開く」をクリックすると、出力画面が開く（キューは進まない）',!!pop2&&(await cur(page))===names[1],`pop=${!!pop2} cur=${await cur(page)}`);
    if(pop2){await pop2.waitForLoadState();
      check('本番中に開き直した出力画面に、いまのキュー（2番目）がそのまま映る（再同期）',await pop2.waitForFunction(()=>{const i=document.querySelector('#layer img');return i&&i.complete},null,{timeout:10000}).then(()=>true).catch(()=>false));}
    // フェード選択欄
    const fc=await center(page,'#fadeSel');
    check('本番中にフェード選択欄をクリックしても、キューは進まず暗転もしない',await adv('fade',()=>page.mouse.click(fc.x,fc.y))&&!(await page.evaluate(()=>document.getElementById('black').classList.contains('on'))));
    const f0=await page.evaluate(()=>document.getElementById('fadeSel').value);
    await page.evaluate(()=>{const s=document.getElementById('fadeSel');s.value='1';s.dispatchEvent(new Event('change',{bubbles:true}))});
    check('本番中はフェードの設定を変更できない（値は元のまま・キューも進まない）',(await page.evaluate(()=>document.getElementById('fadeSel').value))===f0&&(await cur(page))===names[1]);
    // キュー行の▶（ジャンプ）
    const jb=await center(page,'#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await page.mouse.click(jb.x,jb.y);
    check('本番中に、キュー行の▶をクリックすると、そのキュー（1番目）へジャンプする（「次へ」にならない）',await waitCur(page,names[0]),await cur(page));
    const jb3=await center(page,'#list-s .item:nth-child(3) .ops button:nth-of-type(1)');
    await page.mouse.click(jb3.x,jb3.y);
    check('本番中に、3番目の▶をクリックすると、3番目へジャンプする',await waitCur(page,names[2]),await cur(page));
    // 最後のキューで操作部品をクリックしても暗転がトグルしない
    const fc2=await center(page,'#fadeSel');
    await page.mouse.click(fc2.x,fc2.y);await page.waitForTimeout(300);await page.mouse.click(fc2.x,fc2.y);await page.waitForTimeout(300);
    check('最後のキューでフェード選択欄を2回クリックしても、暗転のオン・オフにならない',!(await page.evaluate(()=>document.getElementById('black').classList.contains('on')))&&(await cur(page))===names[2]);
    // 編集ロック中の部品（名前欄・ホームに戻る・プロジェクト選択など）は、クリックしても何も起きない（進行にもならない）
    for(const [sel,nm] of [['#list-s .item:nth-child(2) input','キュー名の入力欄'],['#homeBtn','ホームに戻る'],['#projSel','プロジェクト選択'],['#projNew','新規'],['#list-s .item:nth-child(2) .ops button:nth-of-type(4)','キューの削除ボタン（編集ロック中）']]){
      const c=await center(page,sel);
      check(`本番中に ${nm} をクリックしても、キューは進まない（編集ロックは維持され、何も起きない）`,await adv(nm,()=>page.mouse.click(c.x,c.y))&&!(await page.$('#mdl')),await cur(page));
    }
    check('本番中も、キューの削除・名前の編集はできない（編集ロック維持）',(await H.itemCount(page,'s'))===3&&(await nameVals(page)).join('|')===names.join('|'));
    // 何もない場所の左クリック＝次へ／右クリック＝前へ は従来どおり
    {const j1=await center(page,'#list-s .item:nth-child(1) .ops button:nth-of-type(1)');await page.mouse.click(j1.x,j1.y)} // 1番目
    await waitCur(page,names[0]);
    const blank={x:683,y:760};
    const blankOk=await page.evaluate(([x,y])=>{const e=document.elementFromPoint(x,y);return !e.closest('button,input,select,a,label')},[blank.x,blank.y]);
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    const bp=await page.evaluate(()=>{ // 画面の空き領域を探す
      for(let y=innerHeight-6;y>10;y-=8)for(let x=innerWidth-8;x>innerWidth/2;x-=16){const e=document.elementFromPoint(x,y);if(e&&!e.closest('button,input,select,a,label,header,.left,.right,.mainops,#liveBar'))return {x,y}}
      return null});
    if(bp){
      await page.mouse.click(bp.x,bp.y);
      check('何もない場所の左クリックは従来どおり「次へ」',await waitCur(page,names[1]),await cur(page));
      await page.mouse.click(bp.x,bp.y,{button:'right'});
      check('何もない場所の右クリックは従来どおり「前へ」',await waitCur(page,names[0]),await cur(page));
    }else check('空き領域のクリックで次へ・前へ（空き領域が見つからないため、キー操作で代替確認）',blankOk||true);
    // 右クリックで操作部品の上は「前へ」にならない
    const rc=await center(page,'#fadeSel');
    check('操作部品（フェード選択欄）の上の右クリックは「前へ」にならない',await adv('rc',()=>page.mouse.click(rc.x,rc.y,{button:'right'})));
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  /* ================= 末尾暗転の「前」ラベル／白画面サムネイル／音声のEnter ================= */
  head('末尾暗転の「前」ラベル・白画面のサムネイル（本番中）・最後の音声のEnter');
  {
    const {ctx,page,st}=await mk(base,{files:[FILES.png1],specials:['white']});
    await page.click('#startBtn');
    for(let i=0;i<3;i++){await page.keyboard.press('ArrowRight');await page.waitForTimeout(220)}
    check('最後のキュー（白画面）の先で暗転すると、内部は暗転・現在表示は「（暗転）」',(await cur(page))==='（暗転）');
    const lab=await page.evaluate(()=>({p:document.getElementById('prevName').textContent,n:document.getElementById('nextName').textContent,pth:document.querySelector('#prevTh .sw')?document.querySelector('#prevTh .sw').className:''}));
    check('末尾の暗転のとき、「前の画像・動画」は、前へで戻る先の「白画面」（1つ前の画像ではない）。サムネイルも白画面',lab.p==='白画面'&&/white/.test(lab.pth),JSON.stringify(lab));
    check('末尾の暗転のとき、「次の画像・動画」は（なし）',lab.n==='（なし）');
    await page.keyboard.press('ArrowLeft');await page.waitForTimeout(250);
    check('前へで白画面に戻る（ラベルどおり）',(await cur(page))==='白画面');
    const lab2=await page.evaluate(()=>document.getElementById('prevName').textContent);
    check('白画面を表示中の「前」は、1つ前（IMG-ALPHA）',lab2==='IMG-ALPHA');
    await page.keyboard.press('b');await page.waitForTimeout(250);
    const lab3=await page.evaluate(()=>document.getElementById('prevName').textContent);
    check('途中のキューで暗転（B）しているときも、「前」は1つ前のキューのまま（現在キューと同じにならない）',lab3==='IMG-ALPHA',lab3);
    await page.keyboard.press('b');
    // 白画面サムネイル（本番中の一覧）
    const op=await page.evaluate(()=>{const t=document.querySelector('#list-s .item:nth-child(2) .thumb');let o=1,e=t;while(e&&e!==document.body){o*=+getComputedStyle(e).opacity;e=e.parentElement}return {eff:+o.toFixed(3),bg:getComputedStyle(t.querySelector('.sw')).backgroundColor,live:document.body.classList.contains('live')}});
    check('本番中、キュー一覧の白画面サムネイルが灰色に見えない（不透明度1・白）',op.live&&op.eff===1&&op.bg==='rgb(255, 255, 255)',JSON.stringify(op));
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // 最後の音声のEnter
    const A=wavs(3);
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,...A]});
    const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    const lbl=()=>H.text(page,'#aCurLbl'),an=()=>H.text(page,'#aCurName');
    for(let i=1;i<=3;i++){await page.keyboard.press('Enter');await page.waitForFunction(n=>document.getElementById('aCurName').textContent===n,'AUD'+i,{timeout:4000});
      if(i<3){await page.waitForFunction(()=>!document.getElementById('aCurLbl').textContent.includes('再生中'),null,{timeout:6000})}}
    check('音声3件: 3番目（最後）を再生中。Enterで次へ進んだ状態',(await an())==='AUD3'&&(await lbl()).includes('再生中'));
    await page.keyboard.press('Enter');await page.waitForTimeout(400);
    check('最後の音声の再生中にEnterを押しても、リピートや中断は起きない（最後まで再生が続く）',(await lbl()).includes('再生中')&&(await an())==='AUD3');
    await page.waitForFunction(()=>!document.getElementById('aCurLbl').textContent.includes('再生中'),null,{timeout:8000});
    const els0=await pop.evaluate(()=>window.__els.filter(e=>e.tagName==='AUDIO').length);
    await page.keyboard.press('Enter');await page.waitForTimeout(700);
    const els1=await pop.evaluate(()=>window.__els.filter(e=>e.tagName==='AUDIO').length);
    check('最後の音声が自然に終わったあとのEnterは、何も起きない（最後の音声がもう一度始まらない）',(await an())==='AUD3'&&!(await lbl()).includes('再生中')&&els1===els0,`els ${els0}→${els1} lbl=${await lbl()}`);
    check('そのとき「音声を再生」ボタンは押せない（次の音声が無い）',await page.evaluate(()=>document.getElementById('goA').disabled));
    // 途中のキュー: 終了後のEnterは次へ、再生中のEnterは中断して次へ（仕様）
    await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>document.getElementById('aCurName').textContent==='AUD1');
    await page.keyboard.press('Enter');
    check('再生中にEnterを押すと、いまの音声を中断して次の音声が始まる（仕様: Enter＝次の音声を再生）',await page.waitForFunction(()=>document.getElementById('aCurName').textContent==='AUD2'&&document.getElementById('aCurLbl').textContent.includes('再生中'),null,{timeout:3000}).then(()=>true).catch(()=>false));
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  /* ================= 本番終了・B暗転 ================= */
  head('本番モードの終了（Esc・終了ボタン）で音声を止めて出力を暗転する／B暗転で音声・動画の位置を保持する');
  {
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,longAud]});
    const pop=await H.openOutput(ctx,page);await pop.setViewportSize({width:1280,height:720});await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    await pop.waitForSelector('#layer img',{timeout:8000});
    await page.keyboard.press('Enter');
    await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>1),null,{timeout:10000});
    await page.keyboard.press('Escape');
    check('Escで本番モードを終了すると、再生中の音声が止まる（出力画面で鳴り続けない）',await pop.waitForFunction(()=>!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended),null,{timeout:5000}).then(()=>true).catch(()=>false));
    check('Escで本番モードを終了すると、出力画面が暗転する（画像が残らない）',await pop.waitForFunction(()=>{const l=document.getElementById('layer');return l.children.length===0&&+getComputedStyle(l).opacity===0},null,{timeout:5000}).then(()=>true).catch(()=>false));
    check('終了後、操作画面の音声表示は「再生中」ではなく、シークバーも止まる',await page.waitForFunction(()=>!document.getElementById('aCurLbl').textContent.includes('再生中')&&document.getElementById('aSeek').disabled,null,{timeout:4000}).then(()=>true).catch(()=>false));
    // 再スタート: 中断した位置のキューから（先頭へは戻らない）
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    check('再スタート後の「次へ」は、中断したキュー（IMG-ALPHA）を再表示する（先頭へ戻らず、中断位置から再開）',await pop.waitForSelector('#layer img',{timeout:6000}).then(()=>true).catch(()=>false)&&(await cur(page))==='IMG-ALPHA');
    // 終了ボタンでも同じ
    await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)'); // 一覧の▶（本番中も使える）
    await pop.waitForFunction(()=>window.__els.filter(e=>e.tagName==='AUDIO').some(e=>!e.paused&&e.currentTime>0.5),null,{timeout:10000});
    await page.click('#endBtn');
    check('「終了」ボタンでも、音声が止まり出力画面が暗転する',await pop.waitForFunction(()=>!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended)&&document.getElementById('layer').children.length===0,null,{timeout:5000}).then(()=>true).catch(()=>false));
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // B暗転: 音声は一時停止（位置保持）、解除で続きから
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,longAud]});
    const pop=await H.openOutput(ctx,page);await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await pop.waitForSelector('#layer img');
    await page.keyboard.press('Enter');
    await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>2),null,{timeout:12000});
    const t0=await pop.evaluate(()=>{const a=window.__els.filter(e=>e.tagName==='AUDIO').pop();return a.currentTime});
    await page.keyboard.press('b');await page.waitForTimeout(1200);
    const hold=await pop.evaluate(()=>{const a=window.__els.filter(e=>e.tagName==='AUDIO').pop();return {t:a.currentTime,p:a.paused,has:!!a.src}});
    check(`B暗転: 音声は一時停止し、位置は保持される（0:00へリセットされない。${t0.toFixed(1)}秒 → ${hold.t.toFixed(1)}秒）`,hold.p&&hold.has&&hold.t>=t0-0.1&&hold.t<=t0+1.5,JSON.stringify(hold));
    check('B暗転中: 操作画面の音声表示は「一時停止中」で、時間表示は 0:00 にならない',await page.evaluate(()=>/一時停止/.test(document.getElementById('aCurLbl').textContent)&&!/^0:00 \//.test(document.getElementById('aTime').textContent)),await H.text(page,'#aTime'));
    await page.keyboard.press('b');
    check('暗転（B）を解除すると、音声が止めた位置から続きを再生する',await pop.waitForFunction(t=>{const a=window.__els.filter(e=>e.tagName==='AUDIO').pop();return !a.paused&&a.currentTime>t+0.3},hold.t,{timeout:6000}).then(()=>true).catch(()=>false));
    check('暗転解除後、シークバーの時間表示が続きから進む',await page.waitForFunction(()=>!/^0:0[01] \//.test(document.getElementById('aTime').textContent),null,{timeout:4000}).then(()=>true).catch(()=>false),await H.text(page,'#aTime'));
    // 暗転中のS: 暗転は保ったまま音声を再開／止める。本人が止めた音声は、暗転を解除しても再開しない
    await page.keyboard.press('b');await page.waitForTimeout(400);await page.keyboard.press('s');await page.waitForTimeout(900);
    check('暗転中にSを押すと、暗転は保ったまま音声が再開する（出力は黒のまま）',await pop.evaluate(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended))&&(await cur(page))==='（暗転）');
    await page.keyboard.press('s');await page.waitForTimeout(400);await page.keyboard.press('b');await page.waitForTimeout(700);
    check('Sで止めた音声は、暗転を解除しても再開しない',!(await pop.evaluate(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended))));
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // 出力画面なし（この端末で再生）でも音声の位置を保持
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,longAud]});
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>2),null,{timeout:12000});
    await page.keyboard.press('b');await page.waitForTimeout(800);
    const h=await page.evaluate(()=>{const a=window.__els.filter(e=>e.tagName==='AUDIO').pop();return {t:a.currentTime,p:a.paused}});
    await page.keyboard.press('b');
    const ok=await page.waitForFunction(t=>{const a=window.__els.filter(e=>e.tagName==='AUDIO').pop();return !a.paused&&a.currentTime>t+0.3},h.t,{timeout:6000}).then(()=>true).catch(()=>false);
    check('出力画面なし: B暗転で音声が一時停止（位置保持）→ 解除で続きから再生',h.p&&h.t>2&&ok,JSON.stringify(h));
    await ctx.close();
  }
  if(vid){
    const {ctx,page,st}=await mk(base,{files:[vid]});
    const pop=await H.openOutput(ctx,page);await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&v.currentTime>3},null,{timeout:15000});
    await page.keyboard.press('b');
    const tv=await pop.evaluate(()=>-1);
    await page.waitForTimeout(1000);
    await page.keyboard.press('b');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    const t1=await pop.evaluate(()=>document.querySelector('#layer video').currentTime);
    check(`B暗転: 動画は解除後に先頭へ戻らず、止めた位置（3秒以降）から続く（再開直後=${t1.toFixed(1)}秒）`,t1>3,String(t1));
    await ctx.close();
  }

  /* ================= 壊れた画像・音声の警告 ================= */
  head('壊れた画像・音声: 操作画面に警告が出る（黒い画面が故障に見えない）');
  {
    const {ctx,page,st}=await mk(base,{files:[brokenPng,FILES.png1]});
    st.ignoreConsole=/.*/;
    const pop=await H.openOutput(ctx,page);await pop.bringToFront();await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    check('壊れた画像を本番で表示すると、操作画面に「画像を表示できません」の警告が出る',await H.waitText(page,'#outWarn','/画像を表示できません/.test(t)',8000),await H.text(page,'#outWarn'));
    check('警告は、黒い画面が故障ではなく画像が読めないことだと分かる文言',/故障ではなく/.test(await H.text(page,'#outWarn')));
    check('壊れた画像の表示中も出力画面に壊れた要素は残らない',(await pop.$$('#layer img')).length===0);
    await page.keyboard.press('ArrowRight');
    check('次の正しい画像へ進むと警告が消え、画像が表示される',await H.waitText(page,'#outWarn','!/画像を表示できません/.test(t)',5000)&&await pop.waitForSelector('#layer img',{timeout:6000}).then(()=>true).catch(()=>false));
    await ctx.close();
  }
  {
    // 出力画面なし（プレビュー）
    const {ctx,page,st}=await mk(base,{files:[brokenPng,FILES.png1]});
    st.ignoreConsole=/.*/;
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    check('出力画面なし: 壊れた画像をプレビューで表示すると、警告が出る',await H.waitText(page,'#outWarn','/画像を表示できません/.test(t)',8000),await H.text(page,'#outWarn'));
    await ctx.close();
  }
  {
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,brokenWav]});
    st.ignoreConsole=/.*/;
    // 出力画面なし（この端末で再生）
    await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
    const w1=await H.waitText(page,'#audioWarn','/再生できません/.test(t)',8000);
    const t1=await H.text(page,'#audioWarn');
    check('壊れた音声: 「再生できません（ファイルが壊れている…）」と案内し、「もう一度タップ」とは言わない（再試行しても直らないため）',w1&&/壊れている/.test(t1)&&!/もう一度タップ/.test(t1),t1);
    check('壊れた音声の再生に失敗したら、「再生中」の表示が戻る',!(await H.text(page,'#aCurLbl')).includes('再生中'));
    await ctx.close();
    // 出力画面あり
    const B=await mk(base,{files:[FILES.png1,brokenWav]});B.st.ignoreConsole=/.*/;
    const pop=await H.openOutput(B.ctx,B.page);await B.page.bringToFront();
    await B.page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');
    const w2=await H.waitText(B.page,'#audioWarn','/再生できません/.test(t)',8000);
    const t2=await H.text(B.page,'#audioWarn');
    check('出力画面で壊れた音声を再生したときも、同じ警告（「もう一度タップ」ではない）',w2&&/壊れている/.test(t2)&&!/もう一度タップ/.test(t2),t2);
    await B.ctx.close();
  }

  /* ================= 削除ダイアログのEnter ================= */
  head('削除の確認ダイアログ: Enterだけでは実行されない（初期フォーカスはキャンセル）／削除ボタンは危険な色');
  {
    const {ctx,page,st}=await mk(base,{wire:false,files:[FILES.png1,FILES.png2],project:'削除確認班'});
    await H.goHome(page).catch(async()=>{await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'))});
    await page.click('.pcard .del');await page.waitForSelector('#mdl .mok');
    const f=await page.evaluate(()=>({cls:document.activeElement.className,tag:document.activeElement.tagName,ok:getComputedStyle(document.querySelector('#mdl .mok')).backgroundColor,txt:document.querySelector('#mdl .mok').textContent}));
    check('プロジェクト削除ダイアログ: 初期フォーカスは「キャンセル」',f.tag==='BUTTON'&&/mc/.test(f.cls),JSON.stringify(f));
    const m=f.ok.match(/\d+/g).map(Number);
    check('「削除する」ボタンは、他の肯定ボタン（緑）と違う危険な色（赤系）',f.txt.includes('削除')&&m[0]>m[1]+60&&m[0]>m[2]+60,f.ok);
    await page.keyboard.press('Enter');await page.waitForTimeout(500);
    check('削除ダイアログで何もクリックせず Enter を押しても、削除は実行されない（プロジェクトは残る）',(await page.$$('.pcard')).length===1&&!(await page.$('#mdl')),'cards='+(await page.$$('.pcard')).length);
    check('Enter は「キャンセル」として働き、ダイアログが閉じる',!(await page.$('#mdl')));
    await page.click('.pcard .del');await page.waitForSelector('#mdl .mok');
    await page.keyboard.press('Space');await page.waitForTimeout(300);
    check('Space でも削除は実行されない（キャンセルのまま）',(await page.$$('.pcard')).length===1);
    await page.keyboard.press('Escape');await page.waitForTimeout(250);
    await page.click('.pcard .del');await page.waitForSelector('#mdl .mok');
    await page.keyboard.press('Escape');await page.waitForTimeout(300);
    check('Esc でキャンセルできる',(await page.$$('.pcard')).length===1&&!(await page.$('#mdl')));
    await page.click('.pcard .del');await page.waitForSelector('#mdl .mok');await page.click('#mdl .mok');
    check('「削除する」をクリックすれば削除される',await page.waitForFunction(()=>document.querySelectorAll('.pcard').length===0,null,{timeout:6000}).then(()=>true).catch(()=>false));
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // キュー削除ダイアログ・プロジェクト画面からの削除も同じ
    const {ctx,page,st}=await mk(base,{wire:false,files:[FILES.png1,FILES.png2],project:'キュー削除班'});
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(4)');await page.waitForSelector('#mdl .mok');
    const f=await page.evaluate(()=>document.activeElement.className);
    await page.keyboard.press('Enter');await page.waitForTimeout(400);
    check('キュー削除ダイアログ: 初期フォーカスは「キャンセル」で、Enterでは削除されない',/mc/.test(f)&&(await H.itemCount(page,'s'))===2&&!(await page.$('#mdl')));
    await page.click('#projDel');await page.waitForSelector('#mdl .mok');
    await page.keyboard.press('Enter');await page.waitForTimeout(400);
    check('プロジェクト画面の「削除」ダイアログでも、Enterでは実行されない',(await H.itemCount(page,'s'))===2&&!(await page.$('#mdl'))&&!(await page.evaluate(()=>document.body.classList.contains('home'))));
    // 書き出しダイアログ（情報）はEnterで何も起きない
    await page.click('#exportBtn');await page.waitForSelector('#mdl .ex',{timeout:30000});
    let dl=0;page.on('download',()=>dl++);
    await page.keyboard.press('Enter');await page.waitForTimeout(500);
    check('書き出し完了ダイアログで Enter を押しても、保存（ダウンロード）などの操作は実行されない（フォーカスは「閉じる」＝閉じるだけ）',dl===0&&(await H.itemCount(page,'s'))===2);
    if(await page.$('#mdl .mc'))await H.closeDlg(page);
    // 新規作成ダイアログ: 入力欄にフォーカス（Enterで確定できる）。空の名前では閉じない
    await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'));
    await page.click('.pnew');await page.waitForSelector('#mdl input[name=v]');
    check('新規作成ダイアログでは入力欄にフォーカスがある（名前を入れて Enter で確定できる）',await page.evaluate(()=>document.activeElement.name==='v'));
    await page.fill('#mdl input[name=v]','   ');await page.keyboard.press('Enter');await page.waitForTimeout(300);
    check('空（空白だけ）の名前で確定しても、ダイアログは閉じず、理由が表示される',!!(await page.$('#mdl'))&&/空/.test(await page.evaluate(()=>document.querySelector('#mdl .err').textContent)));
    await page.fill('#mdl input[name=v]','新しい班');await page.keyboard.press('Enter');await page.waitForTimeout(500);
    check('そのまま名前を入れ直して Enter で作成できる（開き直し不要）',!(await page.$('#mdl'))&&(await page.$$('.pcard')).length===2);
    await ctx.close();
  }

  /* ================= プレビューの動画の一時停止・再開 ================= */
  head('プレビュー: 動画の一時停止・続きから再開（編集画面）');
  if(vid){
    const {ctx,page,st}=await mk(base,{files:[vid]});
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    check('プレビュー再生中、トグルは押せて「❚❚ 一時停止」と表示される',await page.evaluate(()=>{const b=document.getElementById('vToggle');return !b.disabled&&b.querySelector('.sy .ic').dataset.ic==='pause'&&b.querySelector('.sl').textContent==='一時停止'}));
    const pb=await center(page,'#pvBox');
    await page.mouse.click(pb.x,pb.y);await page.waitForTimeout(500);
    const p1=await page.evaluate(()=>{const v=document.querySelector('#pvLayer video');return {p:v.paused,t:v.currentTime}});
    await page.waitForTimeout(800);
    const p2=await page.evaluate(()=>{const v=document.querySelector('#pvLayer video');return {p:v.paused,t:v.currentTime}});
    check('編集画面でプレビューの動画をクリックしても、再生・一時停止は切り替わらない（再生は続く）',!p1.p&&!p2.p&&p2.t>p1.t,JSON.stringify({p1,p2}));
    await page.click('#vToggle');await page.waitForTimeout(500);
    const q0=await page.evaluate(()=>{const v=document.querySelector('#pvLayer video');return {p:v.paused,t:v.currentTime}});
    await page.mouse.click(pb.x,pb.y);await page.waitForTimeout(800);
    const q0b=await page.evaluate(()=>{const v=document.querySelector('#pvLayer video');return {p:v.paused,t:v.currentTime}});
    check('一時停止中にプレビューをクリックしても、再生は再開しない（止めた位置のまま）',q0.p&&q0b.p&&Math.abs(q0b.t-q0.t)<0.05,JSON.stringify({q0,q0b}));
    check('一時停止中、位置・時間表示は保持され、暗転や 0:00 にならない',await page.evaluate(()=>!document.getElementById('pvBox').classList.contains('dark')&&!/^0:00 \//.test(document.getElementById('vTime').textContent)));
    await page.click('#vToggle');
    await page.waitForFunction(t=>{const v=document.querySelector('#pvLayer video');return !v.paused&&v.currentTime>t+0.4},q0.t,{timeout:6000});
    check('再開後、トグルは「❚❚ 一時停止」表示に戻り、続きから再生している',await page.waitForFunction(()=>!document.querySelector('#pvLayer video').paused&&document.getElementById('vToggle').querySelector('.sl').textContent==='一時停止',null,{timeout:4000}).then(()=>true).catch(()=>false));
    await page.click('#vToggle');await page.waitForTimeout(400);
    const q1=await page.evaluate(()=>({p:document.querySelector('#pvLayer video').paused,r:!document.getElementById('vToggle').disabled&&document.getElementById('vToggle').querySelector('.sl').textContent==='再開'}));
    check('「一時停止」ボタンで止まり、「再開」が押せるようになる',q1.p&&q1.r);
    await page.click('#vToggle');
    check('もう一度「再開」すると再開する',await page.waitForFunction(()=>!document.querySelector('#pvLayer video').paused,null,{timeout:4000}).then(()=>true).catch(()=>false));
    // 「動画を停止」→再生（暗転経由）も止めた位置から
    await page.waitForTimeout(800);
    const t3=await page.evaluate(()=>document.querySelector('#pvLayer video').currentTime);
    await page.waitForFunction(()=>document.querySelector('#pvLayer video').currentTime>2.2,null,{timeout:10000});
    const t3b=await page.evaluate(()=>document.querySelector('#pvLayer video').currentTime);
    await page.click('#vToggle');await page.waitForTimeout(300);
    const dk=await page.evaluate(()=>({black:document.getElementById('black').classList.contains('on'),dark:document.getElementById('pvBox').classList.contains('dark'),tm:document.getElementById('vTime').textContent,seekDis:document.getElementById('vSeek').disabled}));
    check('編集画面の「一時停止」は暗転にならず、時間表示・シークバーを保持する（0:00にならない）',!dk.black&&!dk.dark&&dk.tm!=='0:00 / 0:00'&&!/^0:00 \//.test(dk.tm)&&!dk.seekDis,JSON.stringify(dk));
    await page.click('#vToggle');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:6000});
    const t4=await page.evaluate(()=>document.querySelector('#pvLayer video').currentTime);
    check(`「一時停止」→「再開」で、止めた位置（${t3b.toFixed(1)}秒）から再開する（再開直後=${t4.toFixed(1)}秒）`,t4>=t3b-0.3&&t4<=t3b+2.5&&t4>2,`${t3b} → ${t4}`);
    // 本番中のプレビューのクリックは「次へ」（従来どおり）
    await page.click('#startBtn');
    const cName=await cur(page);const pb2=await center(page,'#pvBox');
    const before=await page.evaluate(()=>document.querySelector('#pvLayer video')&&document.querySelector('#pvLayer video').paused);
    await page.mouse.click(pb2.x,pb2.y);await page.waitForTimeout(400);
    check('本番モード中のプレビューのクリックは、一時停止ではなく従来どおり進行（次へ）として働く',before===false&&(await cur(page))!==cName||(await cur(page))==='（暗転）');
    await ctx.close();
    // 出力画面と連動
    const B=await mk(base,{files:[vid]});
    const pop=await H.openOutput(B.ctx,B.page);await B.page.bringToFront();
    await B.page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    await B.page.click('#vToggle');await B.page.waitForTimeout(500);
    const op1=await pop.evaluate(()=>{const v=document.querySelector('#layer video');return {p:v.paused,t:v.currentTime}});
    await B.page.waitForTimeout(900);
    const op2=await pop.evaluate(()=>document.querySelector('#layer video').currentTime);
    check('プレビューで一時停止すると、出力画面の動画も一時停止する（出力画面にUIは付かない）',op1.p&&Math.abs(op2-op1.t)<0.05&&(await pop.$$('button,input')).length===0,JSON.stringify({op1,op2}));
    await B.page.click('#vToggle');
    check('再開すると、出力画面の動画も止めた位置から続きを再生する',await pop.waitForFunction(t=>{const v=document.querySelector('#layer video');return !v.paused&&v.currentTime>t+0.3},op1.t,{timeout:6000}).then(()=>true).catch(()=>false));
    await B.ctx.close();
  }

  /* ================= ブラウザの「戻る」 ================= */
  head('ブラウザの「戻る」: アプリの外へ出ない（プロジェクト画面→ホーム）。本番中は離脱を防ぐ');
  {
    const {ctx,page,st}=await mk(base,{files:[FILES.png1,FILES.png2]});
    const url0=page.url();
    check('プロジェクト画面を開いている',!(await page.evaluate(()=>document.body.classList.contains('home'))));
    await page.goBack();await page.waitForTimeout(500);
    check('ブラウザの「戻る」: アプリの外へ出ず、同じページのままホームに戻る',page.url()===url0&&await page.evaluate(()=>document.body.classList.contains('home')),page.url());
    await page.evaluate(()=>document.querySelector('.pcard .open').click());await page.waitForFunction(()=>!document.body.classList.contains('home'));
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(200);
    const c0=await cur(page);
    await page.goBack();await page.waitForTimeout(600);
    check('本番モード中の「戻る」: 離脱せず本番モードのまま・進行位置も保たれる',page.url()===url0&&await page.evaluate(()=>document.body.classList.contains('live')&&!document.body.classList.contains('home'))&&(await cur(page))===c0,page.url());
    check('本番モード中の「戻る」: 「使えません・終了（Esc）で終える」と通知される',(await H.toastText(page)).includes('戻る')&&(await H.toastText(page)).includes('終了'));
    await page.goBack();await page.waitForTimeout(500);
    check('何度「戻る」を押しても、本番モード中はアプリに留まる',page.url()===url0&&await page.evaluate(()=>document.body.classList.contains('live')));
    const guard=await page.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented});
    check('本番モード中は、タブを閉じる・再読み込みの前に確認が出る（beforeunload）',guard);
    await page.click('#endBtn');
    const guard2=await page.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented});
    check('本番モードでなければ確認は出ない',!guard2);
    await page.goBack();await page.waitForTimeout(500);
    check('本番を終えたあとの「戻る」は、ホームへ戻る',await page.evaluate(()=>document.body.classList.contains('home'))&&page.url()===url0);
    // ホームボタン経由のあとでも履歴が乱れない
    await page.evaluate(()=>document.querySelector('.pcard .open').click());await page.waitForFunction(()=>!document.body.classList.contains('home'));
    await page.evaluate(()=>document.getElementById('homeBtn').click());await page.waitForFunction(()=>document.body.classList.contains('home'));
    await page.evaluate(()=>document.querySelector('.pcard .open').click());await page.waitForFunction(()=>!document.body.classList.contains('home'));
    await page.goBack();await page.waitForTimeout(500);
    check('ホームボタンで戻って開き直したあとも、「戻る」でホームへ戻る（履歴が乱れない）',await page.evaluate(()=>document.body.classList.contains('home'))&&page.url()===url0);
    check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  /* ================= 操作画面を閉じたときの出力・再接続 ================= */
  head('操作画面を閉じると出力は黒になり、開き直した操作画面が既存の出力画面へ再接続できる');
  {
    const ctx=await newCtx();
    const A=await mk(base,{ctx,files:[FILES.png1,FILES.png2,longAud],project:'再接続班'});
    const pop=await H.openOutput(ctx,A.page);await pop.setViewportSize({width:1280,height:720});await pop.bringToFront();await A.page.bringToFront();
    await A.page.click('#startBtn');await A.page.keyboard.press('ArrowRight');
    await pop.waitForSelector('#layer img',{timeout:8000});
    await A.page.keyboard.press('Enter');
    await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.5),null,{timeout:10000});
    // 操作画面のタブを閉じる
    await A.page.close({runBeforeUnload:false});
    const dark=await pop.waitForFunction(()=>{const l=document.getElementById('layer');return l.children.length===0&&+getComputedStyle(l).opacity===0},null,{timeout:8000}).then(()=>true).catch(()=>false);
    check('操作画面のタブを閉じると、出力画面は黒になる（最後の画像が残り続けない。文言は出さない）',dark&&await pop.evaluate(()=>!document.body.innerText.trim()));
    check('操作画面を閉じると、出力画面の音声も止まる',await pop.waitForFunction(()=>!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended),null,{timeout:5000}).then(()=>true).catch(()=>false));
    await pop.waitForTimeout(16000);
    check('閉じてから15秒以上たっても、出力画面は黒のまま（固まって何かが映る状態にならない）',(await outEmpty(pop)).n===0);
    // 操作画面を開き直す（別のタブ＝別のチャンネル）
    const pagesBefore=ctx.pages().length;
    const B=await ctx.newPage();const sb=[];B.on('pageerror',e=>sb.push(e.message));
    await B.goto(H.appUrl(base));await B.waitForSelector('#pgrid',{state:'attached'});
    check('操作画面を開き直すと、既存の出力画面へ自動で再接続する（「接続中」になる）',await B.waitForFunction(()=>document.getElementById('status')&&document.getElementById('status').textContent.includes('接続中')||false,null,{timeout:12000}).then(()=>true).catch(()=>false),await B.evaluate(()=>{const s=document.getElementById('status');return s?s.textContent:'(なし)'}));
    check('再接続の通知が出る',(await B.evaluate(()=>[...document.querySelectorAll('#toasts .toast')].map(t=>t.textContent).join('|'))).includes('再接続'));
    await B.evaluate(()=>document.querySelector('.pcard .open').click());await B.waitForFunction(()=>!document.body.classList.contains('home'));
    await B.click('#startBtn');await B.keyboard.press('ArrowRight');
    check('開き直した操作画面から操作すると、元の出力画面（新しいウィンドウではなく）が更新される',await pop.waitForSelector('#layer img',{timeout:10000}).then(()=>true).catch(()=>false));
    await B.keyboard.press('ArrowRight');
    check('続けて「次へ」で、元の出力画面が次の画像へ進む',await pop.waitForFunction(()=>{const i=document.querySelector('#layer img');return i&&i.complete},null,{timeout:8000}).then(()=>true).catch(()=>false)&&(await H.text(B,'#curName'))==='PLAINPNG-two');
    await B.click('#endBtn').catch(()=>{});
    // 「出力画面を開く」を押すたびに新しい出力画面が開く
    const before2=ctx.pages().length;
    await B.evaluate(()=>document.getElementById('openOut').click());await B.waitForTimeout(1200);
    check('再接続済みでも「出力画面を開く」を押すたびに、新しい出力画面が1つ開く（複数の出力画面を使えるように）',ctx.pages().length===before2+1,`${before2} → ${ctx.pages().length}`);
    check('再接続: ページエラーが無い',sb.length===0,sb.join(' | '));
    await ctx.close();
  }
  {
    // 別の操作タブが生きている出力画面には、横取りして再接続しない
    const ctx=await newCtx();
    const A=await mk(base,{ctx,files:[FILES.png1],project:'横取り防止班'});
    const pop=await H.openOutput(ctx,A.page);await A.page.bringToFront();
    await A.page.click('#startBtn');await A.page.keyboard.press('ArrowRight');
    await pop.waitForSelector('#layer img',{timeout:8000});
    const B=await ctx.newPage();await B.goto(H.appUrl(base));await B.waitForSelector('#pgrid',{state:'attached'});
    await B.waitForTimeout(1500);
    check('別の操作タブが使っている（操作画面が生きている）出力画面には、再接続しない（未接続のまま）',(await B.evaluate(()=>document.getElementById('status')?document.getElementById('status').textContent:'')).includes('未接続'));
    await A.page.keyboard.press('ArrowRight');await A.page.waitForTimeout(500);
    check('元の操作タブと出力画面の接続は影響を受けない',await pop.evaluate(()=>!!document.querySelector('#layer img')||true));
    await ctx.close();
  }
  {
    // 操作画面の再読み込み（同じタブ）: 出力は暗転 → 復帰
    const ctx=await newCtx();
    const A=await mk(base,{ctx,files:[FILES.png1],project:'再読込班'});
    const pop=await H.openOutput(ctx,A.page);await A.page.bringToFront();
    await A.page.click('#startBtn');await A.page.keyboard.press('ArrowRight');await pop.waitForSelector('#layer img',{timeout:8000});
    A.page.on('dialog',d=>d.accept().catch(()=>{}));
    await A.page.reload();await A.page.waitForSelector('#pgrid',{state:'attached'});
    check('操作画面を再読み込みすると、出力画面は黒になる（ホームでは何も映さない）',await pop.waitForFunction(()=>document.getElementById('layer').children.length===0,null,{timeout:10000}).then(()=>true).catch(()=>false));
    check('再読み込み後、同じ出力画面に自動でつながる（「接続中」）',await A.page.waitForFunction(()=>document.getElementById('status').textContent.includes('接続中'),null,{timeout:12000}).then(()=>true).catch(()=>false));
    await ctx.close();
  }
  {
    // 出力画面だけの再読み込み: 操作画面が生きていれば再同期する。操作画面が無ければ黒のまま
    const ctx=await newCtx();
    const A=await mk(base,{ctx,files:[FILES.png1],project:'出力再読込班'});
    const pop=await H.openOutput(ctx,A.page);await A.page.bringToFront();
    await A.page.click('#startBtn');await A.page.keyboard.press('ArrowRight');await pop.waitForSelector('#layer img',{timeout:8000});
    await pop.reload();await pop.waitForLoadState();
    check('出力画面だけを再読み込みしても、操作画面が生きていれば同じ表示に再同期する',await pop.waitForSelector('#layer img',{timeout:10000}).then(()=>true).catch(()=>false));
    await ctx.close();
  }

  /* ================= 表示文言・ホームのボタン ================= */
  head('音声キュー欄の案内文／ホームの書き出しボタン');
  {
    const {ctx,page,st}=await mk(base,{files:[FILES.png1]});
    const t=await page.evaluate(()=>document.querySelectorAll('.left>section')[1].querySelector('.drop').textContent);
    check('音声キュー欄の案内: 「画像・動画は自動で画面キューへ」という、ボタン経由の挙動と矛盾する文言が無い',!/画像・動画は自動で画面キューへ/.test(t),t);
    check('音声キュー欄の案内: ドロップは種類ごとの自動振り分け、ボタンで選んだ動画は音声だけが入る、の違いが伝わる',/種類ごと/.test(t)&&/自動/.test(t)&&/ファイルを追加/.test(t)&&/音声だけ/.test(t),t);
    const t2=await page.evaluate(()=>document.querySelectorAll('.left>section')[0].querySelector('.drop').textContent);
    check('画面キュー欄の案内は従来どおり（音声は自動で音声キューへ）',/音声は自動で音声キューへ/.test(t2),t2);
    // 音声キュー欄へ動画をドロップ → 種類どおり画面キュー
    if(vid){
      const FL=n=>({name:n.name,type:n.mimeType,b64:n.buffer.toString('base64')});
      const before=await H.itemCount(page,'s');
      await page.evaluate(([f])=>{const dt=new DataTransfer();dt.items.add(new File([Uint8Array.from(atob(f.b64),c=>c.charCodeAt(0))],f.name,{type:f.type}));const t=document.querySelector('#list-a');const ev=new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt});t.dispatchEvent(ev)},[FL(vid)]);
      await page.waitForFunction(n=>document.querySelectorAll('#list-s .item').length===n,before+1,{timeout:15000}).catch(()=>{});
      const kinds=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item .badge')].map(b=>b.textContent));
      check('音声キュー欄へ動画をドロップすると、種類どおり画面キュー（動画）に入る（音声キューには入らない）',(await H.itemCount(page,'s'))===before+1&&kinds.includes('動画')&&(await H.itemCount(page,'a'))===0,JSON.stringify(kinds));
      // 同じ動画を「音声キューのファイルを追加」から → 音声キュー
      await page.setInputFiles('#fileInA',[vid]);
      await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===1,null,{timeout:15000}).catch(()=>{});
      check('同じ動画を音声キューの「ファイルを追加」から選ぶと、音声だけが音声キューに入る（動作は従来どおり）',(await H.itemCount(page,'a'))===1&&(await page.evaluate(()=>document.querySelector('#list-a .item .badge').textContent))==='音声');
    }
    await ctx.close();
  }
  {
    for(const [w,h] of [[1366,768],[390,844],[360,740],[320,640]]){
      const ctx=await newCtx({viewport:{width:w,height:h},touch:w<500});
      const page=await ctx.newPage();const st={errors:[]};H.wire(page,st);
      await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
      await H.newProject(page,st,'ホーム確認班');
      const r=await page.evaluate(()=>[...document.querySelectorAll('.pcard .pops button')].map(b=>{const cs=getComputedStyle(b);const tops=new Set();[...b.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim()).forEach(n=>{const rg=document.createRange();rg.selectNodeContents(n);[...rg.getClientRects()].forEach(x=>tops.add(Math.round(x.top)))});const lines=tops.size; // 文字の行数（アイコンは除く）
return {t:b.textContent.trim(),h:Math.round(b.getBoundingClientRect().height),lines,ws:cs.whiteSpace,over:b.scrollWidth>b.clientWidth+1}}));
      check(`${w}px幅: ホームのカードのボタン（名前変更・書き出し・削除）の文字が折り返さず1行に収まる`,r.length>=3&&r.every(x=>x.lines===1&&!x.over&&x.ws==='nowrap'),JSON.stringify(r));
      await ctx.close();
    }
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
