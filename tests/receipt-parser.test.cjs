const {test}=require('node:test'),a=require('node:assert/strict'),r=require('../src/finance/receipt'),f=require('../src/finance/core');
test('receipt total is not tax, change or cash tender',()=>{const t=r.parse('МАГАЗИН\n04.12.2026 12:30\nХлеб 99.00\nИТОГ 99.00\nНДС 9.00\nНАЛИЧНЫМИ 100.00\nСДАЧА 1.00');a.equal(t.amount,99);a.equal(t.date,'2026-12-04');});
test('ambiguous totals are not guessed',()=>{const t=r.parse('ИТОГ 100.00\nTOTAL 200.00');a.equal(t.amount,null);a.equal(t.ambiguous,true);});
test('rephotographed receipt with matching merchant and minute is flagged even if amount differs',()=>{const t={id:'a',type:'exp',sum:100,date:'2026-12-04',smartScan:{store:'Магазин',time:'12:30',hash:'a'}};a.equal(r.duplicate([t],{...t,id:'b',sum:101,smartScan:{store:'МАГАЗИН',time:'12:30:05',hash:'b'}},f),t);});


for(const [label,receipt,expected] of [
 ['Russian total with nonbreaking spaces','ИТОГО К ОПЛАТЕ: 1\u202f234,56 ₽\nНДС 123,45\nСДАЧА 65,44',1234.56],
 ['total on following line','СУММА К ОПЛАТЕ:\n1\u00a0234,56 руб.',1234.56],
 ['English total due','TOTAL DUE: $ 1 234.56\nCASH 1300.00\nCHANGE 65.44',1234.56],
 ['tax and tender without total','НДС 10.00\nНАЛИЧНЫМИ 200.00\nСДАЧА 50.00',null],
 ['conflicting totals','ИТОГО К ОПЛАТЕ: 100,00\nСУММА К ОПЛАТЕ: 200,00',null],
 ['matching totals repeated','ИТОГО: 100,00\nК ОПЛАТЕ: 100,00',100],
 ['invalid grouped amount','ИТОГО: 1 23,45',null],
 ['subtotal is not final','ПОДЫТОГ 100,00\nSUBTOTAL 100.00\nНДС 20.00',null]
])test('OCR '+label,()=>{a.equal(r.parse(receipt).amount,expected);});
test('OCR two dates on one line require explicit confirmation',()=>{const t=r.parse('04.12.2026 05.12.2026\nИТОГО 100,00');a.equal(t.date,'');a.equal(t.ambiguous,true);});
test('OCR invalid calendar dates are never accepted',()=>{a.equal(r.parse('31.02.2026\nИТОГО 100,00').date,'');});
test('OCR recognizes purchase and expense refund variants',()=>{for(const line of ['ВОЗВРАТ ПРИХОДА','ВОЗВРАТ   РАСХОДА','REFUND'])a.equal(r.parse(line+'\nИТОГО 100,00').refund,true);});

test('OCR keeps thousands in line totals and unit prices',()=>{
 const [one,two]=r.parse('Куртка 1\u202f290,00\nКофе 2 × 1\u00a0234,50 = 2 469,00').items;
 a.deepEqual([one.name,one.cost],['Куртка','1290,00']);
 a.deepEqual([two.name,two.qty,two.price,two.cost],['Кофе','2','1234,50','2469,00']);
});
test('currency fragments in product names are not currency markers',()=>{
 const t=r.parse('Рубашка 1290,00\nИТОГО 1290,00 EUR');
 a.equal(t.currency,'€');a.equal(t.ambiguous,false);
 a.equal(r.parse('NEURO 10,00\nИТОГО 10,00руб.').currency,'₽');
 a.equal(r.parse('100 рублей / USD').ambiguous,true);
});
