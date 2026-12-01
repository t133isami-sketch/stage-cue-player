/* ※ テスト専用: 旧バージョン（パスワード機能つき）が作っていた暗号化データを再現するためのフィクスチャ生成コード。
 *    アプリ本体には含まれません（アプリには復号専用の scp-legacy.js だけがあります）。 */
/* ショーケース: プロジェクト暗号化モジュール
 *
 * - 鍵導出: PBKDF2-HMAC-SHA256（プロジェクトごとにランダムな16バイトのソルト、600,000回以上）
 * - 暗号化: AES-256-GCM（毎回ランダムな12バイトIV。認証タグで改ざん・誤パスワードを検出）
 * - パスワード自体・導出した鍵は一切保存しない（鍵は extractable=false の CryptoKey としてメモリ内のみ）
 * - ブラウザ（window.SCPCrypto）と Node（require）の両方で動く。外部通信は一切しない。
 *
 * 保存形式（v1）
 *   プロジェクト: { id, name, enc:{ v:1, iter, salt, iv, ct } }   ct = AES-GCM( JSON{cues,audioCues} ), AAD="scp1|project|<id>"
 *   ファイル    : { id, projectId, enc:1, meta:{iv,ct}, blob }       meta = AES-GCM( JSON{kind,name,type,size,n} ), AAD="scp1|filemeta|<id>"
 *                 blob = 4MiB ごとのチャンクを [iv(12)|ct+tag(16)] で連結。AAD="scp1|file|<id>|<番号>|<総数>"
 *                 （チャンクの入れ替え・欠落・別ファイルへの差し替えも認証で検出）
 */
(function(root){
'use strict';
const subtle=(root.crypto&&root.crypto.subtle)?root.crypto.subtle:require('node:crypto').webcrypto.subtle;
const rnd=n=>{const a=new Uint8Array(n);(root.crypto&&root.crypto.getRandomValues?root.crypto:require('node:crypto').webcrypto).getRandomValues(a);return a};
const enc=new TextEncoder(),dec=new TextDecoder();

const ITER=600000,MIN_ITER=600000,MAX_ITER=20000000;
const SALT_LEN=16,IV_LEN=12,TAG_LEN=16,CHUNK=4*1024*1024,MIN_PW=8;

class SCPError extends Error{constructor(code,msg){super(msg||code);this.name='SCPError';this.code=code}}
// code: WRONG_PASSWORD（パスワード違い or 改ざん）/ CORRUPT（保存データ破損）/ BAD_PARAMS

const bytes=x=>{
  if(x instanceof Uint8Array)return x;
  if(x instanceof ArrayBuffer)return new Uint8Array(x);
  if(x&&x.buffer instanceof ArrayBuffer)return new Uint8Array(x.buffer,x.byteOffset,x.byteLength);
  throw new SCPError('CORRUPT','バイト列ではありません');
};
const aad=s=>enc.encode(s);

// 日本語IMEの全角/半角差を吸収（NFKC）。空白などは変更しない。
function normalizePassword(pw){
  if(typeof pw!=='string')throw new SCPError('BAD_PARAMS','パスワードが文字列ではありません');
  return pw.normalize('NFKC');
}
function newKdf(){return {iter:ITER,salt:rnd(SALT_LEN)}}

function checkKdf(k){
  if(!k||!Number.isInteger(k.iter)||k.iter<MIN_ITER||k.iter>MAX_ITER)throw new SCPError('CORRUPT','鍵導出パラメータ（反復回数）が不正です');
  let s;try{s=bytes(k.salt)}catch(e){throw new SCPError('CORRUPT','ソルトが不正です')}
  if(s.length!==SALT_LEN)throw new SCPError('CORRUPT','ソルトが不正です');
  return s;
}
async function deriveKey(password,kdf){
  const salt=checkKdf(kdf);
  const pw=normalizePassword(password);
  if(!pw.length)throw new SCPError('BAD_PARAMS','パスワードが空です');
  const base=await subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveKey']);
  return subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:kdf.iter},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}

async function seal(key,plain,aadStr){
  const iv=rnd(IV_LEN);
  const ct=await subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(aadStr),tagLength:128},key,plain);
  return {iv,ct:new Uint8Array(ct)};
}
async function open(key,sealed,aadStr,failCode){
  if(!sealed)throw new SCPError('CORRUPT','暗号データがありません');
  let iv,ct;try{iv=bytes(sealed.iv);ct=bytes(sealed.ct)}catch(e){throw new SCPError('CORRUPT','暗号データが不正です')}
  if(iv.length!==IV_LEN||ct.length<TAG_LEN)throw new SCPError('CORRUPT','暗号データが不正です');
  try{
    return new Uint8Array(await subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(aadStr),tagLength:128},key,ct));
  }catch(e){throw new SCPError(failCode||'WRONG_PASSWORD','復号できません')}
}
const sealJSON=(key,obj,a)=>seal(key,enc.encode(JSON.stringify(obj)),a);
async function openJSON(key,sealed,a,failCode){
  const u=await open(key,sealed,a,failCode);
  try{return JSON.parse(dec.decode(u))}catch(e){throw new SCPError('CORRUPT','データが壊れています')}
}

/* ---------- プロジェクト（キュー情報） ---------- */
// data = {cues,audioCues}。戻り値は IndexedDB の projects.enc にそのまま保存できる
async function sealProject(key,kdf,id,data){
  const salt=checkKdf(kdf);
  const s=await sealJSON(key,data,'scp1|project|'+id);
  return {v:1,iter:kdf.iter,salt:new Uint8Array(salt),iv:s.iv,ct:s.ct};
}
function kdfOf(encRec){
  if(!encRec||encRec.v!==1)throw new SCPError('CORRUPT','未対応の保存形式です');
  checkKdf(encRec);return {iter:encRec.iter,salt:bytes(encRec.salt)};
}
async function openProjectWithKey(key,id,encRec){
  kdfOf(encRec);
  const d=await openJSON(key,encRec,'scp1|project|'+id,'WRONG_PASSWORD');
  if(!d||!Array.isArray(d.cues)||!Array.isArray(d.audioCues))throw new SCPError('CORRUPT','プロジェクトデータが壊れています');
  return d;
}
// パスワードで開く。誤りなら WRONG_PASSWORD
async function openProject(password,id,encRec){
  const key=await deriveKey(password,kdfOf(encRec));
  const data=await openProjectWithKey(key,id,encRec);
  return {key,data};
}

/* ---------- ファイル（画像・動画・音声の本体） ---------- */
const chunkCount=size=>Math.ceil(size/CHUNK);
async function encryptFile(key,id,projectId,{kind,name,blob}){
  const size=blob.size,n=chunkCount(size);
  const parts=[];
  for(let i=0;i<n;i++){
    const plain=await blob.slice(i*CHUNK,Math.min(size,(i+1)*CHUNK)).arrayBuffer();
    const s=await seal(key,plain,`scp1|file|${id}|${i}|${n}`);
    parts.push(s.iv,s.ct);
  }
  const meta=await sealJSON(key,{kind,name,type:blob.type||'',size,n},'scp1|filemeta|'+id);
  return {id,projectId,enc:1,meta,blob:new Blob(parts,{type:'application/octet-stream'})};
}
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
async function decryptFile(key,rec){
  const m=await readMeta(key,rec);
  const parts=[];
  for(let i=0;i<m.n;i++)parts.push(await chunkAt(key,rec,m,i));
  return {id:rec.id,kind:m.kind,name:m.name,blob:new Blob(parts,{type:m.type})};
}
// 暗号化済みレコードを復号して元のBlobと1チャンクずつ比較（移行前検証用）。一致しなければ false
async function verifyFile(key,rec,plainBlob){
  let m;try{m=await readMeta(key,rec)}catch(e){return false}
  if(m.size!==plainBlob.size)return false;
  for(let i=0;i<m.n;i++){
    let got;try{got=await chunkAt(key,rec,m,i)}catch(e){return false}
    const want=new Uint8Array(await plainBlob.slice(i*CHUNK,Math.min(plainBlob.size,(i+1)*CHUNK)).arrayBuffer());
    if(got.length!==want.length)return false;
    for(let j=0;j<got.length;j++)if(got[j]!==want[j])return false;
  }
  return true;
}

const api={ITER,MIN_ITER,MAX_ITER,CHUNK,MIN_PW,SCPError,normalizePassword,newKdf,deriveKey,sealProject,openProject,openProjectWithKey,kdfOf,encryptFile,decryptFile,verifyFile};
root.SCPCrypto=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
