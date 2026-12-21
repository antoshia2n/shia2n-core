import test from 'node:test';
import assert from 'node:assert/strict';
import {homeMode,login,finishRedirect} from '../auth/home-login.js';
import {makeAuthProxy} from '../server/home-auth-proxy.js';
const host='app.example.org', fallback='fixture.firebaseapp.com';
const plan=(overrides={},opt=host)=>homeMode({
  location:{hostname:host,protocol:'https:',port:''},...overrides
},opt,fallback);
const ios={navigator:{standalone:true}};
test('installed iOS and display mode use production host',async()=>{
  for(const w of [ios,{matchMedia:q=>({matches:q==='(display-mode: standalone)'})},
    {...ios,matchMedia(){throw Error()}}]){
    const p=plan(w);
    assert.equal(p.domain,host);
    assert.equal(await login(p,()=>assert.fail(),()=>1),1);
  }
});
test('iframe, preview, insecure origin and no opt-in retain popup only',async()=>{
  for(const p of [plan({...ios,self:{},top:{}}),plan({...ios,location:{hostname:'preview',protocol:'https:'}}),
    plan({...ios,location:{hostname:host,protocol:'http:'}}),plan(ios,'')]){
    assert.equal(p.domain,fallback);
    await assert.rejects(login(p,()=>{throw {code:'auth/popup-blocked'}},()=>assert.fail()),{code:'auth/popup-blocked'});
    assert.equal(await finishRedirect(p,{},()=>assert.fail()),null);
  }
});
test('normal browser uses popup and only two fallback errors',async()=>{
  assert.equal(plan().domain,fallback);
  assert.equal(await login(plan(),()=>1,()=>assert.fail()),1);
  for(const code of ['auth/popup-blocked','auth/operation-not-supported-in-this-environment'])
    assert.equal(await login(plan(),()=>Promise.reject({code}),()=>2),2);
  await assert.rejects(login(plan(),()=>Promise.reject({code:'auth/popup-closed-by-user'}),()=>assert.fail()),{code:'auth/popup-closed-by-user'});
});
test('strict mode reads redirect once and surfaces errors',async()=>{
  let calls=0;
  const auth={},read=()=>finishRedirect(plan(ios),auth,()=>++calls);
  assert.deepEqual(await Promise.all([read(),read()]),[1,1]);
  await assert.rejects(finishRedirect(plan(),{},()=>{throw Error('failed')}),/failed/);
});
test('only two namespaces relayed, no client credentials or upstream cookies',async()=>{
  assert.throws(()=>makeAuthProxy('https://wrong.invalid'));
  const calls=[];
  const proxy=makeAuthProxy(fallback,async(url,init)=>{
    calls.push(url);
    for(const k of ['authorization','cookie','x-forwarded-for'])assert.equal(init.headers.has(k),false);
    assert.equal(init.redirect,'manual');
    if(init.method==='POST')assert.equal(await new Response(init.body).text(),'fixture');
    return new Response('ok',{headers:{'set-cookie':'fixture'}});
  });
  const call=(path,method='GET')=>proxy({request:new Request('https://app.example.org'+path,{method,
    headers:{authorization:'fixture',cookie:'fixture','x-forwarded-for':'fixture'},body:method==='POST'?'fixture':undefined})});
  assert.equal((await call('/__/auth/handler?a=1','POST')).headers.has('set-cookie'),false);
  assert.equal((await call('/__/firebase/init.json')).status,200);
  assert.equal((await call('/api/db')).status,404);
  assert.equal((await call('/__/auth/handler','PUT')).status,405);
  assert.deepEqual(calls,['https://fixture.firebaseapp.com/__/auth/handler?a=1','https://fixture.firebaseapp.com/__/firebase/init.json']);
});
