/* ブラウザE2Eテスト: フェードはプロジェクトごとの設定（保存・切替・書き出し/取り込み・旧データ/旧ZIPの扱い）
 * 実行: node tests/e2e-fade.js */
'use strict';
const H=require('./helpers.js');
const {check,head}=H;
const SCPPkg=require('../scp-package.js');
const fs=H.fs;
const png=(i)=>({name:'P'+i+'.png',mimeType:'image/png',buffer:H.makePng('FADE-'+i,[40*i%256,200-30*i,90+20*i])});
const LOG=()=>{window.__fl=[];const o=BroadcastChannel.prototype.postMessage;BroadcastChannel.prototype.postMessage=function(m){try{if(m&&m.type==='show')window.__fl.push(m.fade)}catch(e){}return o.apply(this,arguments)};
  const oc=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)window.__dlName=this.download;return oc.apply(this,arguments)}};
const fadeVal=p=>p.$eval('#fadeSel',e=>e.value);
const dbFades=async p=>Object.fromEntries((await H.dumpDB(p)).projects.map(r=>[r.name,r.fade]));
async function openByName(page,name){await H.openCard(page,name);await H.waitProjectOpen(page)}
// 本番モードで1つ進め、出力へ送られたフェード秒数を返す
async function playedFade(page){
  await page.evaluate(()=>{window.__fl=[]});
  await page.click('#startBtn');await page.keyboard.press('ArrowRight');await page.waitForTimeout(300);
  const f=await page.evaluate(()=>window.__fl.slice());
  await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.body.classList.contains('live'));
  return f[0];
}
async function exportZip(page,name){
  await page.evaluate(n=>[...document.querySelectorAll('.pcard')].find(c=>c.querySelector('.pn').textContent===n).querySelector('.exp').click(),name);
  await page.waitForSelector('#mdl .ex.keep',{timeout:30000});
  const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#mdl .ex[data-i="0"]')]);
  const buf=fs.readFileSync(await dl.path());await H.closeDlg(page);return buf;
}
async function importZip(page,buf,choice){
  await page.setInputFiles('#pkgIn',{name:'x.zip',mimeType:'application/zip',buffer:buf});
  if(choice){await page.waitForSelector('#mdl',{timeout:15000});await page.click(`#mdl button:has-text("${choice}")`)}
  await page.waitForFunction(()=>/取り込みました/.test(document.getElementById('toasts').textContent),null,{timeout:20000});
  await page.waitForTimeout(300);
}
async function main(base){
  head('プロジェクトごとのフェード: A=1秒・B=0.2秒、切り替えると各設定で再生される／再読み込みしても保持');
  const ctx=await H.launch(H.tmpProfile(),{downloads:true});
  const {page,st}=await H.boot(base,ctx,{init:LOG});
  await page.evaluate(()=>localStorage.setItem('scp_fade','0.5'));
  await H.newProject(page,st,'班A');await H.newProject(page,st,'班B');
  await openByName(page,'班A');await H.addFiles(page,[png(1),png(2)]);
  await page.selectOption('#fadeSel','1');
  await H.goHome(page);
  await openByName(page,'班B');await H.addFiles(page,[png(3),png(4)]);
  check('新規プロジェクトの初期値は従来の全体設定の値（0.5秒）',(await fadeVal(page))==='0.5',await fadeVal(page));
  await page.selectOption('#fadeSel','0.2');
  check('Bで0.2秒にしてもAの設定は変わらない・Bは0.2秒の表示',(await fadeVal(page))==='0.2');
  check('Bの本番再生は0.2秒のフェードで送られる',(await playedFade(page))===0.2);
  await H.goHome(page);await openByName(page,'班A');
  check('Aに切り替えるとフェード欄は1秒',(await fadeVal(page))==='1',await fadeVal(page));
  check('Aの本番再生は1秒のフェードで送られる',(await playedFade(page))===1);
  await page.reload();await page.waitForSelector('#pgrid',{state:'attached'});
  await openByName(page,'班A');check('再読み込み後もAは1秒',(await fadeVal(page))==='1');
  await H.goHome(page);await openByName(page,'班B');check('再読み込み後もBは0.2秒',(await fadeVal(page))==='0.2');
  check('全体設定（localStorage scp_fade）は変更操作で書き換わらない',(await page.evaluate(()=>localStorage.getItem('scp_fade')))==='0.5');
  check('フェード欄はプロジェクト編集画面にあり、ホーム画面に全体設定としては無い',await page.evaluate(()=>!!document.querySelector('header #fadeSel')&&!document.querySelector('#home #fadeSel')));
  check('DBの各プロジェクトにfadeが保存されている',JSON.stringify(await dbFades(page))===JSON.stringify({'班A':1,'班B':0.2}),JSON.stringify(await dbFades(page)));

  head('書き出し→取り込みでフェードが再現される（マニフェストに含まれる）');
  await H.goHome(page);
  const zipA=await exportZip(page,'班A');
  const pk=await SCPPkg.readPackage(new Blob([zipA]));
  check('マニフェストの project.fade が 1',pk.manifest.project.fade===1,String(pk.manifest.project.fade));
  await openByName(page,'班A');await page.selectOption('#fadeSel','0');await H.goHome(page);
  await importZip(page,zipA,'上書きする');
  await openByName(page,'班A');
  check('上書き取り込みでAのフェードが1秒に復元される',(await fadeVal(page))==='1',await fadeVal(page));
  await H.goHome(page);
  await importZip(page,zipA,'コピーとして追加');
  const copies=await page.evaluate(()=>[...document.querySelectorAll('.pcard .pn')].map(e=>e.textContent));
  await openByName(page,'班A（コピー）');
  check('コピーとして取り込んだプロジェクトも1秒',(await fadeVal(page))==='1',copies.join('|'));
  await ctx.close();

  head('古いZIP（フェード記載なし）が取り込める。既定値＝この端末の従来の全体設定値（未設定なら0.5秒）');
  const proj={id:'old-zip-1',name:'旧ZIP班',cues:[{id:'c1',fileId:'f1',name:'P1',kind:'image'}],audioCues:[]};
  const oldZip=Buffer.from(await (await SCPPkg.buildPackage(proj,[{id:'f1',name:'P1.png',kind:'image',type:'image/png',blob:new Blob([png(1).buffer],{type:'image/png'})}])).arrayBuffer());
  check('（前提）古いZIPのマニフェストに fade が無い',!('fade' in (await SCPPkg.readPackage(new Blob([oldZip]))).manifest.project));
  for(const [ls,exp] of [['0.2','0.2'],[null,'0.5']]){
    const c2=await H.launch(H.tmpProfile(),{downloads:true});
    const {page:p2,st:s2}=await H.boot(base,c2,{init:LOG});
    if(ls!==null)await p2.evaluate(v=>localStorage.setItem('scp_fade',v),ls);
    await importZip(p2,oldZip);
    await openByName(p2,'旧ZIP班');
    check(`旧ZIP取り込み（全体設定=${ls===null?'未設定':ls}）: 壊れず取り込め、フェードは${exp}秒`,(await fadeVal(p2))===exp&&s2.errors.length===0,(await fadeVal(p2))+' '+s2.errors.join(';'));
    check('旧ZIPで取り込んだプロジェクトが再生できる',(await playedFade(p2))===parseFloat(exp));
    await c2.close();
  }

  head('既存プロジェクトの移行: fade未保存のレコードは、全体設定の値を初期値として引き継ぎ、DBへ保存される');
  {
    const c3=await H.launch(H.tmpProfile());
    const pg=await c3.newPage();const s3={};H.wire(pg,s3);
    const f=png(1);
    await H.seedRaw(pg,base,{files:[{id:'mf1',projectId:'m1',kind:'image',name:'P1.png',b64:H.b64(f),type:'image/png',added:1}],
      projects:[{id:'m1',name:'移行1',cues:[{id:'c1',fileId:'mf1',name:'P1',kind:'image'}],audioCues:[]},{id:'m2',name:'移行2',cues:[],audioCues:[]}]});
    await pg.evaluate(()=>localStorage.setItem('scp_fade','1'));
    await pg.goto(H.appUrl(base));await pg.waitForSelector('#pgrid',{state:'attached'});
    await openByName(pg,'移行1');check('移行1は従来の全体設定（1秒）を引き継ぐ',(await fadeVal(pg))==='1');
    await H.goHome(pg);await openByName(pg,'移行2');check('移行2も1秒',(await fadeVal(pg))==='1');
    await pg.waitForTimeout(300);
    const d=await dbFades(pg);
    check('移行後の値がDBに保存されている（以後は各プロジェクトの値が正）',d['移行1']===1&&d['移行2']===1,JSON.stringify(d));
    await pg.selectOption('#fadeSel','0');await pg.evaluate(()=>localStorage.setItem('scp_fade','0.2'));
    await pg.reload();await pg.waitForSelector('#pgrid',{state:'attached'});await openByName(pg,'移行2');
    check('移行後に全体設定が変わっても、プロジェクトの値（なし）は変わらない',(await fadeVal(pg))==='0');
    await c3.close();
  }
}
(async()=>{
  const s=await H.serve(H.ROOT);
  try{await main(s.url)}catch(e){check('テスト実行中に予期しない例外が発生していない',false,e&&e.stack||String(e))}
  finally{s.srv.close()}
  process.exit(H.summary()?1:0);
})();
