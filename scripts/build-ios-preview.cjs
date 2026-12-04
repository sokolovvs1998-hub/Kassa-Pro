// Build an isolated PWA preview from the development branch.
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function transformPreview(html,manifest,sw){
  const replace=(s,a,b)=>{if(!s.includes(a))throw Error('Missing preview anchor: '+a);return s.replace(a,()=>b);};
  html=replace(html,"const BASE_KEY = 'kassa_pro_v2';","const BASE_KEY = 'kassa_pro_v3_preview';");
  html=replace(html,'<title>КАССА PRO — учёт денег</title>','<title>КАССА PRO 3.0 Beta</title>');
  html=replace(html,'content="КАССА PRO"','content="Касса Beta"');
  const next={...JSON.parse(manifest),id:'./',name:'КАССА PRO 3.0 Beta',short_name:'Касса Beta'};
  if(!/const CACHE = 'kassa-pro-cache-v3(?:-\d+)?';/.test(sw))throw Error('Missing cache anchor');
  sw=sw.replace(/const CACHE = 'kassa-pro-cache-v3(?:-\d+)?';/,m=>m.replace('kassa-pro-cache-v3','kassa-preview-v3-cache').replace("cache';","cache-1';"));
  sw=replace(sw,"startsWith('kassa-pro-cache-')","startsWith('kassa-preview-v3-cache-')");
  new Function(html.slice(html.indexOf('<script>\n')+9,html.lastIndexOf('</script>')));
  new Function(sw);
  return {html,manifest:JSON.stringify(next,null,2),sw};
}
function build(){
  const read=p=>fs.readFileSync(path.join(root,p),'utf8');
  const result=transformPreview(read('index.html'),read('manifest.json'),read('sw.js'));
  const out=path.join(root,'dist','ios-preview');
  fs.mkdirSync(path.join(out,'src','finance'),{recursive:true});
  for(const [file,data] of [['index.html',result.html],['manifest.json',result.manifest],['sw.js',result.sw]])fs.writeFileSync(path.join(out,file),data);
  for(const p of ['icon.svg','src/finance/receipt.js','src/finance/scan-ui.js','src/finance/core.js','src/finance/sqlite-storage.js'])fs.copyFileSync(path.join(root,p),path.join(out,p));
  console.log('Isolated PWA generated in '+out);
}
module.exports={transformPreview};
if(require.main===module)build();
