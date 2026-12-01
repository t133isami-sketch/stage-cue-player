/* ブラウザE2Eテスト: 動画・音声のメディア操作ボタン（一時停止／再開／最初から）
 * 編集画面・本番モード（出力画面あり）の両方で同じ意味で動くこと。Sで止めた音声を再開できること。
 * 実行: node tests/e2e-media.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES}=H;
const vid=H.makeVideo('MEDIA-VID',20,330),aud=H.makeAudio('MEDIA-AUD',20,523);
const cur=p=>H.text(p,'#curName');
const dis=(p,id)=>p.evaluate(i=>document.getElementById(i).disabled,id);
const vT=p=>p.evaluate(()=>document.querySelector('#pvLayer video').currentTime);
const oT=p=>p.evaluate(()=>{const v=document.querySelector('#layer video');return v?v.currentTime:-1});
const aOutEl=p=>p.evaluate(()=>{const a=window.__els.find(e=>e.tagName==='AUDIO'&&!e.ended&&e.src);return a?{p:a.paused,t:a.currentTime}:null});
async function mk(base,files,project){
  const ctx=await H.launch(H.tmpProfile());
  await ctx.addInitScript(()=>{window.__els=[];const o=document.createElement;document.createElement=function(t){const e=o.apply(this,arguments);if(/^(video|audio)$/i.test(t))window.__els.push(e);return e};const A=window.Audio;window.Audio=function(){const a=new A(...arguments);window.__els.push(a);return a};window.Audio.prototype=A.prototype});
  const {page,st}=await H.boot(base,ctx);
  await H.newProject(page,st,project);await H.openProject(page,st,project);
  await H.addFiles(page,files);
  await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,files.length,{timeout:20000});
  return {ctx,page,st};
}
async function main(base){
  head('不具合1: 編集画面でSで止めた音声は、「再開」（止めた位置から）・「最初から」・Enter・「次の音声」ボタンで再開できる');
  {
    const {ctx,page,st}=await mk(base,[aud],'音声再開班');
    await page.click('#goA');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent)&&/^0:0[2-9]/.test(document.getElementById('aTime').textContent),null,{timeout:10000});
    check('再生中: 「一時停止」「最初から」が押せ、「再開」は押せない',!(await dis(page,'aPause'))&&!(await dis(page,'aRestart'))&&(await dis(page,'aResume')));
    await page.keyboard.press('s');await page.waitForTimeout(300);
    const t0=await page.evaluate(()=>document.getElementById('aTime').textContent);
    check('Sで停止: 音声は止まるが、位置・長さの表示は保持される（0:00に戻らない）',!/再生中/.test(await H.text(page,'#aCurLbl'))&&!/^0:00 \//.test(t0),t0);
    check('停止後: 「再開」「最初から」「音声を再生（次の音声）」ボタンのどれも押せる（再生手段が塞がれない）',!(await dis(page,'aResume'))&&!(await dis(page,'aRestart'))&&!(await dis(page,'goA')));
    const sec0=+(t0.match(/^0:(\d+)/)||[0,0])[1];
    await page.click('#aResume');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:5000});
    await page.waitForTimeout(800);
    const s1=await page.evaluate(()=>{const m=document.getElementById('aTime').textContent.match(/^(\d+):(\d+)/);return +m[1]*60+ +m[2]});
    check(`「再開」: 止めた位置（${sec0}秒）から続きを再生する（0秒からではない）。再開後=${s1}秒`,s1>=sec0&&s1<=sec0+3&&s1>=2,`${sec0}→${s1}`);
    await page.keyboard.press('s');await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    check('停止後に Enter でも再開できる（止めた音声が再び再生中になる）',await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:5000}).then(()=>true).catch(()=>false));
    await page.waitForTimeout(1500);
    await page.click('#aRestart');
    await page.waitForTimeout(700);
    const s2=await page.evaluate(()=>{const m=document.getElementById('aTime').textContent.match(/^(\d+):(\d+)/);return +m[1]*60+ +m[2]});
    check('「最初から」: 0秒から再生し直す',s2<=1&&/再生中/.test(await H.text(page,'#aCurLbl')),String(s2));
    await page.keyboard.press('s');await page.waitForTimeout(300);
    await page.click('#aRestart');
    check('停止後に「最初から」でも0秒から再生できる',await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent)&&/^0:0[0-1]/.test(document.getElementById('aTime').textContent),null,{timeout:5000}).then(()=>true).catch(()=>false));
    check('ページエラー・コンソールエラーが無い（音声再開）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  head('音声が1件だけ: 再生が終わったあとも「最初から」で同じ音声を0秒から再生し直せる（Enterは従来どおり何も起きない）');
  {
    const short=H.makeAudio('SHORT-AUD',2,440);
    if(short){
      const {ctx,page,st}=await mk(base,[short],'音声1件班');
      await page.click('#startBtn');
      await page.click('#goA');
      check('再生が自然に終わる',await page.waitForFunction(()=>!/再生中/.test(document.getElementById('aCurLbl').textContent)&&/^0:0[1-2] \//.test(document.getElementById('aTime').textContent),null,{timeout:15000}).then(()=>true).catch(()=>false),await H.text(page,'#aCurLbl'));
      check('終了後: 「次の音声」は押せない（次が無い）が、「最初から」は押せる',(await dis(page,'goA'))&&!(await dis(page,'aRestart')));
      await page.keyboard.press('Enter');await page.waitForTimeout(400);
      check('終了後の Enter は従来どおり何も起きない（最後の音声のリピートにならない）',!/再生中/.test(await H.text(page,'#aCurLbl')));
      await page.click('#aRestart');
      check('「最初から」で同じ音声を0秒から再生し直せる',await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent)&&/^0:0[0-1]/.test(document.getElementById('aTime').textContent),null,{timeout:5000}).then(()=>true).catch(()=>false));
      await page.waitForFunction(()=>!/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:10000});
      check('2回目の終了後も「最初から」は押せる',!(await dis(page,'aRestart')));
      check('ページエラー・コンソールエラーが無い（音声1件の再再生）',st.errors.length===0,st.errors.join(' | '));
      await ctx.close();
    }
  }
  if(!vid||!aud){console.log('  ffmpeg が無いため動画テストは省略');return}

  head('不具合2＋動画ボタン: 編集画面の一時停止は暗転せず位置を保持／再開は止めた位置から／最初から（出力画面なし）');
  {
    const {ctx,page,st}=await mk(base,[vid],'編集動画班');
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>3},null,{timeout:15000});
    await page.click('#vPause');await page.waitForTimeout(400);
    const t1=await vT(page);
    const st1=await page.evaluate(()=>({black:document.getElementById('black').classList.contains('on'),dark:document.getElementById('pvBox').classList.contains('dark'),tm:document.getElementById('vTime').textContent,seek:document.getElementById('vSeek').disabled,sv:+document.getElementById('vSeek').value}));
    check('一時停止: 暗転にならず（プレビューは「暗転中」でない）、時刻表示・シークバーは保持（0:00/0にならず、操作可能）',!st1.black&&!st1.dark&&!/^0:00 \//.test(st1.tm)&&!st1.seek&&st1.sv>50,JSON.stringify(st1));
    await page.waitForTimeout(1000);
    check('一時停止中は位置が動かない',Math.abs((await vT(page))-t1)<0.05);
    await page.click('#vResume');
    await page.waitForFunction(t=>{const v=document.querySelector('#pvLayer video');return !v.paused&&v.currentTime>t+0.3},t1,{timeout:6000});
    check(`再開: 止めた位置（${t1.toFixed(1)}秒）から続きを再生（0:00からではない）`,(await vT(page))>=t1);
    await page.click('#vRestart');
    check('最初から: 0秒から再生し直す',await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return !v.paused&&v.currentTime<1.2},null,{timeout:5000}).then(()=>true).catch(()=>false));
    check('ページエラー・コンソールエラーが無い（編集画面の動画ボタン）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('本番モード（出力画面つき）: ボタンはラベル通りの動作だけ（キューは進まない）。出力側のメディアにも同じ操作が効く');
  {
    const {ctx,page,st}=await mk(base,[FILES.png1,vid,aud],'本番メディア班');
    const pop=await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await pop.waitForSelector('#layer img',{timeout:8000});
    await page.keyboard.press('ArrowRight');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:12000});
    const name=await cur(page);
    // 動画
    await page.click('#vPause');
    check('本番・動画の一時停止: 出力画面の動画が止まる（映像は残る）。キューは進まない',await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&v.paused},null,{timeout:5000}).then(()=>true).catch(()=>false)&&(await cur(page))===name);
    const o1=await oT(pop);await page.waitForTimeout(900);
    check('出力画面の動画は止まったまま位置を保持する',Math.abs((await oT(pop))-o1)<0.05&&o1>1,String(o1));
    await page.click('#vResume');
    check('本番・動画の再開: 出力画面が止めた位置から続きを再生。キューは進まない',await pop.waitForFunction(t=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>=t},o1,{timeout:5000}).then(()=>true).catch(()=>false)&&(await cur(page))===name);
    await page.waitForTimeout(800);
    await page.click('#vRestart');
    check('本番・動画の最初から: 出力画面が0秒から再生し直す。キューは進まない',await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime<1},null,{timeout:5000}).then(()=>true).catch(()=>false)&&(await cur(page))===name);
    // 音声
    await page.click('#goA');
    await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>1.2),null,{timeout:10000});
    await page.click('#aPause');
    check('本番・音声の一時停止: 出力画面の音声が止まる（操作側だけが止まって出力が流れ続けない）。キューは進まない',await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO')&&!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended),null,{timeout:5000}).then(()=>true).catch(()=>false)&&(await cur(page))===name&&/一時停止中/.test(await H.text(page,'#aCurLbl')));
    const a1=(await aOutEl(pop)).t;await page.waitForTimeout(800);
    check('音声は一時停止中、位置を保持（操作画面の時間表示も0:00に戻らない）',Math.abs((await aOutEl(pop)).t-a1)<0.05&&!/^0:00 \//.test(await H.text(page,'#aTime')),a1+' '+await H.text(page,'#aTime'));
    await page.keyboard.press('b');await page.keyboard.press('b'); // 暗転→解除しても、本人が止めた音声は勝手に鳴り出さない
    await page.waitForTimeout(500);
    check('一時停止した音声は、暗転の解除では再開しない',!(await pop.evaluate(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended))));
    await page.click('#aResume');
    check('本番・音声の再開: 出力画面が止めた位置から続きを再生',await pop.waitForFunction(t=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>=t-0.05),a1,{timeout:5000}).then(()=>true).catch(()=>false));
    await page.waitForTimeout(1500);
    await page.click('#aRestart');
    check('本番・音声の最初から: 出力画面の音声が0秒から',await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended&&e.currentTime<1),null,{timeout:6000}).then(()=>true).catch(()=>false));
    // S で停止 → 再開（本番）
    await page.waitForTimeout(1200);
    await page.keyboard.press('s');
    check('本番・Sで音声が止まる（出力画面）',await pop.waitForFunction(()=>!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended),null,{timeout:5000}).then(()=>true).catch(()=>false));
    check('本番・Sで止めたあとも「再開」「音声を再生」が押せる',!(await dis(page,'aResume'))&&!(await dis(page,'goA')));
    await page.click('#aResume');
    check('本番・Sで止めた音声を「再開」で再生できる（出力画面）',await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.8),null,{timeout:8000}).then(()=>true).catch(()=>false));
    check('どのボタンを押してもキューは進まず戻らない（動画のまま）',(await cur(page))===name);
    check('ページエラー・コンソールエラーが無い（本番メディア操作）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
}
(async()=>{
  const s=await H.serve(H.ROOT);
  try{await main(s.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{s.srv.close()}
  process.exit(H.summary()?1:0);
})();
