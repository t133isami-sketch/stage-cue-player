/* ブラウザE2Eテスト: 音の出どころを1か所にする（二重に聞こえない）
 * 出力画面が複数開いていても、音（音声キュー・動画の音）が出るのは「音声担当」の出力画面1つだけ（最初に開いたもの）。ほかは映像のみ（動画はミュート）。
 * 担当が閉じられたら残りの1つが引き継ぐ。操作画面の代行再生と出力画面の再生は重ならない（遅れて届く通知・再生ブロックからの復帰・出力側の再生見張りを含む）。
 * 「鳴っている」とは、再生中（paused でない）・ミュートでない・音量あり・元のファイルを持つ、メディア要素のこと（ページ全部を数える）。
 * 実行: node tests/e2e-audio-source.js */
'use strict';
const H=require('./helpers.js');
const {check,head}=H;
const {chromium}=H;

async function newCtx(){
  const ctx=await chromium.launchPersistentContext(H.tmpProfile(),{headless:true,args:['--autoplay-policy=no-user-gesture-required'],ignoreDefaultArgs:['--hide-scrollbars'],viewport:{width:1366,height:768},acceptDownloads:true});
  await ctx.addInitScript(()=>{
    try{window.showSaveFilePicker=undefined}catch(e){}
    window.__media=[];window.__playLog=[];
    const op=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      window.__media.push(this);window.__playLog.push({tag:this.tagName,muted:this.muted});
      if(window.__blockAudio&&this.tagName==='AUDIO'&&!this.muted)return Promise.reject(new DOMException('blocked','NotAllowedError')); // 再生ブロックの再現
      return op.apply(this,arguments);
    };
    // 音声の再生位置が止まったブラウザの再現（出力側の4秒の再生見張りを働かせる）
    const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
    let frozen=new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype,'currentTime',{configurable:true,get(){
      if(window.__freeze&&this.tagName==='AUDIO'){if(!frozen.has(this))frozen.set(this,d.get.call(this));return frozen.get(this)}
      return d.get.call(this);
    },set(v){frozen.delete(this);d.set.call(this,v)}});
    // 出力画面の通知の欠落・遅れの再現
    const pm=BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage=function(m){
      if(window.__dropAck&&m&&m.type==='audioAck')return;
      if(window.__delayStarted&&m&&m.type==='audioStarted'){const me=this;setTimeout(()=>pm.call(me,m),window.__delayStarted);return}
      return pm.apply(this,arguments);
    };
  });
  return ctx;
}
async function mk(base,{files=[],audio=[],project='音の出どころ班',ctx}={}){
  ctx=ctx||await newCtx();
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,project);await H.openProject(page,st,project);
  if(files.length){await page.setInputFiles('#fileIn',files);await page.waitForFunction(n=>document.querySelectorAll('#list-s .item').length>=n,files.length,{timeout:20000}).catch(()=>{})}
  if(audio.length){await page.setInputFiles('#fileInA',audio);await page.waitForFunction(n=>document.querySelectorAll('#list-a .item').length>=n,audio.length,{timeout:20000}).catch(()=>{})}
  await page.selectOption('#fadeSel','0');
  return {ctx,page,st};
}
async function openAnother(ctx,page){
  const [p]=await Promise.all([ctx.waitForEvent('page'),page.click('#openOut')]);await p.waitForLoadState();
  await page.waitForTimeout(900);return p;
}
const audible=p=>p.evaluate(()=>[...new Set(window.__media)].filter(e=>!e.paused&&!e.ended&&!e.muted&&e.volume>0&&(e.getAttribute('src')||e.currentSrc)).length);
const total=async ps=>{let n=0;for(const p of ps)n+=await audible(p);return n};
const vState=p=>p.evaluate(()=>{const v=document.querySelector('#layer video');return v?{muted:v.muted,paused:v.paused,t:v.currentTime}:null});
const label=p=>H.text(p,'#aCurLbl');
const vid=H.makeVideo('SRC-VID',40,330);

async function main(base){
  /* ================= 動画の音: 出力画面が複数でも担当の1つだけ ================= */
  head('動画の音: 出力画面が複数開いていても、音が出るのは音声担当（最初に開いた出力画面）の1つだけ。ほかは映像のみ（ミュート）');
  if(vid){
    const {ctx,page}=await mk(base,{files:[vid],project:'動画の担当班'});
    const p1=await H.openOutput(ctx,page);
    const p2=await openAnother(ctx,page);
    await page.bringToFront();await page.click('#startBtn');await page.keyboard.press('ArrowRight');
    for(const p of [p1,p2])await p.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>0.3},null,{timeout:12000}).catch(()=>{});
    await page.waitForTimeout(500);
    const s1=await vState(p1),s2=await vState(p2);
    check('2つの出力画面: 最初に開いた出力画面（音声担当）の動画だけが音あり',!!s1&&!s1.muted&&!s1.paused,JSON.stringify(s1));
    check('2つの出力画面: 2つ目の出力画面の動画はミュートで、映像は同じように再生される',!!s2&&s2.muted&&!s2.paused&&s2.t>0.3,JSON.stringify(s2));
    check('動画の音が鳴っている要素は、全ページ（操作画面・出力画面）を通して1つだけ',(await total([page,p1,p2]))===1,String(await total([page,p1,p2])));
    const log2=await p2.evaluate(()=>window.__playLog.filter(x=>x.tag==='VIDEO'));
    check('2つ目の出力画面は、動画を音ありで再生しようとしたことが一度も無い（開始の瞬間にも二重にならない）',log2.length>0&&log2.every(x=>x.muted),JSON.stringify(log2));
    // 3つ目を、動画の再生中に開く
    const p3=await openAnother(ctx,page);
    await p3.waitForFunction(()=>{const v=document.querySelector('#layer video');return !!v},null,{timeout:10000}).catch(()=>{});
    await page.waitForTimeout(800);
    const log3=await p3.evaluate(()=>window.__playLog.filter(x=>x.tag==='VIDEO'));
    check('再生中に3つ目の出力画面を開いても、その出力画面の動画は最初からミュート（音の重なりが生じない）',log3.length>0&&log3.every(x=>x.muted),JSON.stringify(log3));
    check('3つ開いても、音が鳴っている要素は1つだけ',(await total([page,p1,p2,p3]))===1,String(await total([page,p1,p2,p3])));
    // 担当を閉じる → 残りの1つが引き継ぐ
    await p1.close();
    await page.waitForTimeout(2500);
    const t2=await vState(p2),t3=await vState(p3);
    check('担当の出力画面を閉じると、残りのうち先に開いた1つ（2つ目）が引き継ぎ、動画の音が出る（映像は途切れず続く）',!!t2&&!t2.muted&&!t2.paused,JSON.stringify(t2));
    check('引き継いだあとも、3つ目はミュートのまま',!!t3&&t3.muted&&!t3.paused,JSON.stringify(t3));
    check('引き継いだあとも、鳴っているのは1つだけ',(await total([page,p2,p3]))===1,String(await total([page,p2,p3])));
    await ctx.close();
  }

  /* ================= 音声キュー: 出力画面が複数でも担当の1つだけ／引き継ぎ ================= */
  head('音声キュー: 出力画面が複数でも鳴るのは担当の1つだけ／担当を閉じると、残りが続きから鳴らす');
  {
    const {ctx,page}=await mk(base,{audio:[H.makeAudio('SRC-A1',40,440),H.makeAudio('SRC-A2',40,520)],project:'音声の担当班'});
    const p1=await H.openOutput(ctx,page);
    const p2=await openAnother(ctx,page);
    const p3=await openAnother(ctx,page);
    await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:8000});
    await page.waitForTimeout(3600);
    const n=[await audible(page),await audible(p1),await audible(p2),await audible(p3)];
    check('3つの出力画面: 音声キューの音は最初に開いた出力画面だけで鳴る（操作画面・ほかの出力画面は鳴らさない）',JSON.stringify(n)==='[0,1,0,0]',JSON.stringify(n));
    // 担当を閉じる
    await p1.close();
    await page.waitForFunction(()=>true);
    const resumed=await Promise.race([
      (async()=>{for(let i=0;i<60;i++){await page.waitForTimeout(150);if((await audible(p2))===1)return true}return false})(),
    ]);
    check('担当を閉じると、残りの出力画面（2つ目）が音声を引き継いで鳴らす（数秒以内）',resumed);
    await page.waitForTimeout(500);
    const pos=await p2.evaluate(()=>{const a=window.__media.filter(e=>!e.paused&&e.tagName==='AUDIO').pop();return a?a.currentTime:-1});
    check('引き継いだ音声は、止まった位置の近くから続く（0:00に戻らない）',pos>=2.5,String(pos));
    check('引き継いだあと、鳴っているのは1つだけ',(await total([page,p2,p3]))===1,String(await total([page,p2,p3])));
    check('操作画面の表示は「再生中」のまま',/再生中/.test(await label(page)));
    // 次の音声（Enter）も、新しい担当の1つだけ
    await page.keyboard.press('Enter');await page.waitForTimeout(1800);
    const m=[await audible(page),await audible(p2),await audible(p3)];
    check('次の音声へ進んでも、新しい担当の1つだけで鳴る',JSON.stringify(m)==='[0,1,0]',JSON.stringify(m));
    await ctx.close();
  }

  /* ================= 代行再生と出力画面の再生が重ならない ================= */
  head('代行再生: 出力画面の開始の通知が来ない・遅れるとき、操作画面が代わりに鳴らしても、出力画面と重ならない（遅れて届く通知があっても）');
  {
    const {ctx,page}=await mk(base,{audio:[H.makeAudio('SRC-B1',40,440)],project:'代行再生班'});
    const p1=await H.openOutput(ctx,page);await page.waitForTimeout(2500);await page.bringToFront();
    // 受領の返事（audioAck）を落とし、開始の通知（audioStarted）を3.6秒遅らせる: 操作画面は2.5秒で代行再生に切り替わり、そのあと通知が届く
    await p1.evaluate(()=>{window.__dropAck=true;window.__delayStarted=3600});
    await page.click('#startBtn');
    let max=0;const samples=[];
    await page.keyboard.press('Enter');
    for(let i=0;i<70;i++){await page.waitForTimeout(100);const n=await total([page,p1]);samples.push(n);if(n>max)max=n}
    check('通知が来ず・遅れて届く順序でも、音が鳴っている要素は常に1つ以下（重ならない）',max<=1,JSON.stringify(samples.join('')));
    const fin=[await audible(page),await audible(p1)];
    check('代行再生に切り替わったあとは、操作画面だけが鳴り、出力画面は止まっている（無音にもならない）',JSON.stringify(fin)==='[1,0]',JSON.stringify(fin));
    check('操作画面の表示は「再生中」',/再生中/.test(await label(page)));
    await ctx.close();
  }
  {
    // 再生ブロック（出力画面が音を出せない）→ 操作画面が代わりに鳴らす → 出力画面をクリックして鳴り始めたら、出力画面に任せて操作画面は止まる
    const {ctx,page}=await mk(base,{audio:[H.makeAudio('SRC-C1',40,440)],project:'再生ブロック班'});
    const p1=await H.openOutput(ctx,page);await page.waitForTimeout(2500);await page.bringToFront();
    await p1.evaluate(()=>{window.__blockAudio=true});
    await page.click('#startBtn');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>/この端末で再生/.test(document.getElementById('audioWarn').textContent),null,{timeout:8000}).catch(()=>{});
    await page.waitForTimeout(2200);
    check('出力画面が音を出せないときは、操作画面が代わりに鳴らす（無音にならない）',(await audible(page))===1&&(await audible(p1))===0,`${await audible(page)} ${await audible(p1)}`);
    const local=await page.evaluate(()=>{const a=window.__media.filter(e=>!e.paused&&e.tagName==='AUDIO').pop();return a?a.currentTime:-1});
    await p1.evaluate(()=>{window.__blockAudio=false});
    await p1.bringToFront();await p1.mouse.click(300,300); // 復旧クリック（再開専用）
    await page.waitForTimeout(1800);
    const n=[await audible(page),await audible(p1)];
    check('出力画面をクリックして出力側が鳴り始めたら、操作画面の代行再生は止まる（出力画面だけが鳴る）',JSON.stringify(n)==='[0,1]',JSON.stringify(n));
    const pos=await p1.evaluate(()=>{const a=window.__media.filter(e=>!e.paused&&e.tagName==='AUDIO').pop();return a?a.currentTime:-1});
    check('出力画面は、代行再生していた位置の近くから続く（0:00へ戻らない）',pos>=local,`local=${local} out=${pos}`);
    await ctx.close();
  }
  {
    // 出力側の「位置が4秒進まないと鳴らし直す」見張りは、二重再生の原因にならない（鳴らし直しても、鳴っているのは1つだけ）
    const {ctx,page}=await mk(base,{audio:[H.makeAudio('SRC-D1',60,440)],project:'見張り班'});
    const p1=await H.openOutput(ctx,page);await page.waitForTimeout(2500);await page.bringToFront();
    await page.click('#startBtn');await page.keyboard.press('Enter');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:8000});
    await page.waitForTimeout(1500);
    const before=(await p1.evaluate(()=>window.__playLog.filter(x=>x.tag==='AUDIO').length));
    await p1.evaluate(()=>{window.__freeze=true}); // 再生位置が進まなくなったブラウザの再現
    let max=0;const samples=[];
    for(let i=0;i<110;i++){await page.waitForTimeout(100);const n=await total([page,p1]);samples.push(n);if(n>max)max=n}
    const after=(await p1.evaluate(()=>window.__playLog.filter(x=>x.tag==='AUDIO').length));
    check('見張りが働く状況（位置が進まない）を再現できている（鳴らし直しが行われた）',after>before,`${before} → ${after}`);
    check('鳴らし直しの前後を通して、鳴っている要素は常に1つ以下（見張りが二重再生を起こさない）',max<=1,samples.join(''));
    await p1.evaluate(()=>{window.__freeze=false});
    await page.waitForTimeout(800);
    check('見張りのあとも、鳴っているのは出力画面の1つだけ',(await audible(page))===0,String(await audible(page)));
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
