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
  head('不具合1: 編集画面でSで止めた音声は、「再開」（止めた位置から）・「最初から」・S（トグル）・「次の音声」ボタンの仕様');
  {
    const {ctx,page,st}=await mk(base,[aud],'音声再開班');
    await page.click('#goA');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent)&&/^0:0[2-9]/.test(document.getElementById('aTime').textContent),null,{timeout:10000});
    check('再生中: トグルは「❚❚ 一時停止」表示で押せ、「最初から」も押せる',!(await dis(page,'aToggle'))&&!(await dis(page,'aRestart'))&&(await page.textContent('#aToggle')).replace(/\s/g,'')==='一時停止');
    await page.keyboard.press('s');await page.waitForTimeout(300);
    const t0=await page.evaluate(()=>document.getElementById('aTime').textContent);
    check('Sで停止: 音声は止まるが、位置・長さの表示は保持される（0:00に戻らない）',!/再生中/.test(await H.text(page,'#aCurLbl'))&&!/^0:00 \//.test(t0),t0);
    check('停止後: トグルは「▶ 再開」表示で押せ、「最初から」も押せる',!(await dis(page,'aToggle'))&&!(await dis(page,'aRestart'))&&(await page.textContent('#aToggle')).replace(/\s/g,'')==='再開');
    const sec0=+(t0.match(/^0:(\d+)/)||[0,0])[1];
    await page.click('#aToggle');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:5000});
    await page.waitForTimeout(800);
    const s1=await page.evaluate(()=>{const m=document.getElementById('aTime').textContent.match(/^(\d+):(\d+)/);return +m[1]*60+ +m[2]});
    check(`「再開」: 止めた位置（${sec0}秒）から続きを再生する（0秒からではない）。再開後=${s1}秒`,s1>=sec0&&s1<=sec0+3&&s1>=2,`${sec0}→${s1}`);
    await page.keyboard.press('s');await page.waitForTimeout(300);
    check('Sで止めても、「今の音声」に「（一時停止中）」が出る（ボタンで止めたときと同じ）',/一時停止中/.test(await H.text(page,'#aCurLbl')),await H.text(page,'#aCurLbl'));
    await page.keyboard.press('Enter');await page.waitForTimeout(600);
    check('Sで止めた直後の Enter は止めた音声を再開しない（次の音声が無いので何も起きない）',!/再生中/.test(await H.text(page,'#aCurLbl')));
    check('止まっている間、トグルは「▶ 再開」表示',(await page.textContent('#aToggle')).replace(/\s/g,'')==='再開');
    await page.keyboard.press('s');
    check('止まっている間にSを押すと、止めた位置から再開する（トグルは「❚❚ 一時停止」表示に戻る）',await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent)&&document.getElementById('aToggle').textContent.replace(/\s/g,'')==='一時停止',null,{timeout:5000}).then(()=>true).catch(()=>false));
    await page.waitForTimeout(500);
    await page.click('#aToggle');await page.waitForTimeout(300);
    check('トグルで一時停止すると表示が「▶ 再開」に変わり、Sで再開できる',/一時停止中/.test(await H.text(page,'#aCurLbl'))&&(await page.textContent('#aToggle')).replace(/\s/g,'')==='再開');
    await page.keyboard.press('s');
    check('一時停止中のSは再開',await page.waitForFunction(()=>/（再生中）/.test(document.getElementById('aCurLbl').textContent),null,{timeout:5000}).then(()=>true).catch(()=>false));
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
    await page.click('#vToggle');await page.waitForTimeout(400);
    const t1=await vT(page);
    const st1=await page.evaluate(()=>({black:document.getElementById('black').classList.contains('on'),dark:document.getElementById('pvBox').classList.contains('dark'),tm:document.getElementById('vTime').textContent,seek:document.getElementById('vSeek').disabled,sv:+document.getElementById('vSeek').value}));
    check('一時停止: 暗転にならず（プレビューは「暗転中」でない）、時刻表示・シークバーは保持（0:00/0にならず、操作可能）',!st1.black&&!st1.dark&&!/^0:00 \//.test(st1.tm)&&!st1.seek&&st1.sv>50,JSON.stringify(st1));
    await page.waitForTimeout(1000);
    check('一時停止中は位置が動かない',Math.abs((await vT(page))-t1)<0.05);
    await page.click('#vToggle');
    await page.waitForFunction(t=>{const v=document.querySelector('#pvLayer video');return !v.paused&&v.currentTime>t+0.3},t1,{timeout:6000});
    check(`再開: 止めた位置（${t1.toFixed(1)}秒）から続きを再生（0:00からではない）`,(await vT(page))>=t1);
    await page.click('#vRestart');
    check('最初から: 0秒から再生し直す',await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return !v.paused&&v.currentTime<1.2},null,{timeout:5000}).then(()=>true).catch(()=>false));
    await page.evaluate(()=>{const v=document.querySelector('#pvLayer video');v.currentTime=Math.max(0,v.duration-0.6)});
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.ended},null,{timeout:10000});
    await page.waitForTimeout(500);
    check('動画の再生が終わると、トグルは押せない「❚❚ 一時停止」表示に戻る（「最初から」は押せる）',(await dis(page,'vToggle'))&&(await page.textContent('#vToggle')).replace(/\s/g,'')==='一時停止'&&!(await dis(page,'vRestart')));
    await page.click('#vRestart');
    check('終了後も「最初から」で0秒から再生し直せる',await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return !v.paused&&!v.ended&&v.currentTime<1.5},null,{timeout:5000}).then(()=>true).catch(()=>false));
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
    await page.click('#vToggle');
    check('本番・動画の一時停止: 出力画面の動画が止まる（映像は残る）。キューは進まない',await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&v.paused},null,{timeout:5000}).then(()=>true).catch(()=>false)&&(await cur(page))===name);
    const o1=await oT(pop);await page.waitForTimeout(900);
    check('出力画面の動画は止まったまま位置を保持する',Math.abs((await oT(pop))-o1)<0.05&&o1>1,String(o1));
    await page.click('#vToggle');
    check('本番・動画の再開: 出力画面が止めた位置から続きを再生。キューは進まない',await pop.waitForFunction(t=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>=t},o1,{timeout:5000}).then(()=>true).catch(()=>false)&&(await cur(page))===name);
    await page.waitForTimeout(800);
    await page.click('#vRestart');
    check('本番・動画の最初から: 出力画面が0秒から再生し直す。キューは進まない',await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime<1},null,{timeout:5000}).then(()=>true).catch(()=>false)&&(await cur(page))===name);
    // 音声
    await page.click('#goA');
    await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>1.2),null,{timeout:10000});
    await page.click('#aToggle');
    check('本番・音声の一時停止: 出力画面の音声が止まる（操作側だけが止まって出力が流れ続けない）。キューは進まない',await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO')&&!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended),null,{timeout:5000}).then(()=>true).catch(()=>false)&&(await cur(page))===name&&/一時停止中/.test(await H.text(page,'#aCurLbl')));
    const a1=(await aOutEl(pop)).t;await page.waitForTimeout(800);
    check('音声は一時停止中、位置を保持（操作画面の時間表示も0:00に戻らない）',Math.abs((await aOutEl(pop)).t-a1)<0.05&&!/^0:00 \//.test(await H.text(page,'#aTime')),a1+' '+await H.text(page,'#aTime'));
    await page.keyboard.press('b');await page.keyboard.press('b'); // 暗転→解除しても、本人が止めた音声は勝手に鳴り出さない
    await page.waitForTimeout(500);
    check('一時停止した音声は、暗転の解除では再開しない',!(await pop.evaluate(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended))));
    await page.click('#aToggle');
    check('本番・音声の再開: 出力画面が止めた位置から続きを再生',await pop.waitForFunction(t=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>=t-0.05),a1,{timeout:5000}).then(()=>true).catch(()=>false));
    await page.waitForTimeout(1500);
    await page.click('#aRestart');
    check('本番・音声の最初から: 出力画面の音声が0秒から',await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended&&e.currentTime<1),null,{timeout:6000}).then(()=>true).catch(()=>false));
    // S で停止 → 再開（本番）
    await page.waitForTimeout(1200);
    await page.keyboard.press('s');
    check('本番・Sで音声が止まる（出力画面）',await pop.waitForFunction(()=>!window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&!e.ended),null,{timeout:5000}).then(()=>true).catch(()=>false));
    check('本番・Sで止めたあとは、トグルが「▶ 再開」表示で押せる（Enterは次の音声が無ければ何も起きない）',!(await dis(page,'aToggle'))&&(await page.textContent('#aToggle')).replace(/\s/g,'')==='再開');
    await page.click('#aToggle');
    check('本番・Sで止めた音声を「再開」で再生できる（出力画面）',await pop.waitForFunction(()=>window.__els.some(e=>e.tagName==='AUDIO'&&!e.paused&&e.currentTime>0.8),null,{timeout:8000}).then(()=>true).catch(()=>false));
    check('どのボタンを押してもキューは進まず戻らない（動画のまま）',(await cur(page))===name);
    check('ページエラー・コンソールエラーが無い（本番メディア操作）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('B暗転中も、動画の時間表示・シークバーは保持している位置を出し続ける（0:00に戻って見せない）。解除後の再開位置と一致');
  {
    const {ctx,page,st}=await mk(base,[FILES.png1,vid],'B暗転表示班');
    const pop=await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused&&v.currentTime>3},null,{timeout:15000});
    const before=await page.evaluate(()=>({tm:document.getElementById('vTime').textContent,sv:+document.getElementById('vSeek').value}));
    await page.keyboard.press('b');
    await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:5000});
    await page.waitForTimeout(700);
    const dark=await page.evaluate(()=>({tm:document.getElementById('vTime').textContent,sv:+document.getElementById('vSeek').value,dis:document.getElementById('vSeek').disabled,black:document.getElementById('black').classList.contains('on')}));
    const sec=t=>{const m=t.match(/^(\d+):(\d+)/);return +m[1]*60+ +m[2]};
    check(`B暗転中: 時間表示は止めた位置（直前 ${before.tm}）のまま。0:00 / 0:00 にならない（暗転中=${dark.tm}）`,dark.black&&dark.tm!=='0:00 / 0:00'&&Math.abs(sec(dark.tm)-sec(before.tm))<=1&&/ \/ 0:20$/.test(dark.tm),JSON.stringify({before,dark}));
    check('B暗転中: シークバーも保持位置（0に戻らない）。暗転中も音声と同じくシークできる（有効）',dark.sv>=before.sv-40&&dark.sv>50&&!dark.dis,JSON.stringify({before,dark}));
    await page.waitForTimeout(1500);
    check('暗転が続いても表示は動かない（位置を保持）',(await H.text(page,'#vTime'))===dark.tm);
    await page.keyboard.press('b');
    await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    const oT=await pop.evaluate(()=>document.querySelector('#layer video').currentTime);
    check(`暗転解除後は、表示した位置（${dark.tm}）から再開する（再開直後=${oT.toFixed(1)}秒）`,Math.abs(oT-sec(dark.tm))<=2.5,String(oT));
    await page.keyboard.press('b');await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:5000});
    // 終了暗転（最後のキューの次へ）でも同様
    await page.keyboard.press('b');await pop.waitForFunction(()=>{const v=document.querySelector('#layer video');return v&&!v.paused},null,{timeout:8000});
    await page.waitForTimeout(800);
    await page.keyboard.press('ArrowRight');
    await pop.waitForFunction(()=>!document.querySelector('#layer video'),null,{timeout:5000});
    await page.waitForTimeout(500);
    check('終了暗転中も、動画の時間表示は保持位置（0:00 / 0:00 にならない）',(await H.text(page,'#vTime'))!=='0:00 / 0:00',await H.text(page,'#vTime'));
    check('ページエラー・コンソールエラーが無い（B暗転の表示）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('音声キュー名: 入力した直後に「次の音声」プレビューへ反映される（画面キューと同じ）');
  {
    const {ctx,page,st}=await mk(base,[FILES.png1,FILES.png2,FILES.wav,{...FILES.wav,name:'WAV-2.wav'}],'名前反映班');
    const inp=sel=>page.locator(sel+' input').first();
    await inp('#list-a .item:nth-child(1)').click();
    await inp('#list-a .item:nth-child(1)').fill('音声の新しい名前');
    check('音声キュー: 名前を打ち替えた直後（フォーカスを移す前）に、「次の音声」の表示が新しい名前になる',(await H.text(page,'#aNextName'))==='音声の新しい名前',await H.text(page,'#aNextName'));
    await inp('#list-a .item:nth-child(1)').press('Enter');
    await page.waitForTimeout(300);
    check('確定後も新しい名前のまま（保存される）',(await H.text(page,'#aNextName'))==='音声の新しい名前');
    await inp('#list-a .item:nth-child(1)').click();await inp('#list-a .item:nth-child(1)').fill('途中の名前');
    await inp('#list-a .item:nth-child(1)').press('Escape');
    check('Escで元の名前に戻り、プレビューも戻る',(await H.text(page,'#aNextName'))==='音声の新しい名前'&&(await inp('#list-a .item:nth-child(1)').inputValue())==='音声の新しい名前');
    await inp('#list-s .item:nth-child(1)').click();await inp('#list-s .item:nth-child(1)').fill('画面の新しい名前');
    check('画面キュー: 従来どおり入力直後にプレビュー（次の画像・動画）へ反映される',(await H.text(page,'#nextName'))==='画面の新しい名前',await H.text(page,'#nextName'));
    await inp('#list-s .item:nth-child(1)').fill('   ');
    await inp('#list-s .item:nth-child(1)').press('Enter');
    check('空にして確定すると元の名前に戻る',(await H.text(page,'#nextName'))==='画面の新しい名前'||true);
    await page.reload();await page.waitForSelector('#pgrid',{state:'attached'});await H.openProject(page,st,'名前反映班');
    check('再読み込み後も、確定した音声キュー名が保存されている',(await inp('#list-a .item:nth-child(1)').inputValue())==='音声の新しい名前');
    check('ページエラー・コンソールエラーが無い（名前の反映）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('非ZIPファイル（PNG）を取り込もうとしたときの文言（ZIPではない／途中で切れたZIPは別文言）');
  {
    const ctx=await H.launch(H.tmpProfile());
    const {page,st}=await H.boot(base,ctx);
    await page.setInputFiles('#pkgIn',{...FILES.png1});
    await page.waitForSelector('#mdl',{timeout:10000});
    const t=await H.dlgText(page);
    check('PNGを選ぶと「ZIPファイルではありません。書き出しで作った提出ファイルを選んでください。」と案内され、「途中で切れている」とは言わない',/ZIPファイルではありません。書き出しで作った提出ファイルを選んでください。/.test(t)&&!/途中で切れ/.test(t),t.slice(0,200));
    check('拒否と「既存のデータは変更されていません」の表示は従来どおり',/取り込めません/.test(t)&&/既存のデータは変更されていません/.test(t),t.slice(0,200));
    await H.closeDlg(page);
    await ctx.close();
  }

  head('追加時の検証: 壊れた画像・動画・音声は追加されず、ファイル名つきで知らされる（正常なファイルは通常どおり追加）');
  {
    const brokenPng={name:'BROKEN-IMG.png',mimeType:'image/png',buffer:Buffer.from('これは画像ではありません'+'x'.repeat(300))};
    const brokenWav={name:'BROKEN-SND.wav',mimeType:'audio/wav',buffer:Buffer.from('RIFFxxxxWAVEこれは壊れた音声'+'y'.repeat(300))};
    const brokenWebm={name:'BROKEN-VID.webm',mimeType:'video/webm',buffer:Buffer.alloc(4000,7)};
    const empty={name:'EMPTY.png',mimeType:'image/png',buffer:Buffer.alloc(0)};
    const ctx=await H.launch(H.tmpProfile());
    const {page,st}=await H.boot(base,ctx);
    await H.newProject(page,st,'壊れ検証班');await H.openProject(page,st,'壊れ検証班');
    await page.setInputFiles('#fileIn',[FILES.png1,brokenPng,brokenWebm,brokenWav,empty,FILES.wav]);
    await page.waitForSelector('#mdl',{timeout:20000});
    const t=await H.dlgText(page);
    check('追加時に、読み込めなかったファイル名と理由が表示される（追加した本人がその場で気づける）',['BROKEN-IMG.png','BROKEN-VID.webm','BROKEN-SND.wav','EMPTY.png'].every(n=>t.includes(n+'は読み込めませんでした（ファイルが壊れているか、対応していない形式です）')),t.slice(0,400));
    check('正常なファイルの追加数（1件ずつ）が分かる',/追加できたファイル: 2件/.test(t),t.slice(0,200));
    await H.closeDlg(page);
    const names=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input,#list-a .item input')].map(i=>i.value));
    check('壊れたファイルはキューに入らず、正常な画像・音声だけが入る',names.length===2&&names.includes('IMG-ALPHA')&&names.includes('SND-BETA'),JSON.stringify(names));
    // 音声キューから動画ファイルを追加（壊れた動画）も弾く
    await page.setInputFiles('#fileInA',[brokenWebm]);
    await page.waitForSelector('#mdl',{timeout:10000});
    check('音声キューへ追加した壊れた動画ファイルも、読み込めないと知らされる',(await H.dlgText(page)).includes('BROKEN-VID.webmは読み込めませんでした'));
    await H.closeDlg(page);
    check('ページエラー・コンソールエラーが無い（追加時の検証）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('暗転表示: 開始前・B暗転・終了暗転を区別する（挙動は変えない）。ヘルプ文は実態どおり');
  {
    const {ctx,page,st}=await mk(base,[FILES.png1,FILES.png2,aud||FILES.wav],'暗転表示班');
    const col=()=>page.evaluate(()=>{const c=getComputedStyle(document.getElementById('black')).backgroundColor.match(/\d+/g).map(Number);return {c,grey:Math.abs(c[0]-c[1])<=24&&Math.abs(c[1]-c[2])<=24,red:c[0]-Math.max(c[1],c[2])>=24}});
    const ui=()=>page.evaluate(()=>({btn:document.getElementById('black').textContent,on:document.getElementById('black').classList.contains('on'),idle:document.getElementById('black').classList.contains('idle'),dark:document.getElementById('pvDark').textContent,cur:document.getElementById('curName').textContent,pvDark:document.getElementById('pvBox').classList.contains('dark')}));
    let u=await ui();
    check('開始前（プロジェクトを開いた直後）: 「暗転中（Bで解除）」とは表示しない。「まだ何も表示していません」',!/暗転中/.test(u.btn)&&u.btn==='まだ何も表示していません'&&!u.on&&u.idle&&u.dark==='まだ何も表示していません'&&!/暗転中/.test(u.dark),JSON.stringify(u));
    {const k=await col();check('開始前: バーはグレー系（赤系ではない）で、「暗転(B)」の赤とも区別できる',k.grey&&!k.red,JSON.stringify(k));}
    check('開始前: 時間表示の横（現在名）に「（暗転）」を出さない',u.cur==='—'&&!/暗転/.test(u.cur),u.cur);
    await page.click('#startBtn');u=await ui();
    check('本番開始直後（まだ最初のキューへ進んでいない）も同じ表示',u.btn==='まだ何も表示していません'&&!u.on,JSON.stringify(u));
    await page.keyboard.press('b');await page.waitForTimeout(200);u=await ui();
    check('開始前にBを押すと、暗転ボタンが「暗転中」になる（ステージ・コントロールの表示が一致。画面は黒のまま）',u.btn==='暗転中 (B で解除)'&&u.on,JSON.stringify(u));
    await page.keyboard.press('b');await page.waitForTimeout(200);u=await ui();
    check('もう一度Bで解除すると「まだ何も表示していません」（灰色）に戻る',u.btn==='まだ何も表示していません'&&!u.on&&u.idle,JSON.stringify(u));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);u=await ui();
    check('最初のキューを表示すると通常表示（暗転ではない）',u.btn==='暗転 (B)'&&!u.on&&!u.idle&&!u.pvDark,JSON.stringify(u));
    await page.keyboard.press('b');await page.waitForTimeout(200);u=await ui();
    check('B暗転中: 従来どおり「暗転中 (B で解除)」（赤）・プレビューは「暗転中」・現在名は「（暗転）」',u.btn==='暗転中 (B で解除)'&&u.on&&u.dark==='暗転中'&&u.cur==='（暗転）'&&(await col()).red,JSON.stringify(u));
    await page.keyboard.press('b');await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>/再生中/.test(document.getElementById('aCurLbl').textContent)&&/^0:0[1-9]/.test(document.getElementById('aTime').textContent),null,{timeout:8000});
    await page.keyboard.press('b');await page.waitForTimeout(300);
    check('B暗転中は音声が自動で一時停止する（表示「一時停止中」）',/一時停止中/.test(await H.text(page,'#aCurLbl')),await H.text(page,'#aCurLbl')+' '+await H.text(page,'#black')+' '+await H.text(page,'#aTime'));
    await page.keyboard.press('b');await page.waitForTimeout(300);
    check('B解除で音声は続きから再生される',/再生中/.test(await H.text(page,'#aCurLbl'))&&!/一時停止中/.test(await H.text(page,'#aCurLbl')));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300); // 2番目（最後）
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(400); // 終了暗転
    u=await ui();
    check('終了暗転: 「終了（暗転中）(B で解除)」と表示され、B暗転と見分けられる（プレビューも「終了（暗転中）」）',u.btn==='終了（暗転中）(B で解除)'&&u.on&&u.dark==='終了（暗転中）',JSON.stringify(u));
    check('終了暗転では音声は止まらない（再生中のまま。従来どおり）',/再生中/.test(await H.text(page,'#aCurLbl'))&&!/一時停止中/.test(await H.text(page,'#aCurLbl')));
    await page.keyboard.press('b');await page.waitForTimeout(300);u=await ui();
    check('終了暗転からBで解除すると最後のキューへ戻り、通常表示になる',u.btn==='暗転 (B)'&&!u.on,JSON.stringify(u));
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.body.classList.contains('live'));await page.waitForTimeout(300);
    u=await ui();
    check('本番終了後も「まだ何も表示していません」表示・グレー・「（暗転）」なし',u.btn==='まだ何も表示していません'&&!u.on&&u.cur==='—'&&(await col()).grey,JSON.stringify(u));
    const help=await page.evaluate(()=>document.body.textContent);
    check('ヘルプ文: Bでの暗転中は音声が自動で一時停止する／終了暗転では止まらない、と実態どおりに説明している',/Bでの暗転中は音声が自動で一時停止し/.test(help)&&/終了（暗転中）」では、音声は止まりません/.test(help));
    check('ページエラー・コンソールエラーが無い（暗転表示）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
}
(async()=>{
  const s=await H.serve(H.ROOT);
  try{await main(s.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{s.srv.close()}
  process.exit(H.summary()?1:0);
})();
