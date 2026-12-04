// Build a self-contained test page for a desktop browser. No localhost or public deployment.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist/ios-preview');
for(const [file,...args] of [['scripts/build-ios-preview.cjs'],['scan/bundle.cjs',dist]])
 execFileSync(process.execPath,[file,...args],{cwd:root});
const read=f=>fs.readFileSync(path.join(dist,f),'utf8');
const data={};
for(const f of fs.readdirSync(path.join(dist,'vendor/scan'))){
 if(f.includes('-simd-'))continue;
 data[f]=fs.readFileSync(path.join(dist,'vendor/scan',f)).toString('base64');
}
const embed=s=>'<script>'+s.replace(/<\/script/gi,'<\\/script')+'</script>';
const shim=embed('const resources='+JSON.stringify(data)+';\n'+[
 'function bytes(name){const a=atob(resources[name]),u=new Uint8Array(a.length);for(let i=0;i<a.length;i++)u[i]=a.charCodeAt(i);return u;}',
 'function modelLoader(){const files=["rus.traineddata","eng.traineddata"];const lookup=Object.fromEntries(files.map(f=>[f,resources[f]]));return "const models="+JSON.stringify(lookup)+"; self.fetch=async url=>new Response(Uint8Array.from(atob(models[String(url).split(\\\"/\\\").pop()]),ch=>ch.charCodeAt(0)));\\n";}',
 'const urls=new Map();function asset(name){if(!urls.has(name))urls.set(name,URL.createObjectURL(new Blob(name==="worker.min.js"?[modelLoader(),bytes("tesseract-core-lstm.wasm.js"),";\\n",bytes(name)]:[bytes(name)],{type:"application/javascript"})));return urls.get(name);}'
].join('\n'));
const ui=read('src/finance/scan-ui.js').replace('s.src=scanRoot+name','s.src=asset(name)')
 .replace("createWorker('rus+eng',1,{workerPath:scanRoot+'worker.min.js'","createWorker('rus+eng',1,{workerPath:asset('worker.min.js')");
const html=read('index.html').replaceAll('kassa_pro_v3_preview','kassa_storage_test_v2')
 .replace('КАССА PRO 3.0 Beta','КАССА PRO · Smart Scan · тест')
 .replace(/<link [^>]+>/g,'').replace(/const PDF_CDN = .+;/,"const PDF_CDN = './vendor/';")
 .replace("if (!window.KassaAndroid && 'serviceWorker' in navigator)","if (false)")
 .replace('<head>',"<head>\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src blob:; connect-src blob: data:\">")
 .replace(/<script (?:defer )?src="\.\/(src\/finance\/[^"]+)"><\/script>/g,(_,f)=>f.endsWith('scan-ui.js')?'':embed(read(f)))
 .replace(/<\/body>(?=\s*<\/html>\s*$)/,()=>shim+embed(ui)+'</body>');
fs.writeFileSync(path.join(root,'dist/Kassa-Storage-Preview.html'),html);
