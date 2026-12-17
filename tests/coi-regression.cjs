const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('coi-serviceworker.js','utf8');
function test(registration) {
  let registered=false;
  const serviceWorker = { register(){registered=true;return {then(ok){ok(registration)}}} };
  const ctx={navigator:{serviceWorker},window:{coi:{quiet:true},crossOriginIsolated:false,isSecureContext:true,document:{currentScript:{src:'coi-serviceworker.js'}},location:{reload(){}}},console};
  vm.runInNewContext(source,ctx);
  assert.equal(registered,true);
}
test(undefined);
let listened=false;test({addEventListener(ev){assert.equal(ev,'updatefound');listened=true;},active:false});assert.equal(listened,true);
console.log('Restricted service-worker and normal registration cases passed');
