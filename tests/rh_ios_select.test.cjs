const {readFileSync,readdirSync}=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const source=readFileSync('assets/js/rh-ios-select.js','utf8');
const listenersFor=userAgent=>{
  const types=[];
  vm.runInNewContext(source,{navigator:{userAgent},document:{addEventListener:(type)=>types.push(type)}});
  return types;
};
const iphone='Mozilla/5.0 (iPhone; CPU iPhone OS 15_8_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
assert.deepEqual(listenersFor(iphone),['touchstart','touchcancel','touchend','mousedown','click','keydown']);
for (const ua of [iphone.replace('15_8_7','16_7_1'),'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36','Mozilla/5.0 (Linux; Android 15) Mobile Safari/537.36']) {
  assert.deepEqual(listenersFor(ua),[]);
}
const pages=readdirSync('.').filter(name=>name.endsWith('.html'));
for(const name of pages) {
  const html=readFileSync(name,'utf8');
  const usesSharedCore=html.includes('assets/js/rh-core.js')&&name!=='login.html';
  assert.equal((html.match(/<script defer src="assets\/js\/rh-ios-select\.js\?v=\d+"><\/script>/g)||[]).length,usesSharedCore?1:0,name);
}
console.log('OK: o fallback é ativado somente no iOS antigo e incluído uma vez nas páginas operacionais.');
