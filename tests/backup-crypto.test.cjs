const {test}=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const core=require('../src/finance/core.js');
const fixture={txs:[{id:'one',type:'exp',date:'2026-11-30',sum:123.45,note:'Тестовая запись'}],accounts:[],settings:{cur:'₽'},extra:{keep:true}};
const password='synthetic test password 2026';
test('encrypted backup roundtrip with random salt and IV',async()=>{
 const a=await core.encryptBackup(fixture,password,webcrypto),b=await core.encryptBackup(fixture,password,webcrypto);
 assert.notEqual(a.salt,b.salt);assert.notEqual(a.iv,b.iv);assert.notEqual(a.data,b.data);
 assert.ok(!JSON.stringify(a).includes('Тестовая запись'));
 assert.deepEqual(await core.decryptBackup(a,password,webcrypto),fixture);
 await assert.rejects(core.decryptBackup(a,'wrong password',webcrypto));
 const tampered={...a,data:(a.data[0]==='A'?'B':'A')+a.data.slice(1)};
 await assert.rejects(core.decryptBackup(tampered,password,webcrypto));
});
test('short backup password rejected',async()=>{await assert.rejects(core.encryptBackup(fixture,'short',webcrypto));});
