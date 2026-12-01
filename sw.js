/* ショーケース Service Worker
 * アプリ本体（HTML・アイコン等）だけをキャッシュしてオフラインでも開けるようにする。
 * ユーザーのデータ（IndexedDB）には触れず、外部サーバーへの通信も一切行わない。
 * キャッシュ名（CACHE）はアプリ本体ファイルの内容から作る。ファイルを変えたら `node scripts/bump-sw.js` を実行すること
 * （忘れると `npm test` が失敗する）。 */
const CACHE='showcase-1ea26b30db';
const APP='ショーケース.html';
const SHELL=['./',APP,'index.html','scp-package.js','scp-legacy.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','apple-touch-icon.png'];

self.addEventListener('install',e=>{
  // 1ファイルの取得失敗で全体を失敗させない（個別に追加。失敗したものは後の通信でキャッシュされる）
  e.waitUntil(caches.open(CACHE).then(c=>Promise.all(SHELL.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
// 正常な応答（200台の同一オリジン応答）だけをキャッシュする
const cacheable=r=>r&&r.ok&&r.type==='basic';
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return; // 同一オリジンのみ（外部へは何もしない）
  if(req.mode==='navigate'){
    // ページ: ネット優先（更新が即反映）、オフライン時はキャッシュ
    e.respondWith(fetch(req).then(r=>{
      if(cacheable(r)){const copy=r.clone();caches.open(CACHE).then(c=>c.put(url.pathname.endsWith('/')?'./':url.pathname.split('/').pop(),copy)).catch(()=>{})}
      return r;
    }).catch(()=>caches.match(req,{ignoreSearch:true}).then(r=>r||caches.match(APP))));
    return;
  }
  // その他（アイコン等）: キャッシュ優先＋裏で更新
  e.respondWith(caches.match(req,{ignoreSearch:true}).then(hit=>{
    const net=fetch(req).then(r=>{if(cacheable(r)){const copy=r.clone();caches.open(CACHE).then(c=>c.put(req,copy)).catch(()=>{})}return r}).catch(()=>hit);
    return hit||net;
  }));
});
