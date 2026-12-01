/* ショーケース: 旧バージョンのパスワード付きプロジェクト 移行専用の復号モジュール
 *
 * パスワード機能は廃止されました。このファイルは「以前の版でパスワード保護されたプロジェクト」を
 * 一度だけ通常の形式へ変換するための、復号（読み取り）専用コードです。暗号化する機能は含みません。
 *
 * 旧保存形式（v1）
 *   プロジェクト: { id, name, enc:{ v:1, iter, salt, iv, ct } }   PBKDF2-HMAC-SHA256 → AES-256-GCM, AAD="scp1|project|<id>"
 *   ファイル    : { id, projectId, enc:1, meta:{iv,ct}, blob }       blob = 4MiB チャンクを [iv(12)|ct+tag(16)] で連結
 *                 AAD: meta="scp1|filemeta|<id>" / チャンク="scp1|file|<id>|<番号>|<総数>"
 * ブラウザ（window.SCPLegacy）と Node（require）の両方で動く。外部通信はしない。 */
(function(root){
'use strict';
const subtle=(root.crypto&&root.crypto.subtle)?root.crypto.subtle:require('node:crypto').webcrypto.subtle;
const enc=new TextEncoder(),dec=new TextDecoder();
const MIN_ITER=600000,MAX_ITER=20000000,SALT_LEN=16,IV_LEN=12,TAG_LEN=16,CHUNK=4*1024*1024;

class SCPError extends Error{constructor(code,msg){super(msg||code);this.name='SCPError';this.code=code}}
// code: WRONG_PASSWORD（パスワード違い or 改ざん）/ CORRUPT（保存データ破損）/ BAD_PARAMS

const bytes=x=>{
  if(x instanceof Uint8Array)return x;
  if(x instanceof ArrayBuffer)return new Uint8Array(x);
  if(x&&x.buffer instanceof ArrayBuffer)return new Uint8Array(x.buffer,x.byteOffset,x.byteLength);
  throw new SCPError('CORRUPT','バイト列ではありません');
};
function checkKdf(k){
  if(!k||!Number.isInteger(k.iter)||k.iter<MIN_ITER||k.iter>MAX_ITER)throw new SCPError('CORRUPT','鍵導出パラメータ（反復回数）が不正です');
  let s;try{s=bytes(k.salt)}catch(e){throw new SCPError('CORRUPT','ソルトが不正です')}
  if(s.length!==SALT_LEN)throw new SCPError('CORRUPT','ソルトが不正です');
  return s;
}
function kdfOf(encRec){
  if(!encRec||encRec.v!==1)throw new SCPError('CORRUPT','未対応の保存形式です');
  checkKdf(encRec);return {iter:encRec.iter,salt:bytes(encRec.salt)};
}
async function deriveKey(password,kdf){
  const salt=checkKdf(kdf);
  if(typeof password!=='string')throw new SCPError('BAD_PARAMS','パスワードが文字列ではありません');
  const pw=password.normalize('NFKC'); // 旧版と同じ正規化（全角/半角の差を吸収）
  if(!pw.length)throw new SCPError('BAD_PARAMS','パスワードが空です');
  const base=await subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveKey']);
  return subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:kdf.iter},base,{name:'AES-GCM',length:256},false,['decrypt']);
}
async function open(key,sealed,aadStr,failCode){
  if(!sealed)throw new SCPError('CORRUPT','暗号データがありません');
  let iv,ct;try{iv=bytes(sealed.iv);ct=bytes(sealed.ct)}catch(e){throw new SCPError('CORRUPT','暗号データが不正です')}
  if(iv.length!==IV_LEN||ct.length<TAG_LEN)throw new SCPError('CORRUPT','暗号データが不正です');
  try{
    return new Uint8Array(await subtle.decrypt({name:'AES-GCM',iv,additionalData:enc.encode(aadStr),tagLength:128},key,ct));
  }catch(e){throw new SCPError(failCode||'WRONG_PASSWORD','復号できません')}
}
async function openJSON(key,sealed,a,failCode){
  const u=await open(key,sealed,a,failCode);
  try{return JSON.parse(dec.decode(u))}catch(e){throw new SCPError('CORRUPT','データが壊れています')}
}
// パスワードでプロジェクトを開く。誤りなら WRONG_PASSWORD。戻り値 {key,data:{cues,audioCues}}
async function openProject(password,id,encRec){
  const key=await deriveKey(password,kdfOf(encRec));
  const d=await openJSON(key,encRec,'scp1|project|'+id,'WRONG_PASSWORD');
  if(!d||!Array.isArray(d.cues)||!Array.isArray(d.audioCues))throw new SCPError('CORRUPT','プロジェクトデータが壊れています');
  return {key,data:d};
}
const chunkCount=size=>Math.ceil(size/CHUNK);
async function readMeta(key,rec){
  const m=await openJSON(key,rec.meta,'scp1|filemeta|'+rec.id,'CORRUPT');
  if(!m||!Number.isInteger(m.size)||m.size<0||m.n!==chunkCount(m.size))throw new SCPError('CORRUPT','ファイル情報が不正です');
  if(!rec.blob||rec.blob.size!==m.size+m.n*(IV_LEN+TAG_LEN))throw new SCPError('CORRUPT','ファイルのサイズが一致しません');
  return m;
}
async function chunkAt(key,rec,m,i){
  const cs=CHUNK+IV_LEN+TAG_LEN;
  const raw=new Uint8Array(await rec.blob.slice(i*cs,Math.min(rec.blob.size,(i+1)*cs)).arrayBuffer());
  if(raw.length<IV_LEN+TAG_LEN)throw new SCPError('CORRUPT','ファイルが壊れています');
  return open(key,{iv:raw.subarray(0,IV_LEN),ct:raw.subarray(IV_LEN)},`scp1|file|${rec.id}|${i}|${m.n}`,'CORRUPT');
}
// 暗号化されたファイルレコードを復号して {id,kind,name,blob} を返す
async function decryptFile(key,rec){
  const m=await readMeta(key,rec);
  const parts=[];
  for(let i=0;i<m.n;i++)parts.push(await chunkAt(key,rec,m,i));
  return {id:rec.id,kind:m.kind,name:m.name,blob:new Blob(parts,{type:m.type})};
}

const api={SCPError,deriveKey,openProject,decryptFile};
root.SCPLegacy=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
