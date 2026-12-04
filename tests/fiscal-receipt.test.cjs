const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseFiscalReceipt,receiptAlreadyRecorded,reconcileBalance}=require('../src/finance/core.js');
const raw='t=20261203T1825&s=2847.50&fn=000110000105&i=12345678&fp=123456&n=1';
test('fiscal QR parses amount, date and stable identifier without network',()=>{
 const r=parseFiscalReceipt(raw);
 assert.equal(r.amount,2847.5);assert.equal(r.date,'2026-12-03');assert.equal(r.kind,1);assert.equal(r.time,'18:25');
 assert.equal(parseFiscalReceipt(raw.split('&').reverse().join('&')).key,r.key);
 assert.equal(receiptAlreadyRecorded([{id:'a',receiptQr:raw}],r),true);
 assert.equal(receiptAlreadyRecorded([{id:'a',receiptQr:raw}],r,'a'),false);
});
test('nonfiscal, duplicate fields and impossible receipts rejected',()=>{
 for(const bad of ['https://example.com',raw.replace('20261203','20260230'),raw.replace('T1825','T2460'),raw.replace('2847.50','-1.00'),raw.replace('i=12345678','n=1'),raw.replace('n=1','n=9')])assert.throws(()=>parseFiscalReceipt(bad));
 assert.equal(parseFiscalReceipt(raw.replace('n=1','n=2')).kind,2);
});
test('reconciliation compares cents without inventing ledger operations',()=>{
 assert.deepEqual(reconcileBalance(48500,'47 250,00'),{actual:47250,difference:-1250,matched:false});
 assert.equal(reconcileBalance(0.1+0.2,'0,30').matched,true);
 assert.equal(reconcileBalance(-500,'-500').matched,true);
 for(const bad of ['','1e3','1.123','NaN'])assert.throws(()=>reconcileBalance(100,bad));
});
