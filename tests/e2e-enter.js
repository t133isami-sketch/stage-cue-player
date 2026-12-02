/* ブラウザE2Eテスト: Enterで次の音声が順に再生される（どの要素にフォーカスがあっても）。再現テスト。
 * 実行: node tests/e2e-enter.js */
'use strict';
const H=require('./helpers.js');
const {check,head}=H;

const SPY=opt=>{
  window.__els=[];window.__ug=!opt.block;
  const op=HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play=function(){
    window.__els.push(this);
    if(opt.block&&!this.muted&&!window.__ug)return Promise.reject(new DOMException('blocked','NotAllowedError'));
    return op.apply(this,arguments);
  };
  if(opt.block)['pointerdown','click','keydown'].forEach(e=>addEventListener(e,()=>{window.__ug=true},true));
};
async function mk(base,files,opt={}){
  const ctx=await H.launch(H.tmpProfile());
  await ctx.addInitScript(SPY,{block:!!opt.block});
  const page=await ctx.newPage();const st={};H.wire(page,st);
  await page.goto(H.appUrl(base));await page.waitForSelector('#pgrid',{state:'attached'});
  await H.newProject(page,st,'Enter検証班');await H.openProject(page,st,'Enter検証班');
  await page.setInputFiles('#fileIn',files);
  await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,files.length,{timeout:20000}).catch(()=>{});
  return {ctx,page,st};
}
const aName=page=>H.text(page,'#aCurName');
const aLbl=page=>H.text(page,'#aCurLbl');
const playingEls=page=>page.evaluate(()=>window.__els.filter(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0&&!e.ended).length);
async function waitName(page,n,t=8000){return page.waitForFunction(x=>document.getElementById('aCurName').textContent===x,n,{timeout:t}).then(()=>true).catch(()=>false)}
async function waitEnded(page,t=12000){return page.waitForFunction(()=>!document.getElementById('aCurLbl').textContent.includes('再生中'),null,{timeout:t}).then(()=>true).catch(()=>false)}

async function main(base){
  const A=[1,2,3].map(i=>H.makeAudio('AUD'+i,1.2,400+i*100));
  const img=H.FILES.png1;
  head('Enterで次の音声（再現）: フォーカス位置ごと');
  const focusCases=[
    ['何もフォーカスしていない（本文）',async p=>{await p.evaluate(()=>document.activeElement&&document.activeElement.blur())}],
    ['「次へ」ボタンをクリックした直後（ボタンにフォーカス）',async p=>{await p.click('#go')}],
    ['「前へ」ボタンをクリックした直後',async p=>{await p.click('#go');await p.click('#go');await p.click('#prev')}],
    ['「音声を再生」ボタンをクリックした直後（Enterがボタンのクリックにもなる位置）',null],
    ['「暗転」ボタンをクリックした直後',async p=>{await p.click('#black');await p.click('#black')}],
    ['「音声の最初から」ボタンにフォーカス',async p=>{await p.focus('#aRestart')}],
    ['Tabキーで本番操作のボタンへ移動した直後',async p=>{await p.keyboard.press('Tab')}],
  ];
  for(const [label,pre] of focusCases){
    const {ctx,page,st}=await mk(base,[img,...A]);
    const pop=await H.openOutput(ctx,page);
    await page.bringToFront();await page.click('#startBtn');
    if(pre)await pre(page);else{await page.click('#goA');await page.evaluate(()=>{document.getElementById('goA').focus()});
      // ▶で最初の音声が鳴り始めるので、いったん止めて先頭に戻したい → ここでは aidx が進んでいるため、別の検証にする
    }
    if(!pre){ // 「音声を再生」ボタンにフォーカスがある状態で Enter: 2番目が1回だけ鳴る（ボタンのクリックと二重に進まない）
      await page.keyboard.press('Enter');
      const ok=await waitName(page,'AUD2');await page.waitForTimeout(500);
      check(`Enter: ${label} → 次の音声（2番目）が1回だけ再生される（二重に進まない）`,ok&&(await aName(page))==='AUD2',await aName(page));
    }else{
      await page.keyboard.press('Enter');
      const ok=await waitName(page,'AUD1');
      const played=await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0),null,{timeout:6000}).then(()=>true).catch(()=>false);
      check(`Enter: ${label} → 最初の音声が再生される`,ok&&played,`name=${await aName(page)} played=${played}`);
    }
    check(`  （上の続き）ページエラーが無い`,st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('Enterで順送り: 1番目 → 2番目 → 3番目（最後）');
  {
    const {ctx,page,st}=await mk(base,[img,...A]);
    const pop=await H.openOutput(ctx,page);
    await page.bringToFront();await page.click('#startBtn');
    const seq=['AUD1','AUD2','AUD3'];
    for(let i=0;i<3;i++){
      await page.keyboard.press('Enter');
      const ok=await waitName(page,seq[i]);
      const played=await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.05),null,{timeout:6000}).then(()=>true).catch(()=>false);
      check(`Enter ${i+1}回目: ${seq[i]} が出力画面で再生される`,ok&&played,`name=${await aName(page)}`);
      check(`Enter ${i+1}回目: 音声は1つだけ鳴っている（重ならない）`,(await pop.evaluate(()=>window.__els.filter(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended).length))===1);
      const ended=await waitEnded(page);
      check(`${seq[i]} が終わると「再生中」の表示が消える`,ended);
    }
    await page.keyboard.press('Enter');await page.waitForTimeout(600);
    check('最後の音声が終わったあとにEnter: 次の音声は無いので何も起きない（最後の音声のリピートにならない。終了状態のまま）',(await aName(page))==='AUD3'&&!(await aLbl(page)).includes('再生中')&&await page.evaluate(()=>document.getElementById('goA').disabled),await aName(page)+' '+await aLbl(page));
    await page.keyboard.press('s');await page.waitForTimeout(300);
    // 再生中にEnter: すぐ次へ（途中で切り替わる）
    await page.click('#goA').catch(()=>{});
    check('ページエラーが無い（順送り）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // 途中のEnter（再生中に押すと、次の音声へすぐ切り替わる）／出力画面でのEnter
    const {ctx,page,st}=await mk(base,[img,...A]);
    const pop=await H.openOutput(ctx,page);
    await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('Enter');await waitName(page,'AUD1');
    await page.keyboard.press('Enter');
    check('再生中にEnter: すぐ次の音声（AUD2）に切り替わる',await waitName(page,'AUD2'));
    await page.bringToFront();await page.keyboard.press('s');await page.waitForTimeout(400); // Sで止めた直後
    await pop.bringToFront();await pop.keyboard.press('Enter');
    check('Sで止めた直後でも、出力画面のEnterは止めた音声（AUD2）の再開ではなく次の音声（AUD3）を再生する',await waitName(page,'AUD3')&&await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0),null,{timeout:6000}).then(()=>true).catch(()=>false));
    await ctx.close();
  }
  {
    // 出力画面なし（この端末で再生）
    const {ctx,page,st}=await mk(base,[img,...A]);
    await page.click('#startBtn');
    const seq=['AUD1','AUD2','AUD3'];let ok=true;
    for(let i=0;i<3;i++){await page.keyboard.press('Enter');ok=ok&&await waitName(page,seq[i])&&await playingEls(page).then(()=>page.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0),null,{timeout:6000}).then(()=>true).catch(()=>false));await waitEnded(page)}
    check('出力画面なし: Enterで1番目→2番目→3番目の順に、この端末で再生される',ok);
    await ctx.close();
  }

  head('Enter: 自動再生ブロック（出力画面にまだ一度も操作していない状態）');
  {
    const {ctx,page,st}=await mk(base,[img,...A],{block:true});
    const pop=await H.openOutput(ctx,page);
    await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('Enter');
    await waitName(page,'AUD1');
    await page.waitForTimeout(700);
    const heard=await page.evaluate(()=>window.__els.some(e=>e.tagName==='AUDIO'&&e.currentTime>0));
    const heardOut=await pop.evaluate(()=>window.__els.some(e=>e.tagName==='AUDIO'&&e.currentTime>0));
    check('出力画面で自動再生がブロックされても、Enterを押したら音が出る（操作画面側で再生される）',heard||heardOut,`control=${heard} output=${heardOut} warn=${await H.text(page,'#audioWarn')}`);
    await ctx.close();
  }
}
(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await main(cur.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
