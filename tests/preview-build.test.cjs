const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {transformPreview}=require('../scripts/build-ios-preview.cjs');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('PWA preview storage and cache namespaces are isolated',()=>{
  const result=transformPreview(read('index.html'),read('manifest.json'),read('sw.js'));
  assert.ok(result.html.includes("const BASE_KEY = 'kassa_pro_v3_preview';"));
  const cache=result.sw.match(/const CACHE = '([^']+)'/)[1];
  assert.ok(cache.startsWith('kassa-preview-v3-cache-'));
  assert.ok(result.sw.includes("startsWith('kassa-preview-v3-cache-')"));
  assert.ok(result.sw.includes('sqlite-storage.js'));
  const react=result.sw.replaceAll('kassa-preview-v3-cache-','kassa-react-lab-cache-');
  assert.ok(react.includes("const CACHE = 'kassa-react-lab-cache-"));
  assert.ok(!react.includes('kassa-preview-v3-cache-'));
});
