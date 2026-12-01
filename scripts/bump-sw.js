/* Service Worker のキャッシュ名を、アプリ本体ファイルの内容から作る。
 *   node scripts/bump-sw.js          … sw.js の CACHE を更新する
 *   node scripts/bump-sw.js --check  … 更新し忘れていたら失敗（テストから呼ぶ）  */
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const ROOT=path.resolve(__dirname,'..');
const swPath=path.join(ROOT,'sw.js');
function compute(){
  const sw=fs.readFileSync(swPath,'utf8');
  const shell=eval(sw.match(/const SHELL=(\[[^\]]*\])/)[1].replace(/\bAPP\b/g,"'ショーケース.html'"));
  const h=crypto.createHash('sha256');
  for(const f of shell){if(f==='./')continue;h.update(f+'\0');h.update(fs.readFileSync(path.join(ROOT,f)))}
  return {sw,name:'showcase-'+h.digest('hex').slice(0,10)};
}
function current(sw){return (sw.match(/const CACHE='([^']*)'/)||[])[1]}
if(require.main===module){
  const {sw,name}=compute();
  if(process.argv.includes('--check')){
    if(current(sw)!==name){console.error(`sw.js の CACHE が古い（${current(sw)} ≠ ${name}）。node scripts/bump-sw.js を実行してください。`);process.exit(1)}
    console.log('sw.js のキャッシュ名は最新です: '+name);
  }else{
    fs.writeFileSync(swPath,sw.replace(/const CACHE='[^']*'/,`const CACHE='${name}'`));
    console.log('sw.js の CACHE を更新: '+name);
  }
}
module.exports={compute,current};
