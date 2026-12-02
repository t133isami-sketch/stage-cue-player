/* ブラウザE2Eテスト: 他の人のパソコンでも、ボタンが確実に押せる（環境差異への備え）
 * 文字選択・ドラッグ開始でクリックが成立しない／入力モードに入らない／タッチとマウスが混在する環境／ボタンの上に別の要素が重ならない／拡大表示。
 * 実行: node tests/e2e-press.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const {chromium}=H;

async function mk(base,{viewport={width:1366,height:768},touch=false,mobile=false,init,project='押下班',files=[FILES.png1,FILES.png2,FILES.wav]}={}){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport,hasTouch:touch,isMobile:mobile});
  await ctx.addInitScript(()=>{try{window.showSaveFilePicker=undefined}catch(e){}});
  if(init)await ctx.addInitScript(init);
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,project);await H.openProject(page,st,project);
  if(files.length){await page.setInputFiles('#fileIn',files);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,files.length,{timeout:20000}).catch(()=>{});await page.waitForTimeout(500)}
  return {ctx,page,st};
}
const center=(page,sel)=>page.evaluate(s=>{const e=document.querySelector(s);e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height}},sel);
const sel0=page=>page.evaluate(()=>({txt:getSelection().toString(),type:getSelection().type}));
// 押したときの「クリック」を数える
const countClicks=page=>page.evaluate(()=>{window.__clk=[];document.addEventListener('click',e=>{const b=e.target.closest('button');if(b)window.__clk.push(b.id||b.className||b.tagName)},true);window.__ds=0;document.addEventListener('dragstart',()=>window.__ds++,true)});
const clicks=page=>page.evaluate(()=>window.__clk.length);

async function main(base){
  head('文字選択・ドラッグ開始・入力モード: ダブルクリックや長押しでクリックが成立しなくならない');
  {
    const {ctx,page,st}=await mk(base);
    const texts=['#list-s .item .badge','#list-s .item .no','.card.cur .lbl','#curName','#prevName','#nextName','#aCurName','#aCurLbl','h3','#status','#vTime','#aTime','.drop','.spbtns .splbl','header label','#go .bl','#goA .sl','#prev .bl','#black','[data-sp=black]','[data-add="s"]','#list-s .item .ops button:nth-of-type(1)','#list-a .item .badge'];
    let bad=[];
    for(const sel of texts){
      await page.evaluate(()=>getSelection().removeAllRanges());
      const c=await center(page,sel);await page.waitForTimeout(60);
      await page.mouse.dblclick(c.x,c.y);
      const a=await sel0(page);
      await page.mouse.click(c.x,c.y,{clickCount:3});
      const b=await sel0(page);
      if(a.txt.trim()||b.txt.trim())bad.push(sel+'='+JSON.stringify((a.txt+'|'+b.txt).slice(0,20)));
      // ダブルクリックで開いたダイアログ・状態変化は元に戻す
      await page.evaluate(()=>{const m=document.getElementById('mdl');if(m){const c=m.querySelector('.mc');c&&c.click()}});
    }
    check('操作部品・ラベル・名前・状態表示の文字は、ダブルクリック／トリプルクリックしても選択状態にならない（'+texts.length+'か所）',bad.length===0,bad.join(' ; '));
    // 文字入力欄は従来どおり選択・編集できる
    await page.evaluate(()=>{document.querySelector('#list-s .item input').value='テスト名 ABC'});
    const ic=await center(page,'#list-s .item input');
    await page.mouse.dblclick(ic.x-ic.w/2+25,ic.y);
    const isel=await page.evaluate(()=>{const i=document.querySelector('#list-s .item input');return i.value.slice(i.selectionStart,i.selectionEnd)});
    check('キュー名の入力欄は、ダブルクリックで単語を選択できる（入力欄の選択は妨げない）',isel.length>0,JSON.stringify(isel));
    await page.keyboard.type('X');
    check('キュー名の入力欄に文字を入力できる',(await page.evaluate(()=>document.querySelector('#list-s .item input').value)).includes('X'));
    await page.evaluate(()=>document.activeElement.blur());
    // ボタンを押した後に、入力モード（入力欄・編集可能要素へのフォーカス）にならない
    check('編集可能な要素（contenteditable）や designMode がアプリのどこにも無い',await page.evaluate(()=>!document.querySelector('[contenteditable]:not([contenteditable=false])')&&document.designMode==='off'));
    const mains=['#go','#prev','#black','[data-sp=white]','#list-s .item .ops button:nth-of-type(1)'];
    let focusBad=[];
    for(const m of mains){
      const c=await center(page,m);await page.mouse.click(c.x,c.y);await page.waitForTimeout(250);
      const f=await page.evaluate(()=>({tag:document.activeElement.tagName,type:document.activeElement.type||'',ce:document.activeElement.isContentEditable,mdl:!!document.getElementById('mdl')}));
      if(f.mdl){await page.evaluate(()=>document.querySelector('#mdl .mc')&&document.querySelector('#mdl .mc').click())}
      if(f.tag==='TEXTAREA'||f.ce||(f.tag==='INPUT'&&f.type!=='button'))focusBad.push(m+'→'+JSON.stringify(f));
    }
    check('主要ボタンを押しても、文字入力用の欄にフォーカスが移らず・入力ダイアログも開かない',focusBad.length===0,focusBad.join(' ; '));
    check('ボタンを押したあと、文字が選択された状態（Range）にならない',(await sel0(page)).type!=='Range');
    check('ページエラー・コンソールエラーが無い（選択・入力）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('クリックの成立: 押している間にマウスが少し動いても・長く押しても、1回だけ確実にクリックになる');
  {
    const {ctx,page,st}=await mk(base);
    await page.click('#startBtn');
    await page.waitForTimeout(300);
    await page.click('#endBtn');
    await countClicks(page);
    const btns=['#go','#prev','#black','[data-sp=none]','#list-s .item .ops button:nth-of-type(1)','#list-s .item .ops button:nth-of-type(3)','#list-a .item .ops button:nth-of-type(1)','#goA','#fadeSel'];
    for(const sel of ['#go','#prev','#black','[data-sp=none]','#list-s .item:nth-child(2) .ops button:nth-of-type(1)','#list-a .item .ops button:nth-of-type(1)','#goA','#homeBtn_skip']){
      if(sel.endsWith('_skip'))continue;
      const dis=await page.evaluate(s=>{const e=document.querySelector(s);return e?e.disabled:true},sel);if(dis)continue;
      for(const [dx,dy,hold,nm] of [[0,0,0,'通常'],[3,2,0,'3px動いた'],[6,4,0,'6px動いた'],[0,0,800,'0.8秒長押し'],[5,5,800,'長押し+5px']]){
        if(sel==='#go'){await page.evaluate(()=>{const g=document.getElementById('go');if(g.disabled)document.getElementById('prev').click()});await page.waitForTimeout(100)} // 終了（暗転中）では「次へ」は押せないので、戻しておく
        if(sel==='#prev'){await page.evaluate(()=>{const p=document.getElementById('prev');if(p.disabled)document.getElementById('go').click()});await page.waitForTimeout(100)} // 戻る先が無いと「前へ」は押せないので、進めておく
        const before=await clicks(page);
        const c=await center(page,sel);await page.waitForTimeout(80);
        await page.mouse.move(c.x,c.y);await page.mouse.down();
        if(hold)await page.waitForTimeout(hold);
        if(dx||dy)await page.mouse.move(c.x+dx,c.y+dy,{steps:3});
        await page.mouse.up();await page.waitForTimeout(120);
        const n=(await clicks(page))-before;
        const ds=await page.evaluate(()=>window.__ds);
        check(`${sel.replace(/ \.ops.*/,' ▶など').slice(0,30)}: 「${nm}」でも、ちょうど1回クリックとして反応する（ドラッグ開始にならない）`,n===1&&ds===0,`clicks=${n} dragstart=${ds}`);
      }
      await page.evaluate(()=>{const m=document.getElementById('mdl');if(m){const c=m.querySelector('.mc');c&&c.click()}});
    }
    // つまみ（☰）を押したまま別の場所で離した・ウィンドウが切り替わった後でも、行のボタンが普通に押せる
    const g=await center(page,'#list-s .item:nth-child(1) .grip');
    await page.mouse.move(g.x,g.y);await page.mouse.down();
    await page.evaluate(()=>window.dispatchEvent(new Event('blur'))); // 押している途中でウィンドウが切り替わった
    await page.mouse.up();
    await page.evaluate(()=>{document.querySelector('#list-s .item:nth-child(1)').dispatchEvent(new MouseEvent('mousedown',{bubbles:false})); document.querySelector('#list-s .item:nth-child(1) .grip').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))}); // つまみのmousedown（離しは届かなかった）
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    const stuck=await page.evaluate(()=>document.querySelector('#list-s .item:nth-child(1)').draggable);
    check('つまみを押した途中でウィンドウが切り替わっても、行が「ドラッグできる」状態のまま残らない',stuck===false,String(stuck));
    await page.evaluate(()=>{document.querySelector('#list-s .item:nth-child(1) .grip').dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))}); // 離しが届かないまま
    const before=await clicks(page),d0=await page.evaluate(()=>window.__ds);
    const bb=await center(page,'#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await page.mouse.move(bb.x,bb.y);await page.mouse.down();await page.mouse.move(bb.x+7,bb.y+3,{steps:3});await page.mouse.up();await page.waitForTimeout(150);
    check('つまみの「離し」が届かなかった状態でも、行の▶ボタンを（少し動かしながら）押すと、ドラッグにならずクリックとして反応する',(await clicks(page))-before===1&&(await page.evaluate(()=>window.__ds))===d0,`clicks=${(await clicks(page))-before}`);
    // 並べ替え（つまみのドラッグ）は従来どおり使える
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    const names0=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value));
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(3)');await page.waitForTimeout(500);
    check('並べ替え（↓ボタン）は従来どおり使える',(await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value))).join()===[names0[1],names0[0],...names0.slice(2)].join(),JSON.stringify({names0,now:await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value))}));
    const [g1,g2]=await page.evaluate(()=>{const a=document.querySelector('#list-s .item:nth-child(1) .grip');a.scrollIntoView({block:'center'});const c=e=>{const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}};return [c(a),c(document.querySelector('#list-s .item:nth-child(2)'))]}); // 同じスクロール位置で両方の座標を取る
    await page.mouse.move(g1.x,g1.y);await page.mouse.down();await page.mouse.move(g1.x,g1.y+20,{steps:4});await page.mouse.move(g2.x,g2.y+25,{steps:6});await page.mouse.up();
    await page.waitForTimeout(600);
    check('並べ替え（つまみ☰のドラッグ）は従来どおり使える',(await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value))).join()===names0.join(),String(await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value))));
    check('ページエラー・コンソールエラーが無い（クリック成立）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('タッチとマウスが混在する環境（タッチ対応のWindowsパソコン・2in1など）');
  {
    // (a) タッチ対応のPC（hover:hover）: マウスのクリックとタップの両方で、1回ずつ反応する
    // （Chromiumのタッチ操作の再現は hover:none になるため、タッチ対応PC＝ホバーできる環境として matchMedia を差し替える）
    const {ctx,page,st}=await mk(base,{touch:true,init:()=>{
      const mm=window.matchMedia.bind(window);
      window.matchMedia=q=>/hover:\s*none/.test(q)?{matches:false,media:q,onchange:null,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent(){return false}}:mm(q);
    }});
    await page.click('#startBtn');
    check('タッチ対応PC: マウスで「スタート」を押すと本番モードに入る',await page.evaluate(()=>document.body.classList.contains('live')));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);
    const n0=await H.text(page,'#curName');
    const t=await center(page,'#go');await page.touchscreen.tap(t.x,t.y);await page.waitForTimeout(250);
    const n1=await H.text(page,'#curName');
    const names=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value));
    check('タッチ対応PC: タップで「次へ」を1回押すと、ちょうど1つ進む（マウス・タップの二重判定なし）',n0===names[0]&&n1===names[1],n0+' → '+n1);
    const c=await center(page,'#prev');await page.mouse.click(c.x,c.y);await page.waitForTimeout(250);
    check('タッチ対応PC: マウスで「前へ」を押すと、ちょうど1つ戻る',(await H.text(page,'#curName'))===names[0]);
    await page.click('#endBtn');
    check('タッチ対応PC: 出力画面・ステージ表示・スタートの3ボタンが表示されている（パソコンとして扱われる）',await page.evaluate(()=>['openOut','stageBtn','startBtn'].every(i=>getComputedStyle(document.getElementById(i)).display!=='none')));
    check('タッチ対応PC: ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // (b) 主な入力がタッチと報告されるが、マウス等もつながっている環境（hover:none だが any-hover は有る）を再現
    const {ctx,page,st}=await mk(base,{init:()=>{
      const mm=window.matchMedia.bind(window);
      window.matchMedia=q=>{
        const real=mm(q);
        // 主入力=タッチ(hover:none)、ただしマウス等もある(any-hover:hover)
        const fake=/any-hover:\s*none/.test(q)?false:(/^\(hover:\s*none\)$/.test(q.trim())?true:null);
        if(fake===null)return real;
        return {matches:fake,media:q,onchange:null,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent(){return false}};
      };
    }});
    const vis=await page.evaluate(()=>['openOut','stageBtn','startBtn'].map(i=>getComputedStyle(document.getElementById(i)).display));
    check('主入力がタッチ報告でもマウス等がある環境: 出力画面・ステージ表示・スタートが表示される（押しても効かない状態にならない）',vis.every(d=>d!=='none'),JSON.stringify(vis));
    await page.click('#startBtn');
    check('主入力がタッチ報告でもマウス等がある環境: 「スタート」を押すと本番モードに入る（何も起きない・押せない状態にならない）',await page.evaluate(()=>document.body.classList.contains('live')));
    await page.click('#endBtn');
    const [pop]=await Promise.all([ctx.waitForEvent('page',{timeout:8000}).catch(()=>null),page.click('#openOut')]);
    check('主入力がタッチ報告でもマウス等がある環境: 「出力画面を開く」で出力画面が開く',!!pop);
    check('ページエラー・コンソールエラーが無い（タッチ報告+マウス）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // (c) 純粋なタッチ端末（hover:none かつ any-hover:none）は、画面幅に関係なく3ボタンを出さない（タブレット横・大きな画面でも）
    for(const [w,h] of [[1366,768],[1024,768],[390,844]]){
      const {ctx,page}=await mk(base,{viewport:{width:w,height:h},touch:true,mobile:true});
      const vis=await page.evaluate(()=>['openOut','stageBtn','startBtn'].map(i=>getComputedStyle(document.getElementById(i)).display));
      check(`タッチ端末 ${w}×${h}: 出力画面・ステージ表示・スタートの3ボタンを出さない（効かないボタンを見せない）`,vis.every(d=>d==='none'),JSON.stringify(vis));
      await ctx.close();
    }
  }

  head('ボタンに別の要素が重ならない（拡大表示・狭いウィンドウ・通知・固定バー）');
  {
    const sizes=[[1536,864],[1366,768],[1280,720],[1024,576],[960,540],[800,450],[683,384],[1280,450],[1000,400]]; // ブラウザの拡大 100〜300%・低いウィンドウ
    const {ctx,page,st}=await mk(base,{files:Array.from({length:8},(_,i)=>({...FILES.png1,name:'IMG'+i+'.png'})).concat([FILES.wav,{...FILES.wav,name:'W2.wav'}])});
    const probe=ids=>page.evaluate(ids=>{
      const bar=document.querySelector('.mainops'),barFixed=bar&&getComputedStyle(bar).position==='fixed';
      const out=[];
      for(const id of ids){
        const e=document.querySelector(id);if(!e)continue;
        const cs=getComputedStyle(e);if(cs.display==='none'||!e.offsetParent&&cs.position!=='fixed')continue;
        e.scrollIntoView({block:'nearest'});
        let r=e.getBoundingClientRect();
        if(r.height===0)continue;
        const x=r.left+r.width/2,y=r.top+r.height/2;
        if(y<0||y>innerHeight||x<0||x>innerWidth){out.push([id,'画面外',Math.round(y)]);continue}
        const top=document.elementFromPoint(x,y);
        if(!(top&&(e===top||e.contains(top))))out.push([id,'重なり:'+(top?(top.id||top.className||top.tagName):'none'),Math.round(y)]);
      }
      return out;
    },ids);
    const MAIN=['#prev','#goA','#aRestart','#vRestart','#go','#black','#homeBtn','#projNew','#projRen','#projDel','#exportBtn','#fadeSel','#projSel','[data-sp=black]','[data-add="s"]','[data-add="a"]'];
    for(const live of [false,true]){
      if(live){await page.setViewportSize({width:1366,height:768});await page.click('#startBtn');await page.waitForTimeout(300)}
      for(const [w,h] of sizes){
        await page.setViewportSize({width:w,height:h});await page.waitForTimeout(250);
        await page.evaluate(()=>window.scrollTo(0,0));
        const ids=live?['#prev','#goA','#aRestart','#vRestart','#go','#black','#endBtn']:MAIN;
        const bad=await probe(ids);
        // 画面外（スクロールで届く）は重なりではない。重なりだけを不具合とする
        const overlaps=bad.filter(b=>b[1].startsWith('重なり'));
        check(`${live?'本番モード中 ':''}${w}×${h}（拡大表示相当）: 主要ボタンの上に別の要素が重なっていない`,overlaps.length===0,JSON.stringify(overlaps));
      }
    }
    // 一番下までスクロールしたとき、固定バー・通知に隠れずに末尾の行のボタンを押せる
    await page.click('#endBtn');await page.setViewportSize({width:800,height:600});await page.waitForTimeout(300);
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(250);
    const lb=await probe(['#list-a .item:last-child .ops button:nth-of-type(1)','#list-a .item:last-child .ops button:nth-of-type(4)']);
    check('狭いウィンドウで一番下までスクロール: 末尾の音声キューのボタンが、下に固定した操作バーに隠れず押せる',lb.length===0,JSON.stringify(lb));
    // 通知（トースト）が出ていても、下にあるボタンは押せる
    await page.click('#startBtn');await page.waitForTimeout(200);
    await page.evaluate(()=>{document.querySelector('[data-add="a"]').click()});
    await page.waitForTimeout(300);
    const toastShown=await page.evaluate(()=>document.querySelectorAll('#toasts .toast').length);
    await page.evaluate(()=>window.scrollTo(0,0));
    const tb=await probe(['#prev','#goA','#aRestart','#vRestart','#go']);
    check('通知（20秒出続ける）が出ていても、画面下の固定操作ボタン（前へ／次へ／動画・音声のメディア操作）の上に重ならず押せる',toastShown>=1&&tb.filter(b=>b[1].startsWith('重なり')).length===0,JSON.stringify({toastShown,tb}));
    const tc=await page.evaluate(()=>{const t=document.querySelector('#toasts .toast');const bar=document.querySelector('.mainops').getBoundingClientRect();return {toast:t.getBoundingClientRect().bottom,barTop:bar.top,pe:getComputedStyle(t).pointerEvents}});
    check('通知は固定した操作バーより上に表示され、通知自体は下のクリックを妨げない（閉じるボタンだけが反応）',tc.toast<=tc.barTop+1&&tc.pe==='none',JSON.stringify(tc));
    check('通知の「閉じる」ボタンは押せる',await (async()=>{const b=await center(page,'#toasts .toast button');await page.mouse.click(b.x,b.y);await page.waitForTimeout(200);return (await page.evaluate(()=>document.querySelectorAll('#toasts .toast').length))===0})());
    check('ページエラー・コンソールエラーが無い（拡大・重なり）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
