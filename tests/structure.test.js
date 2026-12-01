/* 構成テスト: パスワード機能が通常の利用フローから完全に外れていること・SWの版管理（Node 20+）。実行: node --test tests/structure.test.js */
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const bump=require('../scripts/bump-sw.js');

test('旧 scp-crypto.js（暗号化モジュール）が配布物から削除されている',()=>{
  assert.ok(!fs.existsSync(path.join(ROOT,'scp-crypto.js')));
  assert.ok(!read('sw.js').includes('scp-crypto'));
  assert.ok(!read('ショーケース.html').includes('scp-crypto'));
});
test('アプリ本体にパスワードの設定・変更・解除・ロックの機能が残っていない（移行用の復号を除く）',()=>{
  const h=read('ショーケース.html');
  for(const w of ['pwBtn','SCPCrypto','setPassword','changePassword','removePassword','encryptFile','sealProject','パスワードを設定','パスワードを変更','パスワードを解除','pwKeys','plainBlobs','PW_WARN'])
    assert.ok(!h.includes(w),`残っている: ${w}`);
});
test('移行用の復号モジュールは暗号化（保存）APIを持たない',()=>{
  const l=read('scp-legacy.js');
  assert.ok(!/encrypt\b|\.encrypt\(|sealProject|encryptFile|newKdf|getRandomValues/.test(l.replace(/\/\*[\s\S]*?\*\//,'')));
});
test('SW: 個別キャッシュ（1ファイルの失敗で全体が失敗しない）・正常応答のみキャッシュ',()=>{
  const s=read('sw.js');
  assert.ok(!/addAll/.test(s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'')));
  assert.ok(/cacheable/.test(s)&&/r\.ok/.test(s));
});
test('SW: キャッシュ名がアプリ本体の内容に対して最新（変更したら node scripts/bump-sw.js を実行）',()=>{
  const c=bump.compute();
  assert.equal(bump.current(c.sw),c.name,'sw.js の CACHE が古い。node scripts/bump-sw.js を実行してください');
});
test('SW: 配布する全ファイルが SHELL に入っている',()=>{
  const s=read('sw.js');
  for(const f of ['scp-package.js','scp-legacy.js','manifest.webmanifest','icon-192.png','icon-512.png','apple-touch-icon.png','index.html'])assert.ok(s.includes(`'${f}'`),f);
});
