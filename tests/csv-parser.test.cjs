const {test}=require('node:test');
const assert=require('node:assert/strict');
const {csvRecords,detectBankCsv,encodeCsv}=require('../src/finance/core.js');
test('BOM, embedded delimiter, double quotes and newline',()=>{
 const rows=csvRecords('\uFEFFДата;Сумма;Описание\r\n2026-11-30;-12,50;"магазин; ""А""\nстрока"',';');
 assert.deepEqual(rows,[['Дата','Сумма','Описание'],['2026-11-30','-12,50','магазин; "А"\nстрока']]);
});
test('header detection supports comma and tab',()=>{
 assert.equal(detectBankCsv('Date,Amount,Description\n2026-11-30,1,shop').sep,',');
 assert.equal(detectBankCsv('Дата\tСумма\tОписание\n2026-11-30\t1\tМагазин').sep,'\t');
});
test('header may follow statement metadata',()=>{
 assert.equal(detectBankCsv('Выписка\nДата;Сумма;Описание\n2026-11-30;1;Магазин').header,1);
});
test('malformed quoted CSV rejected',()=>assert.throws(()=>csvRecords('Дата;Сумма\n2026-11-30;"123',';')));
test('export and parse preserve multi-line text',()=>{
 const rows=[['Дата','Сумма','Описание'],['2026-11-30',10,'магазин; "А"\nстрока']];
 assert.deepEqual(csvRecords(encodeCsv(rows),';'),[['Дата','Сумма','Описание'],['2026-11-30','10','магазин; "А"\nстрока']]);
});
