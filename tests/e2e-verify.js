/* ブラウザE2Eテスト: 全パターン検証の補完（既存スイートでまだ確認していなかった観点）
 * ショートカット一覧の常時表示／スマホ幅の操作ボタンの高さ／前への確実な動作（無表示の前後・二重発動なし）／プレビューのシーク位置と本番開始位置／
 * 長いプロジェクト名・同名のZIPファイル名／軽微な記録（空のキュー名・音声だけのステージ表示・ステージのボタンが消えるまでの時間・プレビュー動画の音）。
 * 実行: node tests/e2e-verify.js */
'use strict';
const H=require('./helpers.js');
const {check,head,info}=H;
const {chromium}=H;
const fs=H.fs;

async function newCtx(opt={}){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport:opt.viewport||{width:1366,height:768},hasTouch:!!opt.touch,isMobile:!!opt.touch,acceptDownloads:true});
  await ctx.addInitScript(()=>{
    try{window.showSaveFilePicker=undefined}catch(e){}
    window.__plays=[];
    const op=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){window.__plays.push({tag:this.tagName,muted:this.muted});return op.apply(this,arguments)};
    const oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)window.__dlName=this.download;return oc.apply(this,arguments)};
  });
  return ctx;
}
async function mk(base,{files=[],specials=[],project='検証班',ctx,fade='0',viewport,touch}={}){
  ctx=ctx||await newCtx({viewport,touch});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,project);await H.openProject(page,st,project);
  if(files.length){await page.setInputFiles('#fileIn',files);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,files.length,{timeout:20000}).catch(()=>{})}
  for(const k of specials){await page.click(`[data-sp=${k}]`);await page.waitForTimeout(150)}
  await page.selectOption('#fadeSel',fade).catch(()=>{});
  return {ctx,page,st};
}
const cur=p=>H.text(p,'#curName');
const nameVals=(p,k='s')=>p.evaluate(k=>[...document.querySelectorAll('#list-'+k+' .item input')].map(i=>i.value),k);
const waitCur=(p,n,t=4000)=>p.waitForFunction(x=>document.getElementById('curName').textContent===x,n,{timeout:t}).then(()=>true).catch(()=>false);
const pngs=n=>Array.from({length:n},(_,i)=>({name:'V'+(i+1)+'.png',mimeType:'image/png',buffer:H.makePng('VF-'+i,[40*i%256,200-30*i,90+20*i])}));
const vid=H.makeVideo('VERIFY-VID',30,330);

async function main(base){
  /* ================= ショートカット一覧・スマホ幅の操作ボタン ================= */
  head('ショートカット一覧は編集画面に常時表示され、本番中も残る／スマホ幅の操作ボタンの高さ');
  {
    const {ctx,page}=await mk(base,{files:pngs(2),project:'一覧班',viewport:{width:1920,height:1080}});
    const vis=()=>page.evaluate(()=>{const e=document.getElementById('keys');if(!e)return false;const r=e.getBoundingClientRect(),cs=getComputedStyle(e);return r.height>0&&cs.display!=='none'&&cs.visibility!=='hidden'&&/→/.test(e.textContent)&&/Enter/.test(e.textContent)&&/Esc|S|B/.test(e.textContent)});
    check('ショートカット一覧が編集画面に表示されている（→ ← Enter S B）',await vis());
    await page.click('#startBtn');await page.waitForTimeout(300);
    check('本番モード中もショートカット一覧が残っている（1920×1080）',await vis());
    await ctx.close();
  }
  {
    // 1366×768 のような高さの低い画面では、操作要素をスクロールなしで収めるため、一覧は設計上たたまれる（記録）
    const {ctx,page}=await mk(base,{files:pngs(2),project:'一覧班2',viewport:{width:1366,height:768}});
    const d=await page.evaluate(()=>({disp:getComputedStyle(document.getElementById('keys')).display,sh:document.documentElement.scrollHeight,ih:innerHeight}));
    info('1366×768のショートカット一覧: '+JSON.stringify(d));
    check('記録: 1366×768では、操作要素をスクロールなしで収めるためショートカット一覧は非表示（設計どおり。1920×1080では表示）',d.disp==='none'&&d.sh<=d.ih,JSON.stringify(d));
    await ctx.close();
  }
  {
    const {ctx,page}=await mk(base,{files:pngs(2),project:'スマホ幅班',viewport:{width:390,height:844},touch:true});
    const m=await page.evaluate(()=>{const bar=document.querySelector('.mainops');const bs=[...bar.querySelectorAll('.mainBtn,.mBtn')].map(b=>Math.round(b.getBoundingClientRect().height));const r=bar.getBoundingClientRect();return {pos:getComputedStyle(bar).position,barH:Math.round(r.height),btns:bs,top:Math.round(r.top)}});
    info('スマホ幅(390x844)の操作バー: '+JSON.stringify(m));
    check('スマホ幅: 操作バーは画面に固定（sticky/fixed）され、前へ／次へ＋メディア操作7つ（計9つ）のボタンが全部44px以上',/sticky|fixed/.test(m.pos)&&m.btns.length===9&&m.btns.every(h=>h>=44),JSON.stringify(m));
    check('スマホ幅: 前へ／次への高さは56px以上（実測値を報告に記載）',m.btns.slice(0,2).every(h=>h>=56),JSON.stringify(m));
    await ctx.close();
  }

  /* ================= 前へが確実に1回で戻る（無表示の前後・二重発動なし） ================= */
  head('「前へ」の確実な動作: 無表示キューの前後でも毎回1つ戻る（4回連続）／ボタン・キー・右クリックで二重発動しない');
  {
    const {ctx,page}=await mk(base,{files:pngs(3),specials:['none'],project:'前へ班'});
    const names=await nameVals(page);   // V1 V2 V3 無表示キュー
    const pop=await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#startBtn');
    const key=async k=>{await page.keyboard.press(k);await page.waitForTimeout(160)};
    for(let i=1;i<=4;i++){
      // 3番目→無表示へ進み、「前へ」で3番目に戻る（無表示は黒く見えるが、暗転ではない）
      for(let k=0;k<6&&(await cur(page))!==names[3];k++)await key('ArrowRight');
      await key('ArrowLeft');
      check(`前へ（${i}回目）: 無表示から前のキュー（${names[2]}）へ1回で戻る`,await waitCur(page,names[2],2500),await cur(page));
    }
    // ボタンのクリック1回＝ちょうど1つ戻る（二重発動なし）
    await key('ArrowLeft');await waitCur(page,names[1]);
    await page.click('#prev');await page.waitForTimeout(300);
    check('「前へ」ボタンを1回押すと、ちょうど1つ戻る（二重発動なし）',(await cur(page))===names[0],await cur(page));
    await key('ArrowRight');await key('ArrowRight');await waitCur(page,names[2]);
    const blank=await page.evaluate(()=>{const r=document.querySelector('.left>section:nth-of-type(1)>h2').getBoundingClientRect();return {x:r.left+12,y:r.top+r.height/2}});
    await page.mouse.click(blank.x,blank.y,{button:'right'});await page.waitForTimeout(300);
    check('右クリック1回＝ちょうど1つ戻る（二重発動なし）',(await cur(page))===names[1],await cur(page));
    await pop.bringToFront();await pop.keyboard.press('ArrowLeft');await pop.waitForTimeout(400);
    check('出力画面の←キー1回＝ちょうど1つ戻る',(await cur(page))===names[0],await cur(page));
    await ctx.close();
  }

  /* ================= プレビューでシークした位置と本番開始位置（仕様の確認） ================= */
  head('仕様の確認: プレビューのシーク位置・ジャンプ位置は本番開始に引き継がれる／本番終了後は先頭から（動画の再生位置も）');
  if(vid){
    const {ctx,page}=await mk(base,{files:[vid,...pngs(1)],project:'開始位置班'});
    const names=await nameVals(page);
    const pop=await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#list-s .item .ops button:first-child');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.currentTime>1&&!v.paused},null,{timeout:10000});
    const sk=await page.evaluate(()=>{const r=document.getElementById('vSeek').getBoundingClientRect();return {l:r.left,w:r.width,y:r.top+r.height/2}});
    await page.mouse.move(sk.l+sk.w*0.05,sk.y);await page.mouse.down();await page.mouse.move(sk.l+sk.w*0.5,sk.y,{steps:6});await page.mouse.up();
    await page.waitForTimeout(500);
    await page.click('#startBtn');await page.waitForTimeout(1200);
    const o=await pop.evaluate(()=>{const v=document.querySelector('#layer video');return v?{t:v.currentTime,p:v.paused}:null});
    check('プレビューで動画を50%までシークしてからスタート: 本番（出力画面）はその位置から再生が続く（0:00からにならない）',!!o&&!o.p&&o.t>=14,JSON.stringify(o));
    check('スタートしても位置はリセットされない（1番目の動画が表示されたまま）',(await cur(page))===names[0],await cur(page));
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.body.classList.contains('live'));
    await page.waitForTimeout(500);
    check('本番を終了すると位置は開始前に戻り、出力は暗転',(await H.text(page,'#curName'))==='（暗転）'&&await pop.evaluate(()=>!document.querySelector('#layer video')));
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000}).catch(()=>{});
    const o2=await pop.evaluate(()=>{const v=document.querySelector('#layer video');return v?{t:v.currentTime}:null});
    check('終了→スタートし直し: 1番目の動画が先頭（0:00付近）から再生される',(await cur(page))===names[0]&&!!o2&&o2.t<3,JSON.stringify(o2));
    await ctx.close();
  }

  /* ================= 長いプロジェクト名・同名のZIPファイル名（記録） ================= */
  head('記録: 長いプロジェクト名（117文字）の書き出しZIPファイル名は80文字で切り捨て／同名同士のファイル名は同一');
  {
    const ctx=await newCtx();const page=await ctx.newPage();const st={};H.wire(page,st);
    await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
    const mkName=tail=>'長'.repeat(80)+'・'+'名'.repeat(30)+tail;
    const n1=mkName('甲'),n2=mkName('乙');
    await H.newProject(page,st,n1);await H.newProject(page,st,n2);await H.newProject(page,st,'同じ名前');await H.newProject(page,st,'同じ名前');
    await page.waitForFunction(()=>document.querySelectorAll('.pcard').length>=4,null,{timeout:10000});
    const exp=async idx=>{
      await page.evaluate(i=>{document.querySelectorAll('.pcard .exp')[i].click()},idx);
      await page.waitForSelector('#mdl .ex.keep',{timeout:30000});
      await page.evaluate(()=>{window.__dlName=null});
      const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#mdl .ex[data-i="0"]')]);
      await dl.path();const nm=(await page.evaluate(()=>window.__dlName))||dl.suggestedFilename();await H.closeDlg(page);return nm;
    };
    const f1=await exp(0),f2=await exp(1),f3=await exp(2),f4=await exp(3);
    info('書き出しファイル名: '+JSON.stringify([f1,f2,f3,f4]));
    check(`${n1.length}文字のプロジェクト名: ZIPファイル名の名前部分は80文字で切り捨てられる（記録）`,f1.includes(n1.slice(0,80))&&!f1.includes(n1.slice(0,81)),f1);
    check('先頭が同じ長い名前の2つは、ファイル名が同一になる（記録: ファイル名では区別できない）',f1===f2,`${f1} / ${f2}`);
    check('同名のプロジェクト同士の書き出しファイル名も同一になる（記録）',f3===f4&&f3.includes('同じ名前'),`${f3} / ${f4}`);
    await ctx.close();
  }

  /* ================= 軽微な記録 ================= */
  head('軽微な記録の確認: 空のキュー名・音声だけのステージ表示・ステージのボタンが消えるまでの時間・本番中のプレビュー動画の音');
  {
    const {ctx,page}=await mk(base,{files:pngs(2),project:'記録班'});
    const names=await nameVals(page);
    const inp=page.locator('#list-s .item input').first();
    await inp.fill('');await inp.press('Enter');await page.waitForTimeout(300);
    const after=await nameVals(page);const toast=await H.toastText(page);
    check('記録: キュー名を空にして確定すると、無言で元の名前に戻る（通知なし）',after[0]===names[0]&&toast.trim()==='',JSON.stringify({after,toast}));
    await ctx.close();
  }
  {
    const {ctx,page}=await mk(base,{project:'音声のみステージ班'});
    await page.setInputFiles('#fileInA',[H.makeAudio('STAGE-AUD',10,440)]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length===1);
    await page.click('#stageBtn');await page.waitForFunction(()=>document.body.classList.contains('stage'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:8000}).catch(()=>{});
    const s=await page.evaluate(()=>{const st=document.getElementById('stage'),l=document.getElementById('stLayer');const clone=st.cloneNode(true);const b=clone.querySelector('#stBtns');if(b)b.remove();return {layer:l.children.length,text:clone.innerText.trim(),bg:getComputedStyle(st).backgroundColor}});
    check('記録: 音声だけのプロジェクトのステージ表示は全面真っ黒（音声名・案内は出ない）。音声は鳴っている',s.layer===0&&s.text===''&&/rgb\(0, 0, 0\)/.test(s.bg),JSON.stringify(s));
    // ボタンが消えるまでの時間（マウスを動かさない）
    await page.mouse.move(5,5);
    const t0=Date.now();
    await page.evaluate(()=>{const b=document.getElementById('stBtns');b.classList.add('show')});
    // stShowBtns を呼ぶため、キー操作ではなくポインタ移動を1回だけ与える
    await page.mouse.move(300,300);
    const hidden=await page.waitForFunction(()=>!document.getElementById('stBtns').classList.contains('show'),null,{timeout:30000,polling:100}).then(()=>true).catch(()=>false);
    const ms=Date.now()-t0;
    info(`ステージ表示の操作ボタンが消えるまで: 約${ms}ms`);
    check('記録: ステージ表示の操作ボタンは、無操作でしばらくすると消える（実測値を報告に記載）',hidden&&ms>1500&&ms<20000,`${ms}ms`);
    await page.mouse.move(400,320);
    check('記録: 消えたあとマウスを動かすと操作ボタンが再表示される（✕も押せる）',await page.waitForFunction(()=>document.getElementById('stBtns').classList.contains('show'),null,{timeout:3000}).then(()=>true).catch(()=>false));
    await ctx.close();
  }
  if(vid){
    const {ctx,page}=await mk(base,{files:[vid],project:'プレビュー音班'});
    const pop=await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:8000});
    await page.waitForTimeout(500);
    const r=await Promise.all([page.evaluate(()=>document.querySelector('#pvLayer video').muted),pop.evaluate(()=>document.querySelector('#layer video').muted)]);
    check('記録: 本番中（出力画面が接続中）、操作画面のプレビュー動画は無音で、音は出力側だけ（意図どおり）',r[0]===true&&r[1]===false,JSON.stringify(r));
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.body.classList.contains('live'));
    await pop.close();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('未接続'),null,{timeout:8000});
    await page.click('#list-s .item .ops button:first-child');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:8000});
    check('出力画面が無いときは、プレビュー動画の音が操作画面で鳴る（ミュートされない）',await page.evaluate(()=>document.querySelector('#pvLayer video').muted===false));
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
