/* ブラウザE2Eテスト（Playwright + Chromium）その1: 既存機能の回帰 と 旧パスワード保護プロジェクトの移行
 * 実行: node tests/e2e.js */
'use strict';
const H=require('./helpers.js');
const {check,head,FILES,M,sha}=H;

/* ===== 1) 回帰: 既存機能（キュー操作・本番モード・プレビュー・特殊キュー・出力画面・ステージ・PWA） ===== */
async function regression(base){
  head('回帰: 既存機能（キュー操作・本番モード・プレビュー・特殊キュー・出力画面・ステージ・PWA）');
  const prof=H.tmpProfile();const ctx=await H.launch(prof);
  const {page,st}=await H.boot(base,ctx);
  check('起動直後はホーム画面（プロジェクト一覧）',await page.evaluate(()=>document.body.classList.contains('home')));
  await H.newProject(page,st,'回帰テスト班');
  check('プロジェクト作成（ホームにカードが出る）',true);
  await H.openProject(page,st,'回帰テスト班');
  check('プロジェクトを開ける',!(await page.$('#mdl')));
  await H.addFiles(page,[FILES.png1,FILES.png2,FILES.wav]);
  check('画像2件が画面キュー、音声1件が音声キューへ自動振り分け',(await H.itemCount(page,'s'))===2&&(await H.itemCount(page,'a'))===1);
  for(const k of ['black','white','none','black']){await page.click(`[data-sp=${k}]`);await page.waitForTimeout(120)}
  await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===6).catch(()=>{});
  check('特殊キュー（黒・白・無表示。同じ種類も複数）を追加できる',(await H.itemCount(page,'s'))===6);
  const popup=await H.openOutput(ctx,page);
  check('出力画面が接続される',(await H.text(page,'#status')).includes('接続中'));
  await page.click('#go');
  await popup.waitForSelector('#layer img',{timeout:10000}).catch(()=>{});
  check('「次へ」で出力画面に画像が出る',!!(await popup.$('#layer img')));
  check('プレビューにも同じ画像が出る',await page.waitForSelector('#pvLayer img',{timeout:5000}).then(()=>true).catch(()=>false));
  check('今の画面の名前が表示される',(await H.text(page,'#curName'))===M.pngName);
  // ショートカット・出力画面クリックは本番モード中のみ有効（#16）
  // 編集画面でも→・←キーは効く（文字入力中などを除く）。出力画面のクリック・キーは本番モード中のみ
  await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
  check('編集画面でも→キーで次のキューへ進む',(await H.text(page,'#curName'))==='PLAINPNG-two');
  await page.keyboard.press('ArrowLeft');await page.waitForTimeout(300);
  check('編集画面でも←キーで前のキューへ戻る',(await H.text(page,'#curName'))===M.pngName);
  await page.click('#startBtn');
  check('本番モードに入る（赤い枠・バー）',await page.evaluate(()=>document.body.classList.contains('live')));
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>document.getElementById('curName').textContent==='PLAINPNG-two');
  check('本番モード中は→キーで次のキューへ',true);
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(()=>document.getElementById('curName').textContent===(document.querySelector('#list-s .item input').value));
  check('本番モード中は←キーで前のキューへ',true);
  // 1番目で「前へ」→ 開始前（暗転）へ戻り、「次へ」で1番目が出る（←キー・右クリック・「前へ」ボタン）
  const firstName=await page.evaluate(()=>document.querySelector('#list-s .item input').value);
  // 何もない場所（セクション見出しの余白）の座標。固定の座標だと、画面の部品の配置が変わったときにボタンの上に当たってしまう
  const blankPt=()=>page.evaluate(()=>{const r=document.querySelector('.left>section:nth-of-type(1)>h2').getBoundingClientRect();return {x:r.left+12,y:r.top+r.height/2}});
  const backToStart=async how=>{
    await how();
    await page.waitForFunction(()=>document.getElementById('black').classList.contains('idle'),null,{timeout:3000}).catch(()=>{});
    const dark=(await H.text(page,'#curName'))==='—'&&await page.evaluate(()=>document.getElementById('black').classList.contains('idle'));
    const outDark=await popup.waitForFunction(()=>!document.querySelector('#layer img,#layer video'),null,{timeout:3000}).then(()=>true).catch(()=>false);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(n=>document.getElementById('curName').textContent===n,firstName,{timeout:3000}).catch(()=>{});
    return dark&&outDark&&(await H.text(page,'#curName'))===firstName;
  };
  check('1番目で←キー: 開始前（暗転）に戻り、次へで1番目が出る',await backToStart(()=>page.keyboard.press('ArrowLeft')));
  check('1番目で右クリック: 開始前（暗転）に戻り、次へで1番目が出る',await backToStart(async()=>{const b=await blankPt();await page.mouse.click(b.x,b.y,{button:'right'})}));
  check('1番目で「前へ」ボタン: 開始前（暗転）に戻り、次へで1番目が出る',await backToStart(()=>page.click('#prev')));
  // 出力画面の全画面: F キーとダブルクリックで開始・終了（出力ウィンドウ自身の document）
  await popup.bringToFront();
  const popFS=()=>popup.evaluate(()=>!!document.fullscreenElement);
  const nameNow=()=>H.text(page,'#curName');
  await popup.keyboard.press('f');await popup.waitForTimeout(400);
  check('出力画面: Fキーで全画面に入る',await popFS());
  await popup.keyboard.press('f');await popup.waitForTimeout(400);
  check('出力画面: もう一度Fキーで全画面を終了',!(await popFS()));
  const n0=await nameNow();
  await popup.mouse.dblclick(300,300);await popup.waitForTimeout(500);
  check('出力画面: ダブルクリックで全画面に入る',await popFS());
  await popup.mouse.dblclick(300,300);await popup.waitForTimeout(500);
  check('出力画面: もう一度ダブルクリックで全画面を終了',!(await popFS()));
  await page.waitForTimeout(500);
  check('出力画面: ダブルクリックではキューが進まない（全画面の開始・終了のみ）',(await nameNow())===n0,n0+' → '+await nameNow());
  await popup.mouse.click(300,300);
  check('出力画面: シングルクリックは従来どおり「次へ」',await page.waitForFunction(n=>document.getElementById('curName').textContent!==n,n0,{timeout:3000}).then(()=>true).catch(()=>false));
  await page.bringToFront();
  await page.keyboard.press('Home').catch(()=>{});
  await page.evaluate(()=>{const i=document.querySelectorAll('#list-s .item .ops button')[0];i&&i.click()}); // 先頭キューへジャンプして以降の流れを元の状態に戻す
  await page.waitForFunction(n=>document.getElementById('curName').textContent===n,firstName,{timeout:3000}).catch(()=>{});
  await page.keyboard.press('b');
  check('Bキーで暗転',await page.evaluate(()=>document.getElementById('black').classList.contains('on')));
  await page.keyboard.press('b');
  await page.click('#goA');
  await page.waitForFunction(()=>document.getElementById('aCurName').textContent!=='—',null,{timeout:8000}).catch(()=>{});
  check('音声キューの再生操作が動く',(await H.text(page,'#aCurName'))===M.wavName);
  await page.keyboard.press('s');
  const before=await H.text(page,'#curName');{const b=await blankPt();await page.mouse.click(b.x,b.y)}await page.waitForTimeout(250);
  check('本番モード中の左クリックで「次へ」',(await H.text(page,'#curName'))!==before);
  check('本番モード中はホームへ戻れない',await (async()=>{await page.evaluate(()=>document.getElementById('homeBtn').click());return !(await page.evaluate(()=>document.body.classList.contains('home')))})());
  await page.click('#endBtn');
  check('本番モードを終了できる',!(await page.evaluate(()=>document.body.classList.contains('live'))));
  // 特殊キュー・並べ替え・名前変更・削除
  await page.click('#list-s .item:nth-child(3) .ops button:nth-of-type(1)');
  await page.waitForFunction(()=>document.getElementById('curName').textContent==='黒画面').catch(()=>{});
  check('特殊キュー（黒画面）へジャンプでき、出力画面は黒背景の要素になる',(await H.text(page,'#curName'))==='黒画面'&&await popup.waitForFunction(()=>{const d=document.querySelector('#layer>div');return d&&getComputedStyle(d).backgroundColor==='rgb(0, 0, 0)'},null,{timeout:5000}).then(()=>true).catch(()=>false));
  await page.click('#list-s .item:nth-child(4) .ops button:nth-of-type(1)');
  check('特殊キュー（白画面）で出力画面が白になる',await popup.waitForFunction(()=>{const d=document.querySelector('#layer>div');return d&&getComputedStyle(d).backgroundColor==='rgb(255, 255, 255)'},null,{timeout:5000}).then(()=>true).catch(()=>false));
  await page.fill('#list-s .item:nth-child(2) input','改名キュー');await page.dispatchEvent('#list-s .item:nth-child(2) input','change');
  await page.click('#list-s .item:nth-child(2) button:nth-of-type(2)');
  await page.waitForFunction(()=>document.querySelector('#list-s .item input').value==='改名キュー');
  check('名前変更・↑ボタンで並べ替え',true);
  await page.click('#list-s .item:nth-child(6) .danger');
  await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length===5);
  check('キュー削除（確認ダイアログ→削除）',true);
  // ステージ表示
  await page.click('#stageBtn');
  check('ステージ表示に入る',await page.evaluate(()=>document.body.classList.contains('stage')));
  await page.keyboard.press('Escape');await page.waitForTimeout(400);
  check('Escでステージ表示を終了',!(await page.evaluate(()=>document.body.classList.contains('stage'))));
  await H.goHome(page);
  const cardTxt=await page.evaluate(()=>document.querySelector('.pcard .pm').textContent);
  check('ホームに戻る（件数表示あり）',/画面キュー 5件 ／ 音声キュー 1件/.test(cardTxt),cardTxt);
  await page.reload();await page.waitForSelector('#pgrid .pcard');
  const cardTxt2=await page.evaluate(()=>document.querySelector('.pcard .pm').textContent);
  check('再読み込み後もデータが保持される',/画面キュー 5件 ／ 音声キュー 1件/.test(cardTxt2),cardTxt2);
  check('パスワード機能が通常のUIから完全に無い（ボタン・ダイアログ・🔒表示）',await page.evaluate(()=>!document.getElementById('pwBtn')&&!document.body.innerHTML.includes('パスワードを設定')&&!document.querySelector('.lk')));
  check('PWA: manifest・Service Workerが有効',await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;return !!r.active&&!!document.querySelector('link[rel=manifest]')}));
  check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
  await ctx.close();require('fs').rmSync(prof,{recursive:true,force:true});
}

/* ===== 2) 旧パスワード保護プロジェクトの移行 ===== */
async function legacyMigration(base){
  head('旧パスワード保護プロジェクトの移行（パスワードで復号して通常形式へ／不明なら消さず一覧に残す）');
  const PW_A='Legacy-Pw-Alpha-2026!',PW_B='Legacy-Pw-Bravo-77#';
  const spec={projects:[
    {id:'plain1',name:'平文の班',files:[{id:'pf1',kind:'image',type:'image/png',name:'plain.png',cue:'平文画像',b64:H.b64(FILES.png2)}]},
    {id:'encA',name:'暗号班A',password:PW_A,files:[{id:'ea1',kind:'image',type:'image/png',name:'a.png',cue:'秘密の画像',b64:H.b64(FILES.png1)},{id:'ea2',kind:'audio',type:'audio/wav',name:'a.wav',cue:'秘密の音声',b64:H.b64(FILES.wav)}]},
    {id:'encB',name:'暗号班B',password:PW_B,files:[{id:'eb1',kind:'image',type:'image/png',name:'b.png',cue:'B画像',b64:H.b64(FILES.png2)}]},
  ]};
  const prof=H.tmpProfile();let ctx=await H.launch(prof);
  let page=await ctx.newPage();const st={};H.wire(page,st);
  await H.seedLegacy(page,base,spec);
  const encBefore=await H.dumpDB(page);
  await page.goto(H.appUrl(base));
  await page.waitForSelector('#mdl form',{timeout:15000});
  let t=await H.dlgText(page);
  check('起動時、暗号化プロジェクトがあれば移行ダイアログが出る（パスワード入力）',t.includes('旧バージョン')&&!!(await page.$('#mdl input[name=pw]')));
  const firstName=t.includes('暗号班A')?'暗号班A':'暗号班B';
  // 1つ目: 誤パスワード → 拒否、データ無傷
  await page.fill('#mdl input[name=pw]','wrong-password-xx');await page.click('#mdl .mok');
  await page.waitForFunction(()=>{const e=document.querySelector('#mdl .err');return e&&e.textContent&&!/確認/.test(e.textContent)});
  check('誤ったパスワードでは変換されず、エラーが出る',(await H.text(page,'#mdl .err')).includes('違います'));
  const encNow=await H.dumpDB(page);
  // 平文プロジェクトは起動時にフェード初期値（fade）が追記される（仕様）。それ以外（暗号化レコード・ファイル）は完全に無変更であること
  const noFade=d=>JSON.stringify({...d,projects:d.projects.map(({fade,...r})=>r)});
  check('誤パスワード後もDBは完全に変更なし（平文プロジェクトへのフェード初期値の追記を除く）',noFade(encNow)===noFade(encBefore)&&encNow.projects.every(r=>r.enc||typeof r.fade==='number'));
  // 正しいパスワード
  await page.fill('#mdl input[name=pw]',firstName==='暗号班A'?PW_A:PW_B);await page.click('#mdl .mok');
  // 2つ目のダイアログ（or 完了）を待つ
  await page.waitForFunction(()=>{const d=document.querySelector('#mdl form');return d&&d.textContent.includes('旧バージョン')&&!d.querySelector('.err').textContent.length&&document.querySelector('#toasts .toast')},null,{timeout:60000});
  check('正しいパスワードで変換でき、完了が通知される',(await H.toastText(page)).includes('変換しました'));
  const secondName=firstName==='暗号班A'?'暗号班B':'暗号班A';
  check('次の暗号化プロジェクトのダイアログに進む',(await H.dlgText(page)).includes(secondName));
  // 2つ目は「あとで」（パスワード不明）
  await page.click('#mdl .mc');await page.waitForFunction(()=>!document.getElementById('mdl'));
  await page.waitForSelector('#pgrid .pcard');
  const cards=await page.evaluate(()=>[...document.querySelectorAll('.pcard')].map(c=>({pn:c.querySelector('.pn').textContent,pm:c.querySelector('.pm').textContent,lockd:c.classList.contains('lockd')})));
  const lockedCard=cards.find(c=>c.pn.includes(secondName)),conv=cards.find(c=>c.pn.includes(firstName));
  check('スキップしたプロジェクトは一覧に残り、「開けない」旨が分かる表示になる',lockedCard&&lockedCard.lockd&&/未変換|開けません/.test(lockedCard.pm),JSON.stringify(cards));
  check('変換したプロジェクトは通常表示（件数が出る）',conv&&/画面キュー \d+件/.test(conv.pm),JSON.stringify(conv));
  const mid=await H.dumpDB(page);
  const lockedRec=mid.projects.find(p=>p.name===secondName),lockedIds=encBefore.files.filter(f=>f.projectId===lockedRec.id).map(f=>f.id);
  check('スキップしたプロジェクトのレコードとファイルは1バイトも変わらず残る',JSON.stringify(lockedRec)===JSON.stringify(encBefore.projects.find(p=>p.name===secondName))&&lockedIds.every(id=>mid.files.some(f=>f.id===id&&JSON.stringify(f)===JSON.stringify(encBefore.files.find(x=>x.id===id)))));
  const convRec=mid.projects.find(p=>p.name===firstName);
  check('変換後のレコードは通常形式（enc なし・cues/audioCues あり）',!convRec.enc&&Array.isArray(convRec.cues)&&Array.isArray(convRec.audioCues),JSON.stringify(Object.keys(convRec)));
  const convFiles=mid.files.filter(f=>f.projectId===convRec.id);
  check('変換後のファイルは平文で、元のバイト列とSHA-256が完全一致',convFiles.length>=1&&convFiles.every(f=>!f.enc)&&convFiles.every(f=>{const src=[FILES.png1,FILES.png2,FILES.wav].find(x=>x.name&&sha(x.buffer)===sha(H.blobBuf(f.blob)));return !!src}),convFiles.map(f=>f.name).join());
  check('変換後、旧暗号ファイルは削除されている',!mid.files.some(f=>f.enc&&encBefore.files.some(e=>e.id===f.id&&e.projectId===convRec.id)));
  // 変換済みプロジェクトを通常どおり開ける
  await H.openProject(page,st,firstName);
  check('変換したプロジェクトをパスワードなしで開け、キューが復元されている',(await H.itemCount(page,'s'))>=1&&!(await page.$('#mdl')));
  check('変換後のキュー名が元のとおり',await page.evaluate(()=>[...document.querySelectorAll('#list-s .item input,#list-a .item input')].some(i=>/秘密|B画像/.test(i.value))));
  check('サムネイル（変換後の画像）が表示される',await page.waitForFunction(()=>{const i=document.querySelector('#list-s img');return i&&i.complete&&i.naturalWidth>0},null,{timeout:8000}).then(()=>true).catch(()=>false));
  await H.goHome(page);
  // 再起動しても: 変換済みは再度聞かれず、スキップ分は再度ダイアログ（ホームからの変換）
  await page.reload();await page.waitForSelector('#mdl form',{timeout:15000});
  check('次回起動でも未変換のプロジェクトにだけ移行ダイアログが出る',(await H.dlgText(page)).includes(secondName)&&!(await H.dlgText(page)).includes(firstName));
  await page.click('#mdl .ex[data-i="0"]'); // 残りもすべて後で
  await page.waitForFunction(()=>!document.getElementById('mdl'));
  // ホームの該当カードから変換（正しいパスワード）
  await H.openCard(page,secondName);await page.waitForSelector('#mdl input[name=pw]');
  await page.fill('#mdl input[name=pw]',secondName==='暗号班A'?PW_A:PW_B);await page.click('#mdl .mok');
  await page.waitForFunction(()=>!document.getElementById('mdl')&&!document.body.classList.contains('home'),null,{timeout:60000});
  await page.waitForFunction(()=>document.querySelectorAll('#list-s .item').length>=1,null,{timeout:8000}).catch(()=>{});
  check('ホームのカードから後で変換して、そのまま開ける',(await H.itemCount(page,'s'))>=1);
  const fin=await H.dumpDB(page);
  check('全プロジェクトが通常形式になり、暗号レコードが1件も残らない',fin.projects.every(p=>!p.enc)&&fin.files.every(f=>!f.enc)&&fin.projects.length===3);
  check('平文だった班は影響を受けず保持されている',fin.projects.some(p=>p.name==='平文の班'&&p.cues.length===1)&&fin.files.some(f=>f.name==='plain.png'&&sha(H.blobBuf(f.blob))===sha(FILES.png2.buffer)));
  check('ページエラー・コンソールエラーが無い',st.errors.length===0,st.errors.join(' | '));
  await ctx.close();

  /* ---- 変換の途中で失敗しても元データを壊さない ---- */
  const prof2=H.tmpProfile();ctx=await H.launch(prof2);
  page=await ctx.newPage();const st2={};H.wire(page,st2);st2.ignoreConsole=/変換に失敗/;
  await H.seedLegacy(page,base,{projects:[{id:'encC',name:'暗号班C',password:PW_A,files:[{id:'ec1',kind:'image',type:'image/png',name:'c1.png',cue:'C1',b64:H.b64(FILES.png1)},{id:'ec2',kind:'image',type:'image/png',name:'c2.png',cue:'C2',b64:H.b64(FILES.png2)}]}]});
  const snapC=await H.dumpDB(page);
  await page.addInitScript(()=>{const o=IDBObjectStore.prototype.put;let n=0;IDBObjectStore.prototype.put=function(v){if(this.name==='files'&&v&&!v.enc&&v.kind&&++n===2)throw new Error('注入: 書き込み失敗');return o.apply(this,arguments)}});
  await page.goto(H.appUrl(base));await page.waitForSelector('#mdl input[name=pw]',{timeout:15000});
  await page.fill('#mdl input[name=pw]',PW_A);await page.click('#mdl .mok');
  await page.waitForFunction(()=>{const e=document.getElementById('mdl');return e&&e.textContent.includes('変換に失敗')},null,{timeout:60000});
  check('変換の途中失敗: 失敗が通知され「変換前のまま」と案内される',(await H.dlgText(page)).includes('変換前のまま'));
  await H.closeDlg(page);
  const afterC=await H.dumpDB(page);
  check('変換の途中失敗: プロジェクト・ファイルは元のまま（途中で作られた平文ファイルも残らない）',JSON.stringify(afterC)===JSON.stringify(snapC));
  check('変換の途中失敗後も一覧に残り、変換をやり直せる表示のまま',await page.evaluate(()=>[...document.querySelectorAll('.pcard.lockd')].length===1));
  check('ページエラー・コンソールエラーが無い',st2.errors.length===0,st2.errors.join(' | '));
  await ctx.close();
  for(const d of [prof,prof2])require('fs').rmSync(d,{recursive:true,force:true});
}

(async()=>{
  const cur=await H.serve(H.ROOT);
  try{await regression(cur.url);await legacyMigration(cur.url)}
  catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{cur.srv.close()}
  process.exit(H.summary()?1:0);
})();
