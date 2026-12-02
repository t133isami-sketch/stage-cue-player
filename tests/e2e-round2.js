/* ブラウザE2Eテスト: 暗転・出力画面の引き継ぎ・ステージ表示・音声状態・ブラウザの戻る/進むなどの追加仕様
 * 実行: node tests/e2e-round2.js */
'use strict';
const H=require('./helpers.js');
const {check,head}=H;
const vid=H.makeVideo('R2-VID',20,330),aud=H.makeAudio('R2-AUD',60,523),aud5=H.makeAudio('R2-AUD5',5,440);
const sig=s=>(s||'').replace(/\s/g,'');
const lbl=p=>H.text(p,'#aCurLbl');
const tog=(p,id)=>p.evaluate(i=>{const b=document.getElementById(i);return b.textContent.replace(/\s/g,'')+(b.disabled?'|off':'|on')},id);
const pvV=p=>p.evaluate(()=>{const v=document.querySelector('#pvLayer video');return v?{p:v.paused,t:v.currentTime,e:v.ended}:null});
const outV=p=>p.evaluate(()=>{const v=document.querySelector('#layer video');return v?{p:v.paused,t:v.currentTime}:null});
async function mk(base,files,project){
  const ctx=await H.launch(H.tmpProfile());
  const {page,st}=await H.boot(base,ctx);
  await H.newProject(page,st,project);await H.openProject(page,st,project);
  await H.addFiles(page,files);
  await page.waitForFunction(n=>document.querySelectorAll('#list-s .item,#list-a .item').length>=n,files.length,{timeout:20000});
  return {ctx,page,st};
}
async function main(base){
  head('絵文字を使わず、線アイコン（SVG）で表示する。トグルは状態でアイコンも切り替わる');
  {
    const {ctx,page,st}=await mk(base,[aud,H.FILES.png1],'アイコン班');
    await H.openOutput(ctx,page);await page.bringToFront();
    const emoji=()=>page.evaluate(()=>{const re=/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{23E9}-\u{23FF}\u{25A0}-\u{25FF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}]/u;
      const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);const bad=[];let n;
      while(n=walk.nextNode()){const p=n.parentNode;if(p&&(p.closest('kbd,script,style')))continue;const m=n.textContent.match(re);if(m)bad.push(m[0]+'@'+(p.id||p.className||p.tagName))}
      return bad});
    let bad=await emoji();
    check('画面内に絵文字・ピクトグラム記号が無い（キーの矢印 kbd を除く）：ホーム以外の編集画面',bad.length===0,JSON.stringify(bad));
    const ics=await page.evaluate(()=>({vt:document.querySelector('#vToggle .sy .ic').dataset.ic,at:document.querySelector('#aToggle .sy .ic').dataset.ic,vr:document.querySelector('#vRestart .sy .ic').dataset.ic,goA:document.querySelector('#goA .sy .ic').dataset.ic,film:!!document.querySelector('.mgrp.vid .gl .ic'),vol:!!document.querySelector('.mgrp.aud .gl .ic'),grp:document.querySelector('.mgrp.vid .gl').textContent.includes('動画')&&document.querySelector('.mgrp.aud .gl').textContent.includes('音声'),stroke:getComputedStyle(document.querySelector('#vToggle .ic')).strokeWidth}));
    check('見出し（動画・音声）・最初から・次の音声にも線アイコン＋文字ラベルがある',ics.film&&ics.vol&&ics.grp&&ics.vr==='skipback'&&ics.goA==='music',JSON.stringify(ics));
    await page.keyboard.press('Enter');await page.waitForTimeout(1200);
    let a1=await page.evaluate(()=>({ic:document.querySelector('#aToggle .sy .ic').dataset.ic,sl:document.querySelector('#aToggle .sl').textContent}));
    check('音声の再生中: トグルは「一時停止」＋一時停止アイコン',a1.ic==='pause'&&a1.sl==='一時停止',JSON.stringify(a1));
    await page.keyboard.press('s');await page.waitForTimeout(400);
    a1=await page.evaluate(()=>({ic:document.querySelector('#aToggle .sy .ic').dataset.ic,sl:document.querySelector('#aToggle .sl').textContent}));
    check('止まっている間: トグルは「再開」＋再生アイコン',a1.ic==='play'&&a1.sl==='再開',JSON.stringify(a1));
    await page.click('#stageBtn');await page.waitForTimeout(500);
    const sb=await page.evaluate(()=>['stA','stS','stB','stX'].map(id=>{const b=document.getElementById(id);return [id,!!b.querySelector('.ic')||id==='stB']}));
    check('ステージ表示のボタン（♪・■▶・✕）も線アイコン',sb.every(x=>x[1]),JSON.stringify(sb));
    bad=await emoji();
    check('ステージ表示中も絵文字・ピクトグラム記号が無い',bad.length===0,JSON.stringify(bad));
    await page.evaluate(()=>document.getElementById('stX').click());await page.waitForTimeout(300);
    await page.click('#homeBtn');await page.waitForTimeout(800);
    bad=await emoji();
    check('ホーム画面（ヘルプ・使い方を含む）にも絵文字・ピクトグラム記号が無い',bad.length===0,JSON.stringify(bad));
    check('ページエラーが無い（アイコン）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('暗転中のSキー: 「今の音声」の状態表示が実際の状態と一致する');
  {
    const {ctx,page,st}=await mk(base,[aud,H.FILES.png1],'暗転S班');
    await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.keyboard.press('Enter');await page.waitForTimeout(1500);
    {const sn=()=>page.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,sl:document.getElementById('aSeek').disabled,tog:document.getElementById('aToggle').textContent.replace(/\s/g,''),td:document.getElementById('aToggle').disabled}));
    await page.click('#aToggle');await page.waitForTimeout(400);const byBtn=await sn();
    await page.click('#aToggle');await page.waitForTimeout(500);
    await page.keyboard.press('s');await page.waitForTimeout(400);const byKey=await sn();
    check('本番モード: Sキーで止めても、ボタンで止めたときと完全に同じ（一時停止中・スライダー有効・再開）',JSON.stringify(byBtn)===JSON.stringify(byKey)&&/一時停止中/.test(byKey.lbl)&&!byKey.sl&&byKey.tog==='再開'&&!byKey.td,JSON.stringify({byBtn,byKey}));
    await page.keyboard.press('s');await page.waitForTimeout(500);
    check('本番モード: Sキーで再開すると（再生中）・スライダー有効',/（再生中）/.test((await sn()).lbl)&&!(await sn()).sl);}
    await page.keyboard.press('b');await page.waitForTimeout(400);
    check('暗転中: 音声は一時停止（表示も一時停止中・トグルは再開）',/一時停止中/.test(await lbl(page))&&(await tog(page,'aToggle'))==='再開|on');
    await page.keyboard.press('s');await page.waitForTimeout(500);
    check('暗転中にSを押すと、暗転は保ったまま音声だけ再開する（表示は再生中・トグル❚❚）',/（再生中）/.test(await lbl(page))&&(await tog(page,'aToggle'))==='一時停止|on'&&/暗転中/.test(await H.text(page,'#black')),await lbl(page));
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('暗転解除後も再生中のまま',/（再生中）/.test(await lbl(page)));
    await page.keyboard.press('s');await page.waitForTimeout(400);
    check('Sで一時停止すると（一時停止中）・トグル再開',/一時停止中/.test(await lbl(page))&&(await tog(page,'aToggle'))==='再開|on');
    await page.keyboard.press('s');await page.waitForTimeout(500);
    check('Sで再開すると（再生中）に戻る',/（再生中）/.test(await lbl(page)));
    // ステージ表示の▶: 暗転中でも、暗転を保って音だけ再開（状態は壊れない）
    await page.click('#stageBtn');await page.waitForTimeout(500);
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('ステージで暗転すると音声は一時停止（▶表示・押せる）',/一時停止中/.test(await lbl(page))&&await page.evaluate(()=>!document.getElementById('stS').disabled&&document.getElementById('stS').dataset.ic==='play'));
    await page.evaluate(()=>document.getElementById('stS').click());await page.waitForTimeout(600);
    check('暗転中にステージの▶を押すと、暗転は維持したまま音声が再開する',/（再生中）/.test(await lbl(page))&&(await H.text(page,'#curName'))==='（暗転）',await lbl(page));
    await page.evaluate(()=>document.getElementById('stX').click());await page.waitForTimeout(800);
    check('ステージを閉じても音声は再生中（トグル❚❚・スライダー有効）',/（再生中）/.test(await lbl(page))&&(await tog(page,'aToggle'))==='一時停止|on'&&!(await page.evaluate(()=>document.getElementById('aSeek').disabled)));
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('暗転を解除しても音声は再生中で、Sで止め・再開できる',/（再生中）/.test(await lbl(page)));
    await page.keyboard.press('s');await page.waitForTimeout(400);
    check('止めた位置からSで再開できる（一時停止中→再生中）',/一時停止中/.test(await lbl(page)));
    await page.keyboard.press('s');await page.waitForTimeout(500);
    check('再開（再生中）',/（再生中）/.test(await lbl(page)));
    check('ページエラーが無い（暗転中のS）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('ブラウザの「戻る」「進む」: ホーム⇔プロジェクト編集画面');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'戻る進む班');
    const home=()=>page.evaluate(()=>document.body.classList.contains('home'));
    await page.goBack();await page.waitForTimeout(800);
    check('「戻る」でホームに戻る',await home());
    await page.goForward();await page.waitForTimeout(1200);
    check('「進む」で開いていたプロジェクトの編集画面に戻る（キューも表示される）',!(await home())&&(await page.evaluate(()=>document.querySelectorAll('#list-s .item').length))===2);
    await page.goBack();await page.waitForTimeout(800);
    check('もう一度「戻る」でホームに戻れる',await home());
    check('ページエラーが無い（戻る・進む）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('アプリ内の「ホームに戻る」でも履歴に積まれ、ブラウザの「戻る」で編集画面へ、「進む」でホームへ戻れる');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'ホーム履歴班');
    const home=()=>page.evaluate(()=>document.body.classList.contains('home'));
    await page.click('#homeBtn');await page.waitForTimeout(800);
    check('「ホームに戻る」でホームへ',await home());
    await page.goBack();await page.waitForTimeout(1200);
    check('ブラウザの「戻る」で編集画面へ戻る（アプリから出ない）',!(await home())&&(await page.evaluate(()=>document.querySelectorAll('#list-s .item').length))===2&&/^http/.test(page.url()),page.url());
    await page.goForward();await page.waitForTimeout(800);
    check('「進む」でホームへ戻る',await home());
    check('ページエラーが無い（ホーム履歴）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  if(!vid){console.log('  ffmpeg が無いため動画テストは省略');return}

  head('暗転の解除: 暗転前から止めていた動画は止めたまま（編集画面・本番モード）。暗転で止まった動画だけが再開する');
  {
    const {ctx,page,st}=await mk(base,[vid,H.FILES.png1],'暗転動画班');
    const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    // 暗転で止まった動画は、解除で再開
    await page.keyboard.press('b');await page.waitForTimeout(400);await page.keyboard.press('b');
    check('暗転→解除: 再生中だった動画は続きから再生される',await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:6000}).then(()=>true).catch(()=>false));
    // 利用者が止めた動画は、解除後も止めたまま
    await page.click('#vToggle');await page.waitForTimeout(500);
    const t1=(await pvV(page)).t;
    await page.keyboard.press('b');await page.waitForTimeout(500);await page.keyboard.press('b');
    await pop.waitForFunction(()=>!!document.querySelector('#layer video'),null,{timeout:10000}).catch(()=>{});await page.waitForTimeout(1200);
    const a=await pvV(page),o=await outV(pop);
    check('一時停止した動画は、暗転→解除のあとも止まったまま（プレビュー・出力画面とも・位置を保持）',a&&a.p&&Math.abs(a.t-t1)<0.6&&o&&o.p&&Math.abs(o.t-t1)<0.8,JSON.stringify({t1,a,o}));
    check('解除後のトグルは「▶ 再開」',(await tog(page,'vToggle'))==='再開|on');
    await page.click('#vToggle');
    check('「▶ 再開」で止めた位置から再生する',await page.waitForFunction(t=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>=t-0.3},t1,{timeout:6000}).then(()=>true).catch(()=>false));
    // 暗転中の動画スライダー: 音声と同じくシークでき、解除でその位置から再開する
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:8000});
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('暗転中も動画スライダーは有効（音声スライダーと同じ）',!(await page.evaluate(()=>document.getElementById('vSeek').disabled)));
    await page.evaluate(()=>{const sl=document.getElementById('vSeek');sl.value=700;sl.dispatchEvent(new Event('input',{bubbles:true}));sl.dispatchEvent(new Event('change',{bubbles:true}))});
    await page.waitForTimeout(300);
    check('暗転中にシークすると時間表示がその位置（約0:14）に変わり、暗転は維持される',/^0:1[3-5] \//.test(await H.text(page,'#vTime'))&&(await H.text(page,'#curName'))==='（暗転）',await H.text(page,'#vTime'));
    await page.keyboard.press('b');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>13},null,{timeout:8000}).catch(()=>{});
    await page.waitForTimeout(500);
    const sv1=await pvV(page),so1=await outV(pop);
    check('暗転を解除すると、シークした位置（約14秒）から再生が再開する（プレビュー・出力画面とも）',sv1&&!sv1.p&&sv1.t>13&&so1&&!so1.p&&so1.t>13,JSON.stringify({sv1,so1}));
    check('ページエラーが無い（暗転と動画）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('動画の再生終了後: トグルは押せない「❚❚ 一時停止」に一意に定まる（「最初から」で再生し直す）');
  {
    const v2=H.makeVideo('R2-VIDS',3,330);
    const {ctx,page,st}=await mk(base,[v2,aud],'動画終了班');
    const popE=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.ended},null,{timeout:15000});
    await page.waitForTimeout(600);
    let ok=true;const seen=[];
    for(let i=0;i<4;i++){const t=await tog(page,'vToggle');seen.push(t);ok=ok&&t==='一時停止|off';await page.waitForTimeout(250)}
    check('終了後、トグルは常に押せない「❚❚ 一時停止」（本番モード）',ok,seen.join(','));
    await page.keyboard.press('b');await page.waitForTimeout(500);await page.keyboard.press('b');
    let ok2=true;const seen2=[];
    for(let i=0;i<6;i++){const x=await tog(page,'vToggle');seen2.push(x);ok2=ok2&&x==='一時停止|off';await page.waitForTimeout(300)}
    check('終了した動画は、暗転→解除を挟んでも、常に押せない「❚❚ 一時停止」のまま',ok2,seen2.join(','));
    // 終わった動画 + 音声再生中に、Bキー・暗転ボタンで暗転→解除しても、終わった動画は一切触られない（0:00から再生し直されない）
    await page.keyboard.press('Enter');await page.waitForTimeout(800);
    for(const how of ['キー','ボタン']){
      if(how==='キー')await page.keyboard.press('b');else await page.click('#black');
      await page.waitForTimeout(500);
      if(how==='キー')await page.keyboard.press('b');else await page.click('#black');
      await page.waitForTimeout(1800);
      const pe=await pvV(page),oe=await outV(popE);
      check('終わった動画 + 音声再生中に暗転（'+how+'）→解除しても、動画は終了のまま（0:00から再生し直されない）。押せない「一時停止」',pe&&pe.t>=2.5&&(pe.p||pe.e)&&(!oe||oe.t>=2.5)&&(await tog(page,'vToggle'))==='一時停止|off',JSON.stringify({pe,oe,tg:await tog(page,'vToggle')}));
    }
    check('終わった動画の再生位置スライダーも押せない（トグルと同じ）。位置も変わらない',await page.evaluate(()=>document.getElementById('vSeek').disabled)&&(await pvV(page)).e===true);
    await page.waitForTimeout(800);
    check('スライダーが押せない状態は、時間が経っても保たれ、動画は再生し直されない',await page.evaluate(()=>document.getElementById('vSeek').disabled)&&(await pvV(page)).p);
    // 「終了（暗転中）」へ入っても、終わった動画のトグルは変わらない。途中で止めた動画は押せて位置も保持される
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(600);
    let ok3=true;const seen3=[];
    for(let i=0;i<5;i++){const x=await tog(page,'vToggle');seen3.push(x);ok3=ok3&&x==='一時停止|off';await page.waitForTimeout(300)}
    check('終わった動画は、「終了（暗転中）」へ入っても押せない「一時停止」のまま（再生し直しは「最初から」だけ）',ok3&&(await H.text(page,'#curName'))==='（暗転）',seen3.join(',')+' cur='+await H.text(page,'#curName'));
    await page.keyboard.press('ArrowLeft');await page.waitForTimeout(500);
    check('「最初から」は押せて、0秒から再生し直せる',!(await page.evaluate(()=>document.getElementById('vRestart').disabled))&&await (async()=>{await page.click('#vRestart');return page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime<1.5},null,{timeout:5000}).then(()=>true).catch(()=>false)})());
    check('ページエラーが無い（動画終了）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('「終了（暗転中）」: 次へ・動画の操作は何も起きない。前へで戻ると、途中で止めた動画は止めた位置のまま');
  {
    const {ctx,page,st}=await mk(base,[vid],'途中止め終了班');
    await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    await page.click('#vToggle');await page.waitForTimeout(500);
    const t1=(await pvV(page)).t;
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(600);
    {const sv=await page.evaluate(()=>({d:document.getElementById('vSeek').disabled,tm:document.getElementById('vTime').textContent}));
    await page.evaluate(()=>{const sl=document.getElementById('vSeek');if(!sl.disabled){sl.value=250;sl.dispatchEvent(new Event('input',{bubbles:true}))}});await page.waitForTimeout(300);
    const sv2=await page.evaluate(()=>({d:document.getElementById('vSeek').disabled,tm:document.getElementById('vTime').textContent}));
    check('「終了（暗転中）」では、動画スライダーも押せない（位置も変わらない）。通常の暗転中は有効のまま',sv.d&&sv2.d&&sv.tm===sv2.tm,JSON.stringify({sv,sv2}));}
    check('「終了（暗転中）」では、動画のトグル・「最初から」は押せない（今の画面キューが無い）',(await tog(page,'vToggle'))==='一時停止|off'&&await page.evaluate(()=>document.getElementById('vRestart').disabled),await tog(page,'vToggle'));
    await page.click('#vToggle',{force:true,timeout:2000}).catch(()=>{});await page.waitForTimeout(500);
    check('押そうとしても何も起きず、「終了（暗転中）」のまま（動画は再生し直されない）',(await H.text(page,'#curName'))==='（暗転）'&&!(await pvV(page)),await H.text(page,'#curName'));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(500);
    check('「終了（暗転中）」で「次へ」（→キー）を押しても、何も起きず終了のまま。「次へ」ボタンも押せない',(await H.text(page,'#curName'))==='（暗転）'&&await page.evaluate(()=>document.getElementById('go').disabled));
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(()=>!!document.querySelector('#pvLayer video'),null,{timeout:8000}).catch(()=>{});await page.waitForTimeout(1200);
    const a=await pvV(page);
    check('「前へ」で最後のキューへ戻ると、途中で止めた動画は止めた位置（約'+t1.toFixed(1)+'秒）で止まったまま（位置保持）',a&&a.p&&Math.abs(a.t-t1)<0.8,JSON.stringify({t1,a}));
    await ctx.close();
  }

  head('終了した動画: 出力画面を再読み込みしても、最終フレームのまま（0:00に戻らない）。何度繰り返しても同じ');
  {
    const v4=H.makeVideo('R2-VIDE',3,330);
    const {ctx,page,st}=await mk(base,[v4],'終了再読込班');
    const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.ended},null,{timeout:15000});await page.waitForTimeout(500);
    let okAll=true;const seen=[];
    for(let i=0;i<4;i++){
      await pop.reload();await pop.waitForFunction(()=>!!document.querySelector('#layer video'),null,{timeout:15000}).catch(()=>{});await pop.waitForTimeout(1500);
      const o=await outV(pop);seen.push(o?o.t.toFixed(2):'none');okAll=okAll&&o&&o.p&&o.t>=2.5;
    }
    check('出力画面を4回再読み込みしても、終了した動画は最終フレームのまま止まる（0:00に戻らない）',okAll,seen.join(','));
    check('操作側は終了のまま',(await tog(page,'vToggle'))==='一時停止|off');
    await ctx.close();
  }

  head('終了した動画: 出力画面を新しく開く・2つ開く場合も、最終フレームで一致する');
  {
    const v5=H.makeVideo('R2-VIDN',3,330);
    const {ctx,page,st}=await mk(base,[v5],'終了新規班');
    const pop0=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.ended},null,{timeout:15000});await page.waitForTimeout(500);
    const seen=[];let okAll=true;
    for(let r=0;r<2;r++){
      const a=await H.openOutput(ctx,page);const b=await H.openOutput(ctx,page);
      for(const p of [a,b])await p.waitForFunction(()=>!!document.querySelector('#layer video'),null,{timeout:15000}).catch(()=>{});
      await page.waitForTimeout(2500);
      for(const p of [a,b]){const o=await outV(p);seen.push(o?o.t.toFixed(2):'none');okAll=okAll&&o&&o.p&&o.t>=2.5}
      await a.close();await b.close();await page.waitForTimeout(800);
    }
    check('終了した動画の状態で出力画面を2つ同時に新しく開いても（2回）、どちらも最終フレームで止まる（食い違わない）',okAll,seen.join(','));
    await ctx.close();
  }

  head('出力画面を開く・再読み込み: コントロール側の動画の停止状態と位置を引き継ぐ');
  {
    const {ctx,page,st}=await mk(base,[vid,H.FILES.png1],'出力引継班');
    const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>3},null,{timeout:15000});
    await page.click('#vToggle');await page.waitForTimeout(500);
    const t1=(await pvV(page)).t;
    await pop.reload();await pop.waitForFunction(()=>!!document.querySelector('#layer video'),null,{timeout:15000});await pop.waitForTimeout(1500);
    const o=await outV(pop);
    check('出力画面を再読み込みしても、止まっている動画は止まったまま・位置も保持',o&&o.p&&o.t>1&&Math.abs(o.t-t1)<1,JSON.stringify({t1,o}));
    const pop2=await H.openOutput(ctx,page);await pop2.waitForFunction(()=>!!document.querySelector('#layer video'),null,{timeout:15000}).catch(()=>{});await pop2.waitForTimeout(1500);
    const o2=await outV(pop2);
    check('新しく開いた出力画面も、止まったまま・位置を保持',o2&&o2.p&&o2.t>1&&Math.abs(o2.t-t1)<1,JSON.stringify({t1,o2}));
    check('ページエラーが無い（出力画面の引き継ぎ）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('ステージ表示: 閉じても音声の再生／停止状態・位置が保たれる。動画は開いた時点のコントロールに同期する。クリックはマウスなら左＝次へ');
  {
    const {ctx,page,st}=await mk(base,[aud,vid],'ステージ班');
    await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)').catch(()=>{});
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    await page.click('#vToggle');await page.waitForTimeout(400);
    const tp=(await pvV(page)).t;
    await page.click('#stageBtn');await page.waitForTimeout(1200);
    const sv=await page.evaluate(()=>{const v=document.querySelector('#stLayer video');return v?{p:v.paused,t:v.currentTime}:null});
    check('ステージ表示を開くと、停止中の動画は止まったまま・コントロールの位置に同期する',sv&&sv.p&&Math.abs(sv.t-tp)<1,JSON.stringify({tp,sv}));
    check('ステージの音声ボタン（■）は、何も再生していない間は押せない',await page.evaluate(()=>document.getElementById('stS').disabled));
    await page.keyboard.press('Enter');await page.waitForTimeout(2500);
    check('音声を再生すると、ステージの ■ は押せる',!(await page.evaluate(()=>document.getElementById('stS').disabled)));
    await page.evaluate(()=>document.getElementById('stX').click());await page.waitForTimeout(1500);
    check('再生中にステージ表示を閉じても、音声は鳴り続ける（再生中表示・トグル一時停止・押せる）',/（再生中）/.test(await lbl(page))&&(await tog(page,'aToggle'))==='一時停止|on',await lbl(page));
    await page.keyboard.press('s');await page.waitForTimeout(400);
    check('閉じたあと、Sで止められる（一時停止中・トグル再開）',/一時停止中/.test(await lbl(page))&&(await tog(page,'aToggle'))==='再開|on');
    await page.click('#stageBtn');await page.waitForTimeout(600);
    {const x=await page.evaluate(()=>({t:document.getElementById('stS').dataset.ic==='play'?'▶':'■',d:document.getElementById('stS').disabled}));check('停止中のステージ表示では ■ は ▶（再開）表示で押せる',x.t==='▶'&&!x.d,JSON.stringify(x))}
    await page.keyboard.press('Escape');await page.waitForTimeout(800);
    check('停止中にEscでステージ表示を閉じても、停止状態・トグル「▶ 再開」が保たれる（本番モードは終わらない）',!(await page.evaluate(()=>document.body.classList.contains('stage')))&&/一時停止中/.test(await lbl(page))&&(await tog(page,'aToggle'))==='再開|on');
    await page.keyboard.press('s');await page.waitForTimeout(800);
    check('閉じたあとのSで、止めた位置から再開する',/（再生中）/.test(await lbl(page)));
    // 閉じる→ジャンプ→最後の先へ
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.click('#stageBtn');await page.waitForTimeout(600);
    await page.evaluate(()=>document.getElementById('stX').click());await page.waitForTimeout(800);
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(500); // 最後の先（終了暗転）へ
    check('閉じる→最後の先へ送っても、音声は止まらない（再生中のまま）',/（再生中）/.test(await lbl(page))&&(await tog(page,'aToggle'))==='一時停止|on',await lbl(page));
    check('ページエラーが無い（ステージ表示）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'ステージクリック班');
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.click('#stageBtn');await page.waitForTimeout(600);
    const cur=()=>H.text(page,'#curName');
    const n0=await cur();
    await page.mouse.click(100,300);await page.waitForTimeout(400);
    check('ステージ表示: 画面の左半分をクリックすると「前へ」（1つ戻る）',(await cur())!==n0&&(await cur())!=='（暗転）',n0+'→'+await cur());
    await page.keyboard.press('Escape');await page.waitForTimeout(500);
    check('ステージ表示のEscは「閉じるだけ」（本番モードは続く・位置もリセットしない）',await page.evaluate(()=>document.body.classList.contains('live')&&!document.body.classList.contains('stage'))&&(await cur())!=='—');
    check('ページエラーが無い（ステージのクリック・Esc）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('本番モードでステージ表示を開き、暗転のオン・オフをしてEscで閉じても、音声の状態（再生中・位置・トグル・スライダー）は壊れない');
  {
    const {ctx,page,st}=await mk(base,[aud,H.FILES.png1],'ステージEsc班');
    await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.keyboard.press('Enter');await page.waitForTimeout(1500);
    await page.click('#stageBtn');await page.waitForTimeout(600);
    await page.keyboard.press('b');await page.waitForTimeout(400);await page.keyboard.press('b');await page.waitForTimeout(600);
    await page.keyboard.press('Escape');await page.waitForTimeout(1200);
    const sn=()=>page.evaluate(()=>({live:document.body.classList.contains('live'),stage:document.body.classList.contains('stage'),lbl:document.getElementById('aCurLbl').textContent,sl:document.getElementById('aSeek').disabled,tog:document.getElementById('aToggle').textContent.replace(/\s/g,''),td:document.getElementById('aToggle').disabled,t:document.getElementById('aTime').textContent}));
    const a=await sn();await page.waitForTimeout(1200);const b=await sn();
    check('Escで閉じると本番モードに戻り、音声は再生中のまま（表示・トグル一時停止・スライダー有効・時間が進む）',a.live&&!a.stage&&/（再生中）/.test(a.lbl)&&a.tog==='一時停止'&&!a.td&&!a.sl&&a.t!==b.t,JSON.stringify({a,b}));
    await page.keyboard.press('s');await page.waitForTimeout(500);
    const c=await sn();
    check('そのあとSで止められ（一時停止中・スライダー有効）、もう一度Sで再開できる',/一時停止中/.test(c.lbl)&&!c.sl&&c.tog==='再開');
    await page.keyboard.press('s');await page.waitForTimeout(500);
    check('Sで再開（再生中）',/（再生中）/.test((await sn()).lbl));
    // 暗転中（音声は暗転で一時停止）に閉じても、暗転による一時停止のまま引き継がれる
    await page.click('#stageBtn');await page.waitForTimeout(500);
    await page.keyboard.press('b');await page.waitForTimeout(500);
    await page.keyboard.press('Escape');await page.waitForTimeout(1000);
    const d=await sn();
    check('暗転中（音声は一時停止）にEscで閉じても、一時停止中の表示・再開・スライダー有効のまま',d.live&&/一時停止中/.test(d.lbl)&&d.tog==='再開'&&!d.td&&!d.sl,JSON.stringify(d));
    await page.keyboard.press('b');await page.waitForTimeout(800);
    check('暗転を解除すると、音声が続きから再生される',/（再生中）/.test((await sn()).lbl));
    check('ページエラーが無い（ステージEsc）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('ステージ表示の音声ボタンの有効／無効は、コントロールの音声トグルと常に同じ（未再生・終了後は無効）');
  {
    const short=H.makeAudio('R2-SHORT',2,500);
    const {ctx,page,st}=await mk(base,[short,H.FILES.png1],'ステージ音声終了班');
    await H.openOutput(ctx,page);await page.bringToFront();
    const both=()=>page.evaluate(()=>({t:document.getElementById('aToggle').disabled,s:document.getElementById('stS').disabled}));
    await page.click('#stageBtn');await page.waitForTimeout(500);
    let x=await both();
    check('未再生: ステージの音声ボタンも無効（トグルと同じ）',x.t&&x.s,JSON.stringify(x));
    await page.keyboard.press('Enter');await page.waitForTimeout(800);
    x=await both();check('再生中: 両方有効',!x.t&&!x.s,JSON.stringify(x));
    await page.waitForFunction(()=>!/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:10000});await page.waitForTimeout(400);
    x=await both();check('再生が終わると、ステージの音声ボタンも無効になる',x.t&&x.s,JSON.stringify(x));
    await page.evaluate(()=>document.getElementById('stX').click());await page.waitForTimeout(400);
    await page.click('#stageBtn');await page.waitForTimeout(500);
    x=await both();check('音声終了後にステージ表示を開いても、音声ボタンは無効（トグルと同じ）',x.t&&x.s,JSON.stringify(x));
    await page.keyboard.press('b');await page.waitForTimeout(300);
    x=await both();check('暗転中も同じ（無効）',x.t&&x.s,JSON.stringify(x));
    check('ページエラーが無い（ステージ音声ボタン）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('暗転中にステージ表示を開いた直後でも、ステージの▶は1回目から音声を止めた位置で再開する（暗転は維持。編集画面・本番モード）');
  for(const liveMode of [false,true]){
    const {ctx,page,st}=await mk(base,[aud,H.FILES.png1],'暗転後ステージ班'+(liveMode?'L':'E'));
    await H.openOutput(ctx,page);await page.bringToFront();
    if(liveMode)await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.keyboard.press('Enter');await page.waitForTimeout(2500);
    await page.keyboard.press('b');await page.waitForTimeout(500);
    const t0=await H.text(page,'#aTime');
    await page.click('#stageBtn');await page.waitForTimeout(600);
    await page.click('#stS');await page.waitForTimeout(2200);
    const x=await page.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,t:document.getElementById('aTime').textContent,cur:document.getElementById('curName').textContent,sl:document.getElementById('aSeek').disabled,b:document.getElementById('stS').dataset.ic}));
    const sec=t=>{const m=t.match(/^(\d+):(\d+)/);return +m[1]*60+ +m[2]};
    check((liveMode?'本番モード':'編集画面')+': 暗転中にステージを開いた直後の▶（1回目）で音声が再開し、止めた位置（'+t0+'）から進む。暗転は維持',/（再生中）/.test(x.lbl)&&x.cur==='（暗転）'&&sec(x.t)>=sec(t0)+1&&!x.sl&&x.b==='square',JSON.stringify({t0,x}));
    check('ページエラーが無い（暗転後のステージ▶）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('ステージの音声ボタン（♪・▶）の有効／無効は常にコントロール側と一致（音声キューが空・未選択・最後の音声の終了後）。何も表示していない状態でもステージの暗転ボタンが動く');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1],'音声空班');
    const m=()=>page.evaluate(()=>({goA:document.getElementById('goA').disabled,stA:document.getElementById('stA').disabled,tog:document.getElementById('aToggle').disabled,stS:document.getElementById('stS').disabled,stB:document.getElementById('stB').classList.contains('on'),blk:document.getElementById('black').textContent,bOn:document.getElementById('black').classList.contains('on')}));
    await page.click('#startBtn');
    await page.click('#stageBtn');await page.waitForTimeout(500);
    let x=await m();
    check('音声キューが空: ステージの♪・▶もコントロールと同じく無効',x.goA&&x.stA&&x.tog&&x.stS,JSON.stringify(x));
    check('何も表示していない状態: ステージの暗転ボタンは灰色（暗転ではない）',!x.stB&&!x.bOn,JSON.stringify(x));
    await page.evaluate(()=>document.getElementById('stB').click());await page.waitForTimeout(300);x=await m();
    check('ステージの暗転ボタンを押すと暗転に入る（ステージは赤・コントロールも「暗転中」）',x.stB&&x.bOn&&/暗転中/.test(x.blk),JSON.stringify(x));
    await page.evaluate(()=>document.getElementById('stB').click());await page.waitForTimeout(300);x=await m();
    check('もう一度押すと解除できる（灰色に戻る・表示も一致）',!x.stB&&!x.bOn,JSON.stringify(x));
    check('ページエラーが無い（音声空のステージ）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    const a1=H.makeAudio('R2-A1',1.5,500);
    const {ctx,page,st}=await mk(base,[a1,H.FILES.png1],'最後の音声班');
    await H.openOutput(ctx,page);await page.bringToFront();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>!/再生中/.test(document.getElementById('aCurLbl').textContent)&&/\/ 0:0[12]$/.test(document.getElementById('aTime').textContent),null,{timeout:10000});await page.waitForTimeout(500);
    await page.click('#stageBtn');await page.waitForTimeout(500);
    const x=await page.evaluate(()=>({goA:document.getElementById('goA').disabled,stA:document.getElementById('stA').disabled,tog:document.getElementById('aToggle').disabled,stS:document.getElementById('stS').disabled}));
    check('最後の音声が終わった後: ステージの♪も無効（コントロールの「次の音声」と同じ）、▶も無効',x.goA&&x.stA&&x.tog&&x.stS,JSON.stringify(x));
    await ctx.close();
  }

  head('フェード「1秒」でも、暗転で止めた動画は解除で止めた位置から再開する（再生中・一時停止中とも）');
  {
    const {ctx,page,st}=await mk(base,[vid,H.FILES.png1],'フェード1秒班');
    await page.selectOption('#fadeSel','1');await page.waitForTimeout(300);
    const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>3},null,{timeout:15000});
    await page.keyboard.press('b');await page.waitForTimeout(1500);
    const tHold=(await H.text(page,'#vTime')).match(/^(\d+):(\d+)/);const hold=+tHold[1]*60+ +tHold[2];
    await page.keyboard.press('b');await page.waitForTimeout(2500);
    const p1=await pvV(page),o1=await outV(pop);
    check('フェード1秒・再生中に暗転→解除: 止めた位置（約'+hold+'秒）から再生を続ける（0:00に戻らない）',p1&&!p1.p&&p1.t>=hold-0.5&&o1&&!o1.p&&o1.t>=hold-0.5,JSON.stringify({hold,p1,o1}));
    await page.click('#vToggle');await page.waitForTimeout(500);
    const tp=(await pvV(page)).t;
    await page.keyboard.press('b');await page.waitForTimeout(1500);await page.keyboard.press('b');await page.waitForTimeout(2500);
    const p2=await pvV(page),o2=await outV(pop);
    check('フェード1秒・一時停止中に暗転→解除: 止めた位置のまま止まっている',p2&&p2.p&&Math.abs(p2.t-tp)<0.5&&o2&&o2.p&&Math.abs(o2.t-tp)<0.8,JSON.stringify({tp,p2,o2}));
    check('ページエラーが無い（フェード1秒）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('編集画面（本番モードではない）でも、暗転前に止めた動画は解除後も止まったまま。ステージ表示を開いたあとも、停止中の動画は勝手に進まない');
  {
    const {ctx,page,st}=await mk(base,[vid,H.FILES.png1],'編集暗転班');
    await H.openOutput(ctx,page);await page.bringToFront();
    await page.keyboard.press('ArrowRight'); // 編集画面（スタートしない）で動画を表示
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    await page.click('#vToggle');await page.waitForTimeout(500);
    const t1=(await pvV(page)).t;
    await page.keyboard.press('b');await page.waitForTimeout(600);await page.keyboard.press('b');await page.waitForTimeout(1800);
    const a1=await pvV(page);
    check('編集画面: 動画を止めてBで暗転→B解除しても、動画は止まったまま（位置保持）',a1&&a1.p&&Math.abs(a1.t-t1)<0.6,JSON.stringify({t1,a1}));
    await page.click('#stageBtn');await page.waitForTimeout(700);
    const s1=await page.evaluate(()=>{const v=document.querySelector('#stLayer video');return v?{p:v.paused,t:v.currentTime}:null});
    await page.waitForTimeout(2500);
    const s2=await page.evaluate(()=>{const v=document.querySelector('#stLayer video');return v?{p:v.paused,t:v.currentTime}:null});
    check('ステージ表示を開いても、停止中の動画は止まったまま・位置もコントロールと同じ（勝手に0:00から再生しない）',s1&&s2&&s1.p&&s2.p&&Math.abs(s1.t-t1)<0.8&&Math.abs(s2.t-s1.t)<0.1,JSON.stringify({t1,s1,s2}));
    await page.evaluate(()=>document.getElementById('stX').click());await page.waitForTimeout(500);
    const a2=await pvV(page);
    check('ステージ表示を閉じたあとも、コントロール側は止めた位置のまま',a2&&a2.p&&Math.abs(a2.t-t1)<0.8,JSON.stringify({t1,a2}));
    await ctx.close();
  }

  head('ステージ表示を先に開いて♪で再生→ステージで暗転→ステージの▶: 編集画面・本番モードとも1回目から再開する。暗転ボタンの色が暗転状態と一致');
  for(const liveMode of [false,true]){
    const {ctx,page,st}=await mk(base,[aud,H.FILES.png1],'先にステージ班'+(liveMode?'L':'E'));
    await H.openOutput(ctx,page);await page.bringToFront();
    if(liveMode)await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.click('#stageBtn');await page.waitForTimeout(500);
    await page.evaluate(()=>document.getElementById('stA').click());await page.waitForTimeout(1800);
    await page.evaluate(()=>document.getElementById('stB').click());await page.waitForTimeout(600);
    const mid=await H.text(page,'#aTime');
    check((liveMode?'本番モード':'編集画面')+': ステージの暗転で音声が一時停止',/一時停止中/.test(await lbl(page)));
    const col=()=>page.evaluate(()=>{const c=getComputedStyle(document.getElementById('black')).backgroundColor.match(/\d+/g).map(Number);return {red:c[0]-Math.max(c[1],c[2])>=24,on:document.getElementById('black').classList.contains('on')}});
    let c1=await col();
    check('暗転中: コントロールの暗転ボタンは赤',c1.red&&c1.on,JSON.stringify(c1));
    await page.evaluate(()=>document.getElementById('stS').click());await page.waitForTimeout(2200);
    const x=await page.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,t:document.getElementById('aTime').textContent,cur:document.getElementById('curName').textContent}));
    const sec=t=>{const m=t.match(/^(\d+):(\d+)/);return +m[1]*60+ +m[2]};
    check((liveMode?'本番モード':'編集画面')+': 暗転中のステージ▶は1回目から再開し、止めた位置（'+mid+'）から進む。暗転は維持',/（再生中）/.test(x.lbl)&&x.cur==='（暗転）'&&sec(x.t)>=sec(mid)+1,JSON.stringify({mid,x}));
    await page.evaluate(()=>document.getElementById('stB').click());await page.waitForTimeout(500);
    c1=await col();check('暗転を解除すると、暗転ボタンは灰色に戻る',!c1.red&&!c1.on,JSON.stringify(c1));
    check('ページエラーが無い（先にステージ）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    // ジャンプで暗転を解除しても、暗転ボタンの色が追随する
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'ジャンプ色班');
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    const col=()=>page.evaluate(()=>{const c=getComputedStyle(document.getElementById('black')).backgroundColor.match(/\d+/g).map(Number);return {red:c[0]-Math.max(c[1],c[2])>=24,on:document.getElementById('black').classList.contains('on'),t:document.getElementById('black').textContent}});
    await page.keyboard.press('b');await page.waitForTimeout(300);
    let c=await col();check('暗転中は赤',c.red&&c.on,JSON.stringify(c));
    await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(1)');await page.waitForTimeout(500);
    c=await col();check('暗転中のジャンプでは暗転は維持される（赤のまま）',c.red&&c.on&&/暗転中/.test(c.t),JSON.stringify(c));
    await page.keyboard.press('b');await page.waitForTimeout(300);c=await col();check('Bで解除すると灰色に戻る',!c.red&&!c.on&&c.t==='暗転 (B)',JSON.stringify(c));
    await page.keyboard.press('b');await page.waitForTimeout(300);c=await col();check('もう一度暗転すると赤',c.red&&c.on);
    await page.keyboard.press('b');await page.waitForTimeout(300);c=await col();check('解除すると灰色',!c.red&&!c.on);
    await ctx.close();
  }

  head('暗転中（Bで暗転）に最後のキューで「次へ」: 暗転を保ったまま「終了（暗転中）」へ移る（暗転なしの場合と同じ）');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'暗転末尾班');
    await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(200);
    await page.keyboard.press('b');await page.waitForTimeout(300);
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300); // 暗転のまま2番目（最後）へ
    check('暗転中の「次へ」で最後のキューへ進む（暗転は維持）',(await H.text(page,'#curName'))==='（暗転）'&&(await H.text(page,'#nextName'))==='（なし）'&&(await H.text(page,'#prevName'))===H.M.pngName,await H.text(page,'#prevName'));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    check('もう一度「次へ」で「終了（暗転中）」へ移る（「次へ」は押せなくなる・暗転は維持）',/終了（暗転中）/.test(await H.text(page,'#black'))&&await page.evaluate(()=>document.getElementById('go').disabled),await H.text(page,'#black'));
    await page.keyboard.press('ArrowLeft');await page.waitForTimeout(400);
    check('暗転経由の終了状態は、「前へ」で終了だけが解け、暗転は残る（暗転の解除はB）',(await H.text(page,'#curName'))==='（暗転）'&&/暗転中/.test(await H.text(page,'#black')));
    await page.keyboard.press('b');await page.waitForTimeout(400);
    check('Bで解除すると最後のキューが映る',(await H.text(page,'#curName'))==='PLAINPNG-two');
    await ctx.close();
  }

  head('ステージ表示のタップ・クリック: 左半分＝前へ（1つだけ戻る。1番目では開始前へ）、右半分＝次へ（1つだけ進む）');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2,H.FILES.png1],'タップ班');
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    await page.click('#stageBtn');await page.waitForTimeout(600);
    const W=await page.evaluate(()=>innerWidth),Hh=await page.evaluate(()=>innerHeight);
    const cur=()=>H.text(page,'#curName');
    await page.mouse.click(60,Hh/2);await page.waitForTimeout(500);
    check('左タップ（2番目から）: 1つ戻って1番目になる（終了（暗転中）にならない）',(await cur())===H.M.pngName,await cur());
    await page.mouse.click(60,Hh/2);await page.waitForTimeout(500);
    check('1番目で左タップ: 開始前へ戻る（コントロールの「前へ」と同じ。2番目へは進まない）',(await cur())==='—',await cur());
    await page.mouse.click(W-60,Hh/2);await page.waitForTimeout(500);
    check('右タップ: 1つだけ進んで1番目',(await cur())===H.M.pngName,await cur());
    await page.mouse.click(W-60,Hh/2);await page.waitForTimeout(500);
    check('もう一度右タップ: 2番目へ1つだけ進む（終了にならない）',(await cur())==='PLAINPNG-two',await cur());
    await page.mouse.click(W-60,Hh/2);await page.waitForTimeout(500);await page.mouse.click(W-60,Hh/2);await page.waitForTimeout(500);
    check('最後のキューの先で右タップしても、終了（暗転中）のまま（何も起きない）',(await cur())==='（暗転）');
    check('ページエラーが無い（ステージのタップ）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('終了（暗転中）にステージ表示を開いて矢印で動かしたあとのBキーも、閉じているときと同じ動作（解除／暗転）。音声は暗転解除では止まらない');
  for(const liveMode of [false,true]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2,aud],'ステージ終了B班'+(liveMode?'L':'E'));
    await H.openOutput(ctx,page);await page.bringToFront();if(liveMode)await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    await page.keyboard.press('Enter');await page.waitForTimeout(1500);
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(400);
    await page.click('#stageBtn');await page.waitForTimeout(600);
    await page.keyboard.press('b');await page.waitForTimeout(700);
    check('終了（暗転中）でステージを開いてBを押すと、解除されて今のキューが映り、音声は再生を続ける',(await H.text(page,'#curName'))==='PLAINPNG-two'&&/（再生中）/.test(await lbl(page))&&!(await page.evaluate(()=>document.getElementById('black').classList.contains('on'))),await H.text(page,'#curName')+' '+await lbl(page));
    await page.keyboard.press('ArrowLeft');await page.waitForTimeout(400);await page.keyboard.press('ArrowRight');await page.waitForTimeout(400);await page.keyboard.press('ArrowRight');await page.waitForTimeout(400);
    check('ステージ内で矢印キーで終了（暗転中）へ戻したあと',(await H.text(page,'#curName'))==='（暗転）'&&/終了/.test(await H.text(page,'#black')));
    await page.keyboard.press('b');await page.waitForTimeout(700);
    check('そこでBを押すと、終了（暗転中）が解除される（新しく暗転に入らない）。音声は再生を続ける',(await H.text(page,'#curName'))==='PLAINPNG-two'&&/（再生中）/.test(await lbl(page)),await H.text(page,'#curName')+' '+await lbl(page));
    await ctx.close();
  }

  head('暗転中の最後のキューで「次へ」: 編集画面・本番モードの両方で、ボタン・→キーとも「終了（暗転中）」へ移る');
  for(const liveMode of [false,true])for(const via of ['key','button']){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'暗転末尾2'+(liveMode?'L':'E')+via);
    await H.openOutput(ctx,page);await page.bringToFront();
    if(liveMode)await page.click('#startBtn');
    const nxt=async()=>{if(via==='key')await page.keyboard.press('ArrowRight');else await page.click('#go');await page.waitForTimeout(350)};
    await nxt();await page.keyboard.press('b');await page.waitForTimeout(300);
    await nxt(); // 暗転のまま最後へ
    await nxt(); // 終了（暗転中）へ
    check((liveMode?'本番モード':'編集画面')+'・'+(via==='key'?'→キー':'「次へ」ボタン')+': 暗転中に最後のキューから「次へ」で「終了（暗転中）」へ移る',/終了（暗転中）/.test(await H.text(page,'#black'))&&(await H.text(page,'#curName'))==='（暗転）',await H.text(page,'#black'));
    await ctx.close();
  }

  head('暗転中のEnter・「次の音声」ボタンは、音声だけを進めて暗転は維持する（編集画面・本番モード）。ステージの暗転中のタップ・矢印も暗転を保ったまま動く');
  for(const liveMode of [false,true])for(const via of ['Enter','ボタン']){
    const a1=H.makeAudio('R2-N1',20,500),a2=H.makeAudio('R2-N2',20,600);
    const {ctx,page,st}=await mk(base,[a1,a2],'暗転次音声'+(liveMode?'L':'E')+via);
    await H.openOutput(ctx,page);await page.bringToFront();
    if(liveMode)await page.click('#startBtn');
    await page.keyboard.press('Enter');await page.waitForTimeout(1000);
    await page.keyboard.press('b');await page.waitForTimeout(400);
    const name0=await H.text(page,'#aCurName');
    if(via==='Enter')await page.keyboard.press('Enter');else await page.click('#goA');
    await page.waitForTimeout(900);
    const x=await page.evaluate(()=>({n:document.getElementById('aCurName').textContent,lbl:document.getElementById('aCurLbl').textContent,blk:document.getElementById('black').textContent,on:document.getElementById('black').classList.contains('on')}));
    check((liveMode?'本番モード':'編集画面')+'・'+via+': 暗転中に次の音声へ進み（再生中）、暗転は維持される',x.n!==name0&&/（再生中）/.test(x.lbl)&&x.on&&/暗転中/.test(x.blk),JSON.stringify({name0,x}));
    await ctx.close();
  }
  for(const [liveMode,nOut] of [[false,0],[true,0],[false,1],[true,1],[true,2]]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2,H.FILES.png1],'ステージ暗転移動班'+(liveMode?'L':'E')+nOut);
    for(let k=0;k<nOut;k++)await H.openOutput(ctx,page);await page.bringToFront();
    if(liveMode)await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    await page.click('#stageBtn');await page.waitForTimeout(600);
    const Hh=await page.evaluate(()=>innerHeight),W=await page.evaluate(()=>innerWidth);
    await page.keyboard.press('b');await page.waitForTimeout(300);
    const pv=()=>H.text(page,'#prevName');
    await page.mouse.click(60,Hh/2);await page.waitForTimeout(400);
    check((liveMode?'本番モード':'編集画面')+'・出力画面'+nOut+'つ・ステージの暗転中に左タップ: 1つ前へ戻り、暗転は維持される',(await H.text(page,'#curName'))==='（暗転）'&&(await pv())==='（なし）',await pv());
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);await page.keyboard.press('ArrowRight');await page.waitForTimeout(300); // 最後のキューへ
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(400);
    check((liveMode?'本番モード':'編集画面')+'・ステージの暗転中に最後のキューで→: 暗転を保ったまま「終了（暗転中）」へ移る',/終了（暗転中）/.test(await H.text(page,'#black'))&&(await H.text(page,'#curName'))==='（暗転）',await H.text(page,'#black'));
    await ctx.close();
  }

  head('音声が「再生中」なのに位置が進まない（実再生が止まった）とき、自動で再生をやり直す。ジャンプでの切り替えを繰り返しても進み続ける');
  {
    const long2=H.makeAudio('R2-LONG',40,500),short2=H.makeAudio('R2-SHORT2',2,600);
    const ctx=await H.launch(H.tmpProfile());
    await ctx.addInitScript(()=>{window.__els=[];const o=document.createElement;document.createElement=function(t){const e=o.apply(this,arguments);if(/^(video|audio)$/i.test(t))window.__els.push(e);return e};const A=window.Audio;window.Audio=function(){const a=new A(...arguments);window.__els.push(a);return a};window.Audio.prototype=A.prototype});
    const {page,st}=await H.boot(base,ctx);
    await H.newProject(page,st,'再生見張り班');await H.openProject(page,st,'再生見張り班');
    await H.addFiles(page,[long2,short2]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length>=2,null,{timeout:20000});
    const pop=await H.openOutput(ctx,page);await page.bringToFront();
    const sec=async()=>{const m=(await H.text(page,'#aTime')).match(/^(\d+):(\d+)/);return +m[1]*60+ +m[2]};
    for(let r=0;r<2;r++){
      await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');await page.waitForTimeout(800);
      await page.click('#list-a .item:nth-child(2) .ops button:nth-of-type(1)');
      await page.waitForFunction(()=>!/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:10000}).catch(()=>{});
    }
    await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');await page.waitForTimeout(2500);
    const t1=await sec();await page.waitForTimeout(2000);const t2=await sec();
    check('ジャンプを繰り返したあとも、再生中は時間が進む',/（再生中）/.test(await lbl(page))&&t2>t1,t1+'→'+t2);
    // 実再生だけを止める（表示は「再生中」のまま）→ 自動でやり直して進む
    await pop.evaluate(()=>{window.__els.filter(e=>e.tagName==='AUDIO').forEach(e=>{try{e.pause()}catch(x){}})});
    const t3=await sec();await page.waitForTimeout(8500);const t4=await sec();
    check('実際の再生が止まって位置が進まなくなっても（表示は再生中のまま）、数秒で自動的にやり直され、再び進む',/（再生中）/.test(await lbl(page))&&t4>t3+2,t3+'→'+t4);
    check('ページエラーが無い（再生見張り）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('暗転中にキューを移動して動画キューへ戻っても（キー・ボタン）、自分で止めた動画は止めた位置のまま。解除で再生し直されない');
  for(const [liveMode,via] of [[false,'キー'],[false,'ボタン'],[true,'キー']]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,vid],'暗転移動位置班'+(liveMode?'L':'E')+via);
    if(liveMode){await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn')}
    await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    await page.click('#vToggle');await page.waitForTimeout(500);
    const t1=(await pvV(page)).t;
    await page.keyboard.press('b');await page.waitForTimeout(400);
    const mv=async d=>{if(via==='キー')await page.keyboard.press(d>0?'ArrowRight':'ArrowLeft');else await page.click(d>0?'#go':'#prev');await page.waitForTimeout(400)};
    await mv(-1);await mv(1); // 前の画像へ → 動画へ戻る
    const mid=await page.evaluate(()=>({tm:document.getElementById('vTime').textContent,tg:document.getElementById('vToggle').textContent.replace(/\s/g,'')}));
    check((liveMode?'本番モード':'編集画面')+'・'+via+': 暗転中に前→次で動画キューへ戻っても、時間表示は止めた位置のまま（0:00に戻らない）',!/^0:00 \//.test(mid.tm)&&mid.tg==='再開',JSON.stringify(mid));
    await page.keyboard.press('b');
    await page.waitForFunction(()=>!!document.querySelector('#pvLayer video'),null,{timeout:8000}).catch(()=>{});await page.waitForTimeout(1200);
    const a=await pvV(page);
    check((liveMode?'本番モード':'編集画面')+'・'+via+': 暗転を解除しても、自分で止めた動画は止めた位置（約'+t1.toFixed(1)+'秒）で止まったまま',a&&a.p&&Math.abs(a.t-t1)<0.6,JSON.stringify({t1,a}));
    await ctx.close();
  }

  head('暗転中の「ここへジャンプ」: 暗転を保ったままキューだけ移動する（編集画面・本番モード）。移動先の動画は自動再生しない。複数回・別種のキューを挟んでも止めた動画の位置は保持される');
  for(const liveMode of [false,true]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,vid,H.FILES.png2,vid],'暗転ジャンプ班'+(liveMode?'L':'E'));
    if(liveMode){await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn')}
    await page.click('#list-s .item:nth-child(4) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    await page.click('#vToggle');await page.waitForTimeout(500);
    const t1=(await pvV(page)).t;
    await page.keyboard.press('b');await page.waitForTimeout(400);
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');await page.waitForTimeout(500);
    check((liveMode?'本番モード':'編集画面')+': 暗転中の「ここへジャンプ」でも、暗転は維持される（キューだけ移動）',(await H.text(page,'#curName'))==='（暗転）'&&/暗転中/.test(await H.text(page,'#black')),await H.text(page,'#black'));
    check('移動先（画像）の次の欄が2番目になっている（移動できている）',(await H.text(page,'#nextName'))==='R2-VID',await H.text(page,'#nextName'));
    await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(1)');await page.waitForTimeout(500);
    check('移動先が動画でも、暗転解除までは自動再生しない（プレビューに動画が無い）',!(await pvV(page))&&(await H.text(page,'#curName'))==='（暗転）');
    await page.click('#list-s .item:nth-child(4) .ops button:nth-of-type(1)');await page.waitForTimeout(500);
    const mid=await H.text(page,'#vTime');
    check('別のキューへジャンプ→4番目へ戻っても、止めた動画の位置は保持（0:00に戻らない）',!/^0:00 \//.test(mid),mid);
    await page.keyboard.press('b');
    await page.waitForFunction(()=>!!document.querySelector('#pvLayer video'),null,{timeout:8000}).catch(()=>{});await page.waitForTimeout(1200);
    const a=await pvV(page);
    check('暗転を解除すると、止めた動画は止めた位置（約'+t1.toFixed(1)+'秒）で止まったまま',a&&a.p&&Math.abs(a.t-t1)<0.8,JSON.stringify({t1,a}));
    await ctx.close();
  }
  {
    // 画像を挟んだ往復（前へ/次へボタン）
    const {ctx,page,st}=await mk(base,[H.FILES.png1,vid,vid],'往復班');
    await page.click('#list-s .item:nth-child(3) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    await page.click('#vToggle');await page.waitForTimeout(500);
    const t1=(await pvV(page)).t;
    await page.keyboard.press('b');await page.waitForTimeout(300);
    for(const id of ['#prev','#prev','#next_','#go','#go']){if(id==='#next_')continue;await page.click(id);await page.waitForTimeout(250)}
    await page.keyboard.press('b');
    await page.waitForFunction(()=>!!document.querySelector('#pvLayer video'),null,{timeout:8000}).catch(()=>{});await page.waitForTimeout(1200);
    const a=await pvV(page);
    check('動画→動画→画像と戻って（暗転中）、再び進んで元の動画キューへ戻り解除しても、止めた位置のまま',a&&a.p&&Math.abs(a.t-t1)<0.8,JSON.stringify({t1,a}));
    await ctx.close();
  }
  head('暗転中の前へ／次へは正確に1つずつ動く（2件・3件以上）。1番目からの前へは未表示状態へ戻り、解除後もそのまま。終了（暗転中）でのジャンプは終了状態を保つ');
  for(const n of [2,4]){
    const files=[H.FILES.png1,H.FILES.png2,{...H.FILES.png1,name:'IMG-3.png'},{...H.FILES.png2,name:'IMG-4.png'}].slice(0,n);
    const {ctx,page,st}=await mk(base,files,'暗転1つずつ班'+n);
    const names=await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input')].map(i=>i.value));
    await page.click('#startBtn');for(let i=0;i<n;i++){await page.keyboard.press('ArrowRight');await page.waitForTimeout(220)}
    await page.keyboard.press('b');await page.waitForTimeout(300);
    const pn=()=>page.evaluate(()=>({p:document.getElementById('prevName').textContent,n:document.getElementById('nextName').textContent,c:document.getElementById('curName').textContent}));
    let ok=true;const log=[];
    for(let k=n-1;k>=0;k--){
      const x=await pn();log.push(JSON.stringify(x));
      ok=ok&&x.c==='（暗転）'&&x.p===(k>0?names[k-1]:'（なし）')&&x.n===(k<n-1?names[k+1]:'（なし）');
      if(k>0){await page.click('#prev');await page.waitForTimeout(250)}
    }
    check(n+'件: 暗転中に「前へ」を押すたび、ちょうど1つずつ戻る（暗転は維持）',ok,log.join(' / '));
    // 1番目から前へ → 未表示状態
    await page.click('#prev');await page.waitForTimeout(250);
    let x=await pn();
    check(n+'件: 暗転中、1番目から「前へ」で未表示状態へ戻る（前＝（なし）、次＝1番目）',x.p==='（なし）'&&x.n===names[0],JSON.stringify(x));
    await page.keyboard.press('b');await page.waitForTimeout(400);
    x=await pn();const bt=await H.text(page,'#black');
    check(n+'件: 暗転を解除しても未表示状態のまま（暗転前のキューに戻らない）',x.c==='—'&&/まだ何も表示していません/.test(bt),JSON.stringify({x,bt}));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);x=await pn();
    check(n+'件: そこから「次へ」で1番目が表示される',x.c===names[0],JSON.stringify(x));
    // 暗転中の次へも1つずつ
    await page.keyboard.press('b');await page.waitForTimeout(250);
    let ok2=true;const log2=[];
    for(let k=0;k<n-1;k++){await page.click('#go');await page.waitForTimeout(250);const y=await pn();log2.push(JSON.stringify(y));ok2=ok2&&y.p===names[k]&&y.c==='（暗転）'}
    check(n+'件: 暗転中に「次へ」を押すたび、ちょうど1つずつ進む',ok2,log2.join(' / '));
    await ctx.close();
  }
  for(const [liveMode,withOut] of [[false,false],[true,false],[false,true]]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2,H.FILES.png1],'終了ジャンプ班'+(liveMode?'L':'E')+(withOut?'O':'N'));
    if(withOut){await H.openOutput(ctx,page);await page.bringToFront()}
    if(liveMode)await page.click('#startBtn');
    for(let i=0;i<4;i++){await page.keyboard.press('ArrowRight');await page.waitForTimeout(200)} // 終了（暗転中）
    check((liveMode?'本番モード':'編集画面')+(withOut?'・出力画面あり':'')+': 終了（暗転中）に入った',/終了（暗転中）/.test(await H.text(page,'#black')));
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');await page.waitForTimeout(500);
    check('終了（暗転中）で画面キューの「ここへジャンプ」を押しても、終了状態は保たれる（キューだけ移動）',/終了（暗転中）/.test(await H.text(page,'#black'))&&(await H.text(page,'#curName'))==='（暗転）'&&(await H.text(page,'#prevName'))===H.M.pngName,await H.text(page,'#prevName'));
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('Bで解除すると、ジャンプ先（1番目）が表示される',(await H.text(page,'#curName'))===H.M.pngName,await H.text(page,'#curName'));
    await ctx.close();
  }
  head('本番モードでも、音声スライダーのクリック・ドラッグはシークで、キューは動かない（暗転中も）');
  for(const dark of [false,true]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2,aud],'本番スライダー班'+dark);
    await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.keyboard.press('Enter');await page.waitForTimeout(1500);
    if(dark){await page.keyboard.press('b');await page.waitForTimeout(400)}
    const before=await H.text(page,'#prevName')+'|'+await H.text(page,'#nextName');
    const r=await page.evaluate(()=>{const b=document.getElementById('aSeek').getBoundingClientRect();return [b.left,b.top,b.width,b.height]});
    await page.mouse.click(r[0]+r[2]*0.7,r[1]+r[3]/2);await page.waitForTimeout(500);
    const sec=async()=>{const m=(await H.text(page,'#aTime')).match(/^(\d+):(\d+)/);return +m[1]*60+ +m[2]};
    const t1=await sec();
    await page.mouse.move(r[0]+r[2]*0.1,r[1]+r[3]/2);await page.mouse.down();await page.mouse.move(r[0]+r[2]*0.35,r[1]+r[3]/2,{steps:6});await page.mouse.up();await page.waitForTimeout(500);
    const t2=await sec();
    check('本番モード'+(dark?'・暗転中':'')+': 音声スライダーのクリックでシークできる（約70%）',t1>=35&&t1<=50,String(t1));
    check('本番モード'+(dark?'・暗転中':'')+': ドラッグでもシークできる（約35%）',t2>=15&&t2<=30,String(t2));
    check('スライダー操作でキューは動かない（前・次の表示が変わらない）',before===(await H.text(page,'#prevName')+'|'+await H.text(page,'#nextName')),before);
    await ctx.close();
  }

  head('出力画面の再読み込み: 再生中の音声は、いまの位置から続く（0:00や古い位置に戻らない）。直後の「次へ」でも巻き戻らない');
  {
    const long4=H.makeAudio('R2-LONG4',60,500);
    const {ctx,page,st}=await mk(base,[vid,H.FILES.png1,long4],'再読込音声班');
    const pop=await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    const sec=async()=>{const m=(await H.text(page,'#aTime')).match(/^(\d+):(\d+)/);return +m[1]*60+ +m[2]};
    let allOk=true;const seen=[];
    for(let r=0;r<4;r++){
      if(r!==1&&r!==3){await page.click('#list-a .item:nth-child(1) .ops button:nth-of-type(1)');await page.waitForTimeout(3500)} // r=1 は前回から途中で続けた条件（0:00から再生し直した直後ではない）
      else await page.waitForTimeout(500);
      await page.keyboard.press('ArrowLeft');await page.waitForTimeout(400);
      const before=await sec();
      await pop.reload();await pop.waitForTimeout(300);
      await page.waitForTimeout(3000);
      const afterReload=await sec();
      await page.keyboard.press('ArrowRight');await page.waitForTimeout(1200);
      const afterNext=await sec();
      seen.push(before+'→'+afterReload+'→'+afterNext);
      allOk=allOk&&afterReload>=before+2&&afterNext>=afterReload&&afterNext>=before+3;
    }
    check('「最初から」直後に前へ→出力再読み込み→次へ を3回繰り返しても、音声は位置が戻らず進み続ける',allOk,seen.join(' / '));
    check('ページエラーが無い（再読み込みと音声）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('暗転中にスライダーで動かした動画の位置: トグル「再開」でもB解除でも、その位置から再生する');
  for(const [via,withOut,live2,self,fadeV] of [['トグル',false,false,false],['B解除',false,false,false],['トグル',true,false,false],['B解除',true,false,false],['トグル',true,true,false],['B解除',true,true,false],['トグル',false,true,false],['トグル',false,false,true],['トグル',true,true,true],['B解除',false,false,true],['トグル',true,false,false,'1'],['トグル',true,true,false,'1'],['トグル',true,false,false,'0'],['トグル',true,true,false,'0'],['トグル',true,false,false,'0.5'],['トグル',true,true,false,'0.5'],['トグル',true,false,false,'0.2'],['トグル',true,true,false,'0.2']]){
    const {ctx,page,st}=await mk(base,[vid],'暗転スライダー再開班'+via+withOut+live2+self);
    if(fadeV){await page.selectOption('#fadeSel',fadeV);await page.waitForTimeout(300)} // フェード（なし・0.5秒・1秒）でも同じ
    const popS=withOut?await H.openOutput(ctx,page):null;if(withOut)await page.bringToFront();
    if(live2)await page.click('#startBtn');
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>1},null,{timeout:15000});
    if(self){await page.click('#vToggle');await page.waitForTimeout(400)} // 自分で止めた動画
    await page.keyboard.press('b');await page.waitForTimeout(500);
    await page.evaluate(()=>{const sl=document.getElementById('vSeek');sl.value=600;sl.dispatchEvent(new Event('input',{bubbles:true}));sl.dispatchEvent(new Event('change',{bubbles:true}))});
    await page.waitForTimeout(300);
    const tm=await H.text(page,'#vTime');
    if(via==='トグル'){await page.click('#vToggle');await page.waitForTimeout(300);check('暗転は維持される（トグル再開）',(await H.text(page,'#curName'))==='（暗転）')}
    else{await page.keyboard.press('b')}
    if(!(self&&via==='B解除'))await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:8000}).catch(()=>{});
    else await page.waitForTimeout(1200);
    await page.waitForTimeout(800);
    const a=await pvV(page);
    const stays=self&&via==='B解除'; // 自分で止めた動画は、B解除でも止まったまま（動かした位置で）
    check('暗転中に動かした位置（'+tm+'・約12秒）から再生される（'+via+(withOut?'・出力画面あり':'')+(live2?'・本番モード':'・編集画面')+(self?'・自分で止めた動画':'・暗転が止めた動画')+(fadeV?'・フェード'+(fadeV==='0'?'なし':fadeV+'秒'):'')+'）。0:00から再生し直されない',a&&(stays?a.p:!a.p)&&a.t>=11,JSON.stringify({tm,a}));
    if(withOut&&via==='B解除'){const o=await outV(popS);check('出力画面の動画も、動かした位置から再生される',o&&!o.p&&o.t>=11,JSON.stringify(o))}
    await ctx.close();
  }

  head('暗転中のシークは、後方（手前）への移動でも、トグル再開・B解除でその位置から再開する');
  for(const via of ['トグル','B解除']){
    const {ctx,page,st}=await mk(base,[vid],'暗転後方シーク班'+via);
    await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>6},null,{timeout:20000});
    await page.keyboard.press('b');await page.waitForTimeout(500);
    const stopT=(await H.text(page,'#vTime')).match(/^(\d+):(\d+)/);const stopSec=+stopT[1]*60+ +stopT[2];
    await page.evaluate(()=>{const sl=document.getElementById('vSeek');sl.value=100;sl.dispatchEvent(new Event('input',{bubbles:true}));sl.dispatchEvent(new Event('change',{bubbles:true}))}); // 約2秒（手前）
    await page.waitForTimeout(300);
    if(via==='トグル')await page.click('#vToggle');else await page.keyboard.press('b');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:8000}).catch(()=>{});
    await page.waitForTimeout(600);
    const a=await pvV(page);
    check('暗転で止めた位置（約'+stopSec+'秒）より手前（約2秒）へシークしたあと、'+via+'でシーク位置から再生する',a&&!a.p&&a.t>=1.5&&a.t<stopSec-2,JSON.stringify({stopSec,a}));
    await ctx.close();
  }

  head('暗転中に末尾までシークした動画は「終わった」状態（押せない「一時停止」）。再生し直しは「最初から」');
  {
    const {ctx,page,st}=await mk(base,[vid],'末尾シーク班');
    await page.click('#list-s .item:nth-child(1) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>1},null,{timeout:15000});
    await page.keyboard.press('b');await page.waitForTimeout(500);
    await page.evaluate(()=>{const sl=document.getElementById('vSeek');sl.value=1000;sl.dispatchEvent(new Event('input',{bubbles:true}));sl.dispatchEvent(new Event('change',{bubbles:true}))});
    await page.waitForTimeout(400);
    check('暗転中に末尾までシークすると、動画トグルは押せない「一時停止」（終わった状態）',(await tog(page,'vToggle'))==='一時停止|off',await tog(page,'vToggle'));
    await page.keyboard.press('b');await page.waitForTimeout(1500);
    const a=await pvV(page);
    check('暗転を解除しても、終わった動画は最終フレームのまま止まっている（再生し直されない）',a&&a.p&&a.t>=19.5,JSON.stringify(a));
    await ctx.close();
  }

  head('動画トグル「一時停止」: 押した直後に再生が続いていても止め直す（Sで音声を止めた直後の場面を含む）');
  {
    const {ctx,page,st}=await mk(base,[vid,aud],'一時停止確実班');
    await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');await page.waitForTimeout(1500);
    let okAll=true;const seen=[];
    for(let r=0;r<4;r++){
      await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>1},null,{timeout:15000});
      await page.keyboard.press('s');await page.click('#vToggle'); // 音声をSで止めた直後に動画の一時停止
      await page.waitForTimeout(700);
      const a=await pvV(page);await page.waitForTimeout(800);const b=await pvV(page);
      seen.push((a&&a.p)+'/'+(b&&b.p)+'@'+(b?b.t.toFixed(1):'-'));
      okAll=okAll&&a&&a.p&&b&&b.p&&Math.abs(b.t-a.t)<0.05&&(await tog(page,'vToggle'))==='再開|on';
      await page.click('#vToggle');await page.keyboard.press('s');await page.waitForTimeout(500);
    }
    check('Sで音声を止めた直後に動画トグルを押しても、動画は止まり、トグルは「再開」になる（4回繰り返し）',okAll,seen.join(' '));
    await ctx.close();
  }

  head('暗転（B）から入った「終了（暗転中）」は、「前へ」で戻っても元の暗転が残る。暗転を挟まず入った終了状態は、従来どおり戻ると画面が映る');
  for(const [liveMode,via] of [[false,'キー'],[false,'ボタン'],[true,'キー'],[true,'ボタン']]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'暗転経由終了班'+(liveMode?'L':'E')+via);
    await H.openOutput(ctx,page);await page.bringToFront();if(liveMode)await page.click('#startBtn');
    const nx=async()=>{if(via==='キー')await page.keyboard.press('ArrowRight');else await page.click('#go');await page.waitForTimeout(350)};
    const pv=async()=>{if(via==='キー')await page.keyboard.press('ArrowLeft');else await page.click('#prev');await page.waitForTimeout(400)};
    await nx();await nx(); // 2番目（最後）
    await page.keyboard.press('b');await page.waitForTimeout(300);
    await nx(); // 暗転のまま終了（暗転中）へ
    check((liveMode?'本番モード':'編集画面')+'・'+via+': 暗転から終了（暗転中）へ入った',/終了（暗転中）/.test(await H.text(page,'#black')));
    await pv();
    check('暗転経由の終了状態から「前へ」で戻っても、暗転は解除されない（終了状態だけが解ける）',(await H.text(page,'#curName'))==='（暗転）'&&/暗転中/.test(await H.text(page,'#black'))&&!/終了/.test(await H.text(page,'#black')),await H.text(page,'#black'));
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('Bで暗転を解除すると、最後のキューが映る',(await H.text(page,'#curName'))==='PLAINPNG-two',await H.text(page,'#curName'));
    // 暗転を挟まない通常の終了
    await nx(); // 終了（暗転中）
    check('通常経由: 終了（暗転中）に入った',/終了（暗転中）/.test(await H.text(page,'#black')));
    await pv();
    check('通常経由の終了状態は、「前へ」で戻ると画面が映る（従来どおり）',(await H.text(page,'#curName'))==='PLAINPNG-two'&&!/暗転中/.test(await H.text(page,'#black')),await H.text(page,'#curName'));
    await ctx.close();
  }

  head('ステージ表示でも、暗転経由の終了状態は←で戻っても暗転が残る');
  for(const liveMode of [false,true]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'ステージ暗転終了班'+(liveMode?'L':'E'));
    await H.openOutput(ctx,page);await page.bringToFront();if(liveMode)await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    await page.click('#stageBtn');await page.waitForTimeout(500);
    await page.keyboard.press('b');await page.waitForTimeout(300);
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300); // 終了（暗転中）へ
    check((liveMode?'本番モード':'編集画面')+'・ステージ: 暗転から終了（暗転中）へ入った',/終了（暗転中）/.test(await H.text(page,'#black')));
    await page.keyboard.press('ArrowLeft');await page.waitForTimeout(400);
    check('ステージ内の←で戻っても、暗転は残る（終了状態だけが解ける）',(await H.text(page,'#curName'))==='（暗転）'&&/暗転中/.test(await H.text(page,'#black'))&&!/終了/.test(await H.text(page,'#black')),await H.text(page,'#black'));
    await ctx.close();
  }

  head('フェード／プロジェクト選択を変更した直後も、フォーカスが残らず、矢印・B・Enterがショートカットとして働く（値が勝手に変わらない）');
  for(const liveMode of [false,true]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2,aud],'フェード直後班'+(liveMode?'L':'E'));
    await H.openOutput(ctx,page);await page.bringToFront();
    if(!liveMode){
      await page.selectOption('#fadeSel','0.2');await page.waitForTimeout(300);
      const f0=await page.evaluate(()=>document.getElementById('fadeSel').value);
      check('編集画面: フェードを変更した直後、セレクトにフォーカスが残らない',(await page.evaluate(()=>document.activeElement&&document.activeElement.id))!=='fadeSel');
      await page.keyboard.press('ArrowRight');await page.waitForTimeout(350);
      check('変更直後の→でキューが進む（フェード値は変わらない）',(await H.text(page,'#curName'))===H.M.pngName&&(await page.evaluate(()=>document.getElementById('fadeSel').value))===f0,await H.text(page,'#curName'));
      await page.keyboard.press('ArrowLeft');await page.waitForTimeout(350);
      check('←で戻る（フェード値は変わらない）',(await H.text(page,'#curName'))==='—'&&(await page.evaluate(()=>document.getElementById('fadeSel').value))===f0);
      await page.selectOption('#fadeSel','0.5');await page.waitForTimeout(200);
      await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
      await page.selectOption('#fadeSel','1');await page.waitForTimeout(200);
      await page.keyboard.press('b');await page.waitForTimeout(300);
      check('変更直後のBで暗転に入れる',/暗転中/.test(await H.text(page,'#black')));
      await page.keyboard.press('b');await page.waitForTimeout(300);
      await page.selectOption('#fadeSel','0.5');await page.waitForTimeout(200);
      await page.keyboard.press('Enter');await page.waitForTimeout(800);
      check('変更直後のEnterで次の音声が再生される（セレクトの選択肢は開かない）',/再生中/.test(await lbl(page)),await lbl(page));
    }else{
      await page.click('#startBtn');
      await page.focus('#fadeSel');
      const f0=await page.evaluate(()=>document.getElementById('fadeSel').value);
      await page.keyboard.press('ArrowDown');await page.waitForTimeout(200);
      check('本番モード: フェード値は矢印キーでも変わらない（ロック）',(await page.evaluate(()=>document.getElementById('fadeSel').value))===f0);
    }
    await ctx.close();
  }

  head('プロジェクト／フェードのセレクトを開いてEscで閉じた（変更なし）あとも、フォーカスが残らず、B・矢印がショートカットとして働く。プロジェクトは切り替わらない');
  for(const which of ['#projSel','#fadeSel']){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'セレクトEsc班'+which);
    const val0=await page.evaluate(w=>document.querySelector(w).value,which);
    await page.click(which);await page.waitForTimeout(200);
    await page.keyboard.press('Escape');await page.waitForTimeout(300);
    check(which+': 開いてEscで閉じたあと、セレクトにフォーカスが残らない',(await page.evaluate(()=>document.activeElement&&document.activeElement.tagName))!=='SELECT');
    await page.keyboard.press('b');await page.waitForTimeout(300);
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    const x=await page.evaluate(w=>({cur:document.getElementById('curName').textContent,v:document.querySelector(w).value}),which);
    check(which+': Escで閉じたあと、Bで暗転に入り、→でキューが進める（選択値は変わらない）',x.v===val0&&x.cur==='（暗転）',JSON.stringify(x));
    await ctx.close();
  }

  head('開始前（未表示）の境界でも暗転は壊れない: 未表示で暗転→次へで1番目へ（暗転維持・動画は自動再生しない）／1番目で暗転→前へで未表示へ（暗転維持）');
  for(const route of ['編集','本番','ステージ'])for(const via of ['キー','ボタン']){
    if(route==='ステージ'&&via==='ボタン'){} // ステージではタップ（左・右）を使う
    const {ctx,page,st}=await mk(base,[vid,H.FILES.png1],'開始前境界班'+route+via);
    await H.openOutput(ctx,page);await page.bringToFront();
    if(route==='本番')await page.click('#startBtn');
    if(route==='ステージ'){await page.click('#stageBtn');await page.waitForTimeout(500)}
    const Hh=await page.evaluate(()=>innerHeight),W=await page.evaluate(()=>innerWidth);
    const nx=async()=>{if(route==='ステージ'&&via==='ボタン')await page.mouse.click(W-60,Hh/2);else if(via==='キー'||route==='ステージ')await page.keyboard.press('ArrowRight');else await page.click('#go');await page.waitForTimeout(400)};
    const pv=async()=>{if(route==='ステージ'&&via==='ボタン')await page.mouse.click(60,Hh/2);else if(via==='キー'||route==='ステージ')await page.keyboard.press('ArrowLeft');else await page.click('#prev');await page.waitForTimeout(400)};
    const st1=()=>page.evaluate(()=>({cur:document.getElementById('curName').textContent,pv:document.getElementById('prevName').textContent,nx:document.getElementById('nextName').textContent,blk:document.getElementById('black').textContent,on:document.getElementById('black').classList.contains('on'),vid:!!document.querySelector('#pvLayer video')}));
    const tag=route+'・'+via;
    // 症状A: 未表示で暗転 → 次へ
    await page.keyboard.press('b');await page.waitForTimeout(300);
    let x=await st1();check(tag+': 未表示で暗転に入る（暗転中・赤）',x.on&&/暗転中/.test(x.blk),JSON.stringify(x));
    await nx();x=await st1();
    check(tag+': 未表示から「次へ」で1番目へ進んでも、暗転は維持される（前＝（なし）・次＝2番目）',x.on&&/暗転中/.test(x.blk)&&x.cur==='（暗転）'&&x.pv==='（なし）'&&x.nx==='PLAINPNG-two'.replace('PLAINPNG-two',await page.evaluate(()=>document.querySelectorAll('#list-s .item input')[1].value)),JSON.stringify(x));
    check(tag+': 到着した動画は、暗転解除までは自動再生しない（プレビューに動画が無い）',!x.vid);
    await page.keyboard.press('b');await page.waitForTimeout(1200);
    const pvv=await pvV(page);
    check(tag+': Bで解除すると、1番目の動画が0から再生される',pvv&&!pvv.p&&pvv.t<2.5,JSON.stringify(pvv));
    // 症状B: 1番目で暗転 → 前へ で未表示へ
    await page.keyboard.press('b');await page.waitForTimeout(400);
    await pv();x=await st1();
    check(tag+': 1番目で暗転→「前へ」で未表示へ戻る（移動できる。暗転は維持。次＝1番目）',x.on&&/暗転中/.test(x.blk)&&x.cur==='（暗転）'&&x.pv==='（なし）'&&x.nx===await page.evaluate(()=>document.querySelectorAll('#list-s .item input')[0].value),JSON.stringify(x));
    await page.keyboard.press('b');await page.waitForTimeout(400);x=await st1();
    check(tag+': Bで解除すると未表示状態のまま（暗転は解け、何も表示していない）',!x.on||/まだ何も表示していません/.test(x.blk)&&x.cur==='—',JSON.stringify(x));
    await ctx.close();
  }

  head('暗転中に現在のキューへジャンプ→→で終了へ: 暗転フラグと終了状態の表示が一致する（編集画面・本番モード）');
  for(const liveMode of [false,true]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'現在ジャンプ終了班'+(liveMode?'L':'E'));
    await H.openOutput(ctx,page);await page.bringToFront();if(liveMode)await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);await page.keyboard.press('ArrowRight');await page.waitForTimeout(250);
    await page.keyboard.press('b');await page.waitForTimeout(300);
    await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(1)');await page.waitForTimeout(400); // 現在のキューへジャンプ
    check((liveMode?'本番モード':'編集画面')+': 暗転中に現在のキューへジャンプしても、暗転は解除されない',(await H.text(page,'#curName'))==='（暗転）'&&await page.evaluate(()=>document.getElementById('black').classList.contains('on')),await H.text(page,'#black'));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(400);
    const info=await page.evaluate(()=>({txt:document.getElementById('black').textContent,on:document.getElementById('black').classList.contains('on'),dark:document.getElementById('pvBox').classList.contains('dark'),cur:document.getElementById('curName').textContent}));
    check('→で終了（暗転中）へ: 暗転フラグ（赤・プレビューの暗転表示）と「終了（暗転中）」の表示が一致する',/終了（暗転中）/.test(info.txt)&&info.on&&info.dark&&info.cur==='（暗転）',JSON.stringify(info));
    await ctx.close();
  }

  head('暗転中にシークしてからキューを往復しても、シークした位置が保たれる（解除でその位置から再開）');
  for(const withOut of [false,true]){
    const {ctx,page,st}=await mk(base,[H.FILES.png1,vid],'シーク往復班'+withOut);
    if(withOut){await H.openOutput(ctx,page);await page.bringToFront()}
    await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>1.2},null,{timeout:15000});
    await page.keyboard.press('b');await page.waitForTimeout(500);
    await page.evaluate(()=>{const sl=document.getElementById('vSeek');sl.value=600;sl.dispatchEvent(new Event('input',{bubbles:true}));sl.dispatchEvent(new Event('change',{bubbles:true}))}); // 約12秒
    await page.waitForTimeout(300);
    const tm0=await H.text(page,'#vTime');
    await page.keyboard.press('ArrowLeft');await page.waitForTimeout(350);await page.keyboard.press('ArrowRight');await page.waitForTimeout(350);
    const tm1=await H.text(page,'#vTime');
    check('暗転中にシーク→前→次で戻っても、シークした位置の表示が保たれる（'+tm0+'）'+(withOut?'・出力画面あり':''),tm1===tm0&&!/^0:00 \//.test(tm1),tm0+' → '+tm1);
    await page.keyboard.press('b');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused},null,{timeout:8000}).catch(()=>{});await page.waitForTimeout(800);
    const a=await pvV(page);
    check('暗転を解除すると、シークした位置（約12秒）から再生する',a&&!a.p&&a.t>=11,JSON.stringify(a));
    await ctx.close();
  }

  head('暗転中にキューを移動して動画キューへ戻っても、動画の位置・状態は保たれる（暗転が止めた動画／自分で止めた動画／終わった動画 × 編集画面・本番モード・ステージ）');
  {
    const v6=H.makeVideo('R2-VID6',4,330);
    for(const route of ['編集','本番','ステージ'])for(const kind of ['暗転が止めた','自分で止めた','終わった']){
      const {ctx,page,st}=await mk(base,[H.FILES.png1,v6,H.FILES.png2],'暗転往復班'+route+kind);
      if(route==='本番'){await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn')}
      await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(1)');
      if(kind==='終わった'){await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.ended},null,{timeout:15000})}
      else{
        await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>1.2},null,{timeout:15000});
        if(kind==='自分で止めた'){await page.click('#vToggle');await page.waitForTimeout(400)}
      }
      const t1=(await pvV(page)).t;
      await page.keyboard.press('b');await page.waitForTimeout(500);
      if(route==='ステージ'){await page.click('#stageBtn');await page.waitForTimeout(500)}
      await page.keyboard.press('ArrowLeft');await page.waitForTimeout(350);
      await page.keyboard.press('ArrowRight');await page.waitForTimeout(350);
      const mid=await H.text(page,'#vTime');
      if(route==='ステージ'){await page.keyboard.press('Escape');await page.waitForTimeout(500)}
      check(route+'・'+kind+'動画: 暗転中に前→次で戻っても、時間表示は保たれる（0:00に戻らない）',!/^0:00 \//.test(mid),mid);
      await page.keyboard.press('b');
      await page.waitForFunction(()=>!!document.querySelector('#pvLayer video'),null,{timeout:8000}).catch(()=>{});await page.waitForTimeout(1500);
      const a=await pvV(page);
      if(kind==='暗転が止めた')check(route+'・暗転が止めた動画: 解除で止めた位置（約'+t1.toFixed(1)+'秒）から再開（0:00から再生し直されない）',a&&a.t>=t1-0.3,JSON.stringify({t1,a}));
      else if(kind==='自分で止めた')check(route+'・自分で止めた動画: 解除後も止まったまま（位置保持）',a&&a.p&&Math.abs(a.t-t1)<0.6,JSON.stringify({t1,a}));
      else check(route+'・終わった動画: 解除後も終わったまま（最終フレーム）',a&&a.p&&a.t>=3.5,JSON.stringify({t1,a}));
      await ctx.close();
    }
  }

  head('S: 音声が押した直前に自然終了していても、「終盤で止めた」として扱い、Sで再開できる');
  {
    const a3=H.makeAudio('R2-END',2,440);
    const {ctx,page,st}=await mk(base,[a3],'S終了直後班');
    await H.openOutput(ctx,page);await page.bringToFront();
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>!/再生中/.test(document.getElementById('aCurLbl').textContent)&&/\/ 0:0[12]$/.test(document.getElementById('aTime').textContent),null,{timeout:10000});
    await page.keyboard.press('s');await page.waitForTimeout(300);
    const x=await page.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,tog:document.getElementById('aToggle').textContent.replace(/\s/g,''),td:document.getElementById('aToggle').disabled,sl:document.getElementById('aSeek').disabled}));
    check('終了直後（約1.5秒以内）のSは「終盤で止めた」扱い: 一時停止中・トグル「再開」（押せる）・スライダー有効',/一時停止中/.test(x.lbl)&&x.tog==='再開'&&!x.td&&!x.sl,JSON.stringify(x));
    await page.keyboard.press('s');await page.waitForTimeout(150);
    check('もう一度Sで再開できる（再生中になる）',/（再生中）/.test(await lbl(page)),await lbl(page));
    await ctx.close();
  }

  head('暗転ボタンは、何も表示していない状態でも常に表示され、押せる（ステージと同じ）');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1],'暗転常時班');
    const vis=()=>page.evaluate(()=>{const b=document.getElementById('black');const r=b.getBoundingClientRect();return {t:b.textContent,v:r.width>0&&r.height>0,d:b.disabled}});
    let x=await vis();check('何も表示していない状態でも暗転ボタンが表示され、「暗転 (B)」の文字がある（押せる）',x.v&&!x.d&&/暗転 \(B\)/.test(x.t),JSON.stringify(x));
    await page.click('#black');await page.waitForTimeout(300);x=await vis();
    check('押すと「暗転中」になり、もう一度で戻る（ボタンは消えない）',x.v&&/暗転中/.test(x.t),JSON.stringify(x));
    await page.click('#black');await page.waitForTimeout(300);x=await vis();check('解除後もボタンは表示されている',x.v&&/暗転 \(B\)/.test(x.t),JSON.stringify(x));
    await ctx.close();
  }

  head('暗転で一時停止中の音声は、ステージ表示を開いて✕で閉じても、状態・位置・スライダー・トグルが壊れない（出力画面あり・なし）');
  for(const withOut of [true,false]){
    const {ctx,page,st}=await mk(base,[aud,H.FILES.png1],'暗転ステージ閉班'+(withOut?'O':'N'));
    if(withOut)await H.openOutput(ctx,page);
    await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.keyboard.press('Enter');await page.waitForTimeout(2500);
    await page.keyboard.press('b');await page.waitForTimeout(500);
    const sn=()=>page.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,t:document.getElementById('aTime').textContent,sl:document.getElementById('aSeek').disabled,tog:document.getElementById('aToggle').textContent.replace(/\s/g,''),td:document.getElementById('aToggle').disabled}));
    const before=await sn();
    await page.click('#stageBtn');await page.waitForTimeout(600);
    await page.evaluate(()=>document.getElementById('stX').click());await page.waitForTimeout(1200);
    const after=await sn();
    check((withOut?'出力画面あり':'出力画面なし')+': 暗転で一時停止中の音声は、ステージを開閉しても一時停止中のまま（表示・位置・トグル再開・スライダー有効）',/一時停止中/.test(after.lbl)&&after.t===before.t&&after.tog==='再開'&&!after.td&&!after.sl,JSON.stringify({before,after}));
    await page.keyboard.press('s');await page.waitForTimeout(2500);
    const r=await sn();
    check('そのあとSで止めた位置から再開する（再生中・時間が進む）',/（再生中）/.test(r.lbl)&&r.t!==before.t&&r.tog==='一時停止'&&!r.td,JSON.stringify(r));
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('暗転を解除しても音声は再生中のまま',/（再生中）/.test((await sn()).lbl));
    check('ページエラーが無い（暗転でステージを閉じる）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('本番モード: 暗転中にキューの↑↓・削除ボタンを押しても、完全に無反応（暗転・動画・音声の状態が変わらない）');
  {
    const v3=H.makeVideo('R2-VIDL',3,330);
    const {ctx,page,st}=await mk(base,[v3,H.FILES.png1,aud],'本番ロック班');
    await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&v.ended},null,{timeout:15000});
    await page.keyboard.press('Enter');await page.waitForTimeout(1200);
    await page.keyboard.press('b');await page.waitForTimeout(500);
    const sn=()=>page.evaluate(()=>({cur:document.getElementById('curName').textContent,pv:document.getElementById('prevName').textContent,nx:document.getElementById('nextName').textContent,lbl:document.getElementById('aCurLbl').textContent,names:[...document.querySelectorAll('#list-s .item input')].map(i=>i.value).join(','),n:document.querySelectorAll('#list-s .item').length,vt:document.getElementById('vToggle').textContent.replace(/\s/g,''),pv:!!document.querySelector('#pvLayer video')}));
    const b0=await sn();
    for(const sel of ['#list-s .item:nth-child(2) .ops button:nth-of-type(2)','#list-s .item:nth-child(1) .ops button:nth-of-type(3)','#list-s .item:nth-child(2) .ops button:nth-of-type(4)','#list-a .item:nth-child(1) .ops button:nth-of-type(2)','#list-a .item:nth-child(1) .ops button:nth-of-type(4)']){
      const r=await page.evaluate(s=>{const b=document.querySelector(s);if(!b)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]},sel);
      if(r){await page.mouse.click(r[0],r[1]);await page.waitForTimeout(400)}
    }
    const b1=await sn();
    check('本番モード・暗転中に↑↓・削除を押しても、暗転・音声（一時停止中）・動画・キューの並びが何も変わらない',JSON.stringify(b0)===JSON.stringify(b1)&&b1.cur==='（暗転）'&&/一時停止中/.test(b1.lbl),JSON.stringify({b0,b1}));
    check('ページエラーが無い（本番ロック）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('画面キューの並べ替え（↑↓）でも、暗転中の動画の位置・停止状態は保たれ、解除後も同じ位置から');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,vid],'並べ替え位置班');
    await H.openOutput(ctx,page);await page.bringToFront();
    await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(1)');
    await page.waitForFunction(()=>{const v=document.querySelector('#pvLayer video');return v&&!v.paused&&v.currentTime>2},null,{timeout:15000});
    await page.click('#vToggle');await page.waitForTimeout(500);
    const t1=(await pvV(page)).t;
    await page.keyboard.press('b');await page.waitForTimeout(500);
    const before=await page.evaluate(()=>({tm:document.getElementById('vTime').textContent,sv:+document.getElementById('vSeek').value,vt:document.getElementById('vToggle').textContent.replace(/\s/g,''),dis:document.getElementById('vToggle').disabled}));
    await page.click('#list-s .item:nth-child(2) .ops button:nth-of-type(2)');await page.waitForTimeout(800);
    const after=await page.evaluate(()=>({tm:document.getElementById('vTime').textContent,sv:+document.getElementById('vSeek').value,vt:document.getElementById('vToggle').textContent.replace(/\s/g,''),dis:document.getElementById('vToggle').disabled,first:document.querySelector('#list-s .item input').value}));
    check('暗転中に↑で並べ替えても、動画の時間表示・スライダー・トグルは変わらない（0:00に戻らない）',after.tm===before.tm&&after.sv===before.sv&&after.vt===before.vt&&after.dis===before.dis&&!/^0:00 \//.test(after.tm)&&/R2-VID/.test(after.first),JSON.stringify({before,after}));
    await page.keyboard.press('b');
    await page.waitForFunction(()=>!!document.querySelector('#pvLayer video'),null,{timeout:8000});await page.waitForTimeout(1000);
    const a=await pvV(page);
    check('暗転を解除すると、並べ替えがなかった場合と同じく止めた位置（約'+t1.toFixed(1)+'秒）で止まったまま',a&&a.p&&Math.abs(a.t-t1)<0.6,JSON.stringify({t1,a}));
    check('ページエラーが無い（並べ替えと暗転）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('ステージ表示の暗転ボタンの色は、実際の暗転状態（コントロールの暗転ボタン）と一致する');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2],'ステージ暗転色班');
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.click('#stageBtn');await page.waitForTimeout(500);
    const on=()=>page.evaluate(()=>({st:document.getElementById('stB').classList.contains('on'),ct:document.getElementById('black').classList.contains('on')}));
    let x=await on();check('キューを表示中: 暗転ボタンは赤くない（ステージ・コントロールとも）',!x.st&&!x.ct,JSON.stringify(x));
    await page.keyboard.press('b');await page.waitForTimeout(300);x=await on();check('暗転中: 赤（両方）',x.st&&x.ct,JSON.stringify(x));
    await page.keyboard.press('b');await page.waitForTimeout(300);
    await page.mouse.click(60,300,{button:'right'});await page.waitForTimeout(300); // 前へ（touchは不要）→ 開始前
    x=await on();check('「まだ何も表示していません」: ステージの暗転ボタンも赤くない（コントロールと一致）',!x.st&&!x.ct,JSON.stringify(x));
    await page.evaluate(()=>document.getElementById('stX').click());await page.waitForTimeout(300);
    await page.click('#stageBtn');await page.waitForTimeout(400);
    x=await on();check('その状態でステージ表示を開き直しても赤くない',!x.st&&!x.ct,JSON.stringify(x));
    check('ページエラーが無い（ステージ暗転色）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('ステージ表示中に←で戻っても、編集画面の前・今・次の表示（サムネイルを含む）がすべて正しい。空になっても自動で作り直す');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2,H.FILES.png1,H.FILES.png2],'ステージ戻る班');
    await page.click('#startBtn');for(let i=0;i<4;i++){await page.keyboard.press('ArrowRight');await page.waitForTimeout(250)}
    await page.click('#stageBtn');await page.waitForTimeout(500);
    const cards=()=>page.evaluate(()=>({prev:document.getElementById('prevName').textContent,next:document.getElementById('nextName').textContent,pth:document.getElementById('prevTh').firstChild?1:0,nth:document.getElementById('nextTh').firstChild?1:0}));
    await page.keyboard.press('ArrowLeft');await page.waitForTimeout(700);
    let c=await cards();check('ステージ表示中に←で戻ると、前の欄・次の欄の名前とサムネイルがそろっている',c.next!=='（なし）'&&c.prev!=='（なし）'&&c.nth===1&&c.pth===1,JSON.stringify(c));
    await page.evaluate(()=>{const b=document.getElementById('nextTh');b.innerHTML=''}); // 欄が空になっても
    await page.waitForTimeout(2500);
    c=await cards();check('次の欄が空になっても、自動で作り直される',c.nth===1,JSON.stringify(c));
    check('ページエラーが無い（ステージで戻る）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('音声の停止・再開は、どの経路（トグルボタン／Sキー／ステージの■▶）でも、状態ラベル・スライダー・トグルの表示が完全に同じ');
  {
    const {ctx,page,st}=await mk(base,[aud,H.FILES.png1],'停止経路班');
    await H.openOutput(ctx,page);await page.bringToFront();
    const snap=()=>page.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,sl:document.getElementById('aSeek').disabled,tog:document.getElementById('aToggle').textContent.replace(/\s/g,''),td:document.getElementById('aToggle').disabled,st:document.getElementById('stS').textContent}));
    await page.click('#stageBtn');await page.waitForTimeout(600);
    await page.keyboard.press('Enter');await page.waitForTimeout(2000);
    const play0=await snap();
    await page.evaluate(()=>document.getElementById('aToggle').click());await page.waitForTimeout(400);const viaBtn=await snap();
    await page.keyboard.press('s');await page.waitForTimeout(500);const playS=await snap();
    await page.keyboard.press('s');await page.waitForTimeout(400);const viaKey=await snap();
    await page.evaluate(()=>document.getElementById('stS').click());await page.waitForTimeout(500);const playSt=await snap();
    await page.evaluate(()=>document.getElementById('stS').click());await page.waitForTimeout(400);const viaStage=await snap();
    check('止めた後の表示が3経路で完全に同じ（一時停止中・スライダー有効・トグル再開／押せる）',JSON.stringify(viaBtn)===JSON.stringify(viaKey)&&JSON.stringify(viaKey)===JSON.stringify(viaStage)&&/一時停止中/.test(viaBtn.lbl)&&!viaBtn.sl&&viaBtn.tog==='再開'&&!viaBtn.td,JSON.stringify({viaBtn,viaKey,viaStage}));
    check('再開した後の表示も3経路で同じ（再生中・一時停止）',JSON.stringify(play0)===JSON.stringify(playS)&&JSON.stringify(playS)===JSON.stringify(playSt)&&/（再生中）/.test(play0.lbl)&&play0.tog==='一時停止',JSON.stringify({play0,playS,playSt}));
    // ステージ表示の中でSで止めた音声を、✕で閉じても凍結しない
    await page.evaluate(()=>document.getElementById('stS').click());await page.waitForTimeout(500);
    await page.keyboard.press('s');await page.waitForTimeout(400);const stopped=await snap();
    await page.evaluate(()=>document.getElementById('stX').click());await page.waitForTimeout(1000);
    const closed=await snap();
    check('ステージ内でSで止めた音声を✕で閉じても、一時停止中のまま（再開・スライダー有効・位置保持）',/一時停止中/.test(closed.lbl)&&closed.tog==='再開'&&!closed.td&&!closed.sl&&/一時停止中/.test(stopped.lbl),JSON.stringify({stopped,closed}));
    await page.keyboard.press('s');await page.waitForTimeout(700);
    check('閉じたあとのSで、止めた位置から再開する（再生中・一時停止）',/（再生中）/.test((await snap()).lbl)&&(await snap()).tog==='一時停止');
    check('ページエラーが無い（停止経路）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('「前へ」ボタン: 戻る先が無いときは押せない／暗転中の「前の画像・動画」は前のキューのまま');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,H.FILES.png2,H.FILES.png2],'前へ班');
    const dis=()=>page.evaluate(()=>document.getElementById('prev').disabled);
    check('何も表示していない初期状態では「前へ」は押せない',await dis());
    await page.click('#startBtn');
    check('本番開始直後（最初のキューの表示前）も「前へ」は押せない',await dis());
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    check('最初のキューを表示すると「前へ」は押せる（開始前へ戻れる）',!(await dis()));
    check('1件目の表示中は、「前の画像・動画」が「（表示なし）」（前へで戻る初期状態）と示される',(await H.text(page,'#prevName'))==='（表示なし）',await H.text(page,'#prevName'));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    const pn=await H.text(page,'#prevName');
    await page.keyboard.press('b');await page.waitForTimeout(400);
    check('暗転中も「前の画像・動画」は前のキューのまま（現在キューと同じにならない）',(await H.text(page,'#prevName'))===pn&&pn!==await H.text(page,'#curName')&&pn!=='（なし）',pn+' / '+await H.text(page,'#curName'));
    await page.keyboard.press('b');await page.waitForTimeout(300);
    await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');await page.waitForTimeout(300);
    check('「前へ」で戻り切ると、また押せなくなる',await dis());
    const {ctx:c2,page:p2}=await mk(base,[aud5],'前へ空班');
    check('画面キューが空のプロジェクトでも「前へ」は押せない',await p2.evaluate(()=>document.getElementById('prev').disabled));
    await c2.close();
    check('ページエラーが無い（前へ）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('暗転ボタン・Bキー: 音声だけのプロジェクトや「まだ何も表示していません」でも、音声を位置保持で一時停止／解除できる');
  {
    const {ctx,page,st}=await mk(base,[aud],'音声のみ班');
    await H.openOutput(ctx,page);await page.bringToFront();
    const bv=()=>page.evaluate(()=>{const b=document.getElementById('black');const r=b.getBoundingClientRect();return {t:b.textContent,vis:r.width>0&&r.height>0}});
    check('音声だけのプロジェクトでも、暗転ボタンが表示されている',(await bv()).vis,JSON.stringify(await bv()));
    await page.keyboard.press('Enter');await page.waitForTimeout(1500);
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('Bで音声が一時停止（表示も一時停止中・ボタンは暗転中）',/一時停止中/.test(await lbl(page))&&/暗転中/.test((await bv()).t),JSON.stringify({l:await lbl(page),b:await bv()}));
    await page.keyboard.press('b');await page.waitForTimeout(600);
    check('もう一度Bで続きから再生する',/（再生中）/.test(await lbl(page)));
    await page.click('#black');await page.waitForTimeout(500);
    check('暗転ボタンのクリックでも音声を一時停止できる',/一時停止中/.test(await lbl(page)));
    await page.click('#black');await page.waitForTimeout(500);
    check('暗転ボタンのクリックで解除して再開',/（再生中）/.test(await lbl(page)));
    check('ページエラーが無い（音声のみの暗転）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
  {
    const {ctx,page,st}=await mk(base,[aud,H.FILES.png1],'未表示班');
    await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('Enter');await page.waitForTimeout(1500);
    check('「まだ何も表示していません」でも暗転ボタンは表示されている',await page.evaluate(()=>{const r=document.getElementById('black').getBoundingClientRect();return r.width>0&&r.height>0}));
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('まだ何も表示していない状態で音声再生中にBを押すと、音声が一時停止する',/一時停止中/.test(await lbl(page)));
    await page.keyboard.press('b');await page.waitForTimeout(500);
    check('もう一度Bで再開する',/（再生中）/.test(await lbl(page)));
    await ctx.close();
  }

  head('終わった音声の再生位置スライダーは押せない（押しても再生が再開しない）');
  {
    const a2=H.makeAudio('R2-A2',2,500);
    const {ctx,page,st}=await mk(base,[a2],'音声終了スライダー班');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>!/再生中/.test(document.getElementById('aCurLbl').textContent)&&/\/ 0:0[12]$/.test(document.getElementById('aTime').textContent),null,{timeout:10000});await page.waitForTimeout(500);
    check('音声が終わると、スライダーは押せない',await page.evaluate(()=>document.getElementById('aSeek').disabled));
    check('終わった音声のトグルも押せない',(await tog(page,'aToggle'))==='一時停止|off');
    await ctx.close();
  }

  head('音声を終盤で止めても「停止中」として扱い、止めた位置から再開できる');
  {
    const {ctx,page,st}=await mk(base,[aud5],'終盤停止班');
    await page.keyboard.press('Enter');await page.waitForTimeout(1200);
    await page.evaluate(()=>{const s=document.getElementById('aSeek');s.value=980;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))});
    await page.keyboard.press('s');await page.waitForTimeout(400);
    check('終盤（約0.1秒前）でSで止めても、「一時停止中」・トグル「▶ 再開」（押せる）',/一時停止中/.test(await lbl(page))&&(await tog(page,'aToggle'))==='再開|on',await lbl(page));
    await page.click('#aToggle');await page.waitForTimeout(300);
    check('トグルで再開できる（再生中になる）',/（再生中）|今の音声$/.test(await lbl(page)));
    await ctx.close();
  }

  head('終盤（残り約0.1秒）でSで止めた直後に自然終了の通知が重なっても、「停止中」のまま再開できる');
  {
    const a5=H.makeAudio('R2-TAIL',5,440);
    const ctx=await H.launch(H.tmpProfile());
    await ctx.addInitScript(()=>{window.__els=[];const A=window.Audio;window.Audio=function(){const a=new A(...arguments);window.__els.push(a);return a};window.Audio.prototype=A.prototype});
    const {page,st}=await H.boot(base,ctx);
    await H.newProject(page,st,'終盤境界班');await H.openProject(page,st,'終盤境界班');
    await H.addFiles(page,[a5]);
    await page.waitForFunction(()=>document.querySelectorAll('#list-a .item').length>=1,null,{timeout:20000});
    const pop=await H.openOutput(ctx,page);await page.bringToFront();
    await page.keyboard.press('Enter');await page.waitForTimeout(1200);
    await page.evaluate(()=>{const s=document.getElementById('aSeek');s.value=973;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))});
    await page.keyboard.press('s');await page.waitForTimeout(150);
    await pop.evaluate(()=>{const a=window.__els.filter(e=>e.tagName==='AUDIO').pop();if(a&&a.onended)a.onended()}); // 自然終了の通知が重なった状況
    await page.waitForTimeout(500);
    const x=await page.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,tog:document.getElementById('aToggle').textContent.replace(/\s/g,''),td:document.getElementById('aToggle').disabled,sl:document.getElementById('aSeek').disabled}));
    check('終盤停止に終了通知が重なっても、一時停止中・トグル「再開」（押せる）・スライダー有効のまま',/一時停止中/.test(x.lbl)&&x.tog==='再開'&&!x.td&&!x.sl,JSON.stringify(x));
    await page.keyboard.press('s');await page.waitForTimeout(150);
    check('Sで再開できる（再生中になる。残りわずかなので、すぐ最後まで鳴って終わる）',/（再生中）/.test(await lbl(page)),await lbl(page));
    await ctx.close();
  }

  head('終了（暗転中）でも、終盤で止めた音声は「停止中」。Sキー・トグルで止めた位置から再開できる');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,aud5],'終了終盤班');
    await H.openOutput(ctx,page);await page.bringToFront();await page.click('#startBtn');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(500); // 終了（暗転中）
    check('終了（暗転中）に入った',(await H.text(page,'#curName'))==='（暗転）');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>/^0:0[34] /.test(document.getElementById('aTime').textContent),null,{timeout:10000});
    await page.waitForFunction(()=>/^0:04 /.test(document.getElementById('aTime').textContent),null,{timeout:10000}).catch(()=>{});
    await page.keyboard.press('s');await page.waitForTimeout(400);
    const x=await page.evaluate(()=>({lbl:document.getElementById('aCurLbl').textContent,t:document.getElementById('aTime').textContent,sl:document.getElementById('aSeek').disabled,tog:document.getElementById('aToggle').textContent.replace(/\s/g,''),td:document.getElementById('aToggle').disabled}));
    check('終盤でSで止めても、一時停止中・トグル「再開」（押せる）・スライダー有効',/一時停止中/.test(x.lbl)&&x.tog==='再開'&&!x.td&&!x.sl,JSON.stringify(x));
    await page.keyboard.press('s');await page.waitForTimeout(300);
    check('Sで止めた位置から再開できる（再生中）',/（再生中）/.test(await H.text(page,'#aCurLbl')));
    await page.waitForFunction(()=>!/再生中/.test(document.getElementById('aCurLbl').textContent),null,{timeout:8000}).catch(()=>{});
    await ctx.close();
  }

  head('本番モードでフェードのセレクトをクリックして↓・Enterを押しても、ショートカット（次の音声）が動かない');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,aud],'選択クリック班');
    await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    const r=await page.evaluate(()=>{const b=document.getElementById('fadeSel').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]});
    await page.mouse.click(r[0],r[1]);await page.waitForTimeout(200);
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await page.waitForTimeout(600);
    check('セレクトをクリックしたあとの Enter は、次の音声のショートカットにならない',!/再生中/.test(await lbl(page)),await lbl(page));
    await page.mouse.click(300,500);await page.waitForTimeout(300);
    await page.keyboard.press('Enter');await page.waitForTimeout(600);
    check('セレクトの外をクリックしたあとは、Enter でショートカットが効く',/再生中/.test(await lbl(page)),await lbl(page));
    await ctx.close();
  }

  head('Enterは、ボタンにフォーカスがあっても（Tabなどでも）常に「次の音声」。ボタンは押さない');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,aud],'Enterボタン班');
    await page.keyboard.press('Tab');
    await page.focus('#stageBtn');
    await page.keyboard.press('Enter');await page.waitForTimeout(700);
    check('ステージ表示ボタンにフォーカスがあってEnter: ステージは開かず、次の音声が再生される',!(await page.evaluate(()=>document.body.classList.contains('stage')))&&/再生中/.test(await lbl(page)),await lbl(page));
    await page.focus('#openOut');
    const n0=ctx.pages().length;
    await page.keyboard.press('Enter');await page.waitForTimeout(700);
    check('「出力画面を開く」にフォーカスがあってEnter: 出力画面は開かない',ctx.pages().length===n0,String(ctx.pages().length)+'/'+n0);
    check('ページエラーが無い（Enterとボタン）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }

  head('フェード設定: 本番モード中はロック。セレクト操作中はアプリのショートカットを動かさない');
  {
    const {ctx,page,st}=await mk(base,[H.FILES.png1,aud],'フェード班');
    await page.click('#startBtn');
    check('本番モード中はフェード設定をロック（変更できない）',await page.evaluate(()=>document.getElementById('fadeSel').classList.contains('livelock')));
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
    await page.focus('#fadeSel');
    const f0=await page.evaluate(()=>document.getElementById('fadeSel').value);
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await page.waitForTimeout(500);
    check('本番モード: フェードのセレクトにフォーカス→↓→Enter でも、音声は進まず（ショートカットにならない）、値も変わらない（ロック）',!/再生中/.test(await lbl(page))&&(await page.evaluate(()=>document.getElementById('fadeSel').value))===f0,await lbl(page));
    await page.evaluate(()=>document.activeElement&&document.activeElement.blur());
    await page.keyboard.press('Enter');await page.waitForTimeout(600);
    check('セレクトからフォーカスが外れたら、Enter のショートカットが効く（本番モード）',/再生中/.test(await lbl(page)),await lbl(page));
    await page.keyboard.press('s');await page.waitForTimeout(300);
    await page.click('#endBtn');
    check('本番を終えるとロックが外れる',!(await page.evaluate(()=>document.getElementById('fadeSel').classList.contains('livelock'))));
    await page.click('#fadeSel');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await page.waitForTimeout(500);
    check('セレクトでの Enter は選択の確定であり、次の音声は再生されない',!/再生中/.test(await lbl(page)));
    await page.click('#fadeSel');for(const k of ['Enter','s','b','ArrowRight','ArrowLeft'])await page.keyboard.press(k);await page.waitForTimeout(500);
    check('セレクトにフォーカスがある間は、Enter・S・B・矢印がショートカットとして動かない（音声・暗転・キューとも）',!/再生中|一時停止中/.test(await lbl(page))&&(await H.text(page,'#curName'))==='—',await lbl(page));
    await page.click('#projSel');for(const k of ['Enter','ArrowDown'])await page.keyboard.press(k);await page.waitForTimeout(500);
    check('プロジェクト選択でも、Enter・矢印がショートカットとして動かない',!/再生中/.test(await lbl(page)));
    await page.evaluate(()=>document.activeElement&&document.activeElement.blur());
    await page.keyboard.press('Enter');await page.waitForTimeout(600);
    check('セレクトからフォーカスが外れれば、Enter のショートカットが効く',/再生中/.test(await lbl(page)));

    const help=await page.evaluate(()=>document.body.textContent);
    check('使い方: 動画・音声の「一時停止／再開」が1つのボタンで、表示が切り替わる説明がある',/「一時停止」と「再開」は1つのボタン/.test(help)&&/再生中は「一時停止」/.test(help)&&/止まっている間は「再開」/.test(help)&&/表示が切り替わります/.test(help));
    check('ページエラーが無い（フェード）',st.errors.length===0,st.errors.join(' | '));
    await ctx.close();
  }
}
(async()=>{
  const s=await H.serve(H.ROOT);
  try{await main(s.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{s.srv.close()}
  process.exit(H.summary()?1:0);
})();
