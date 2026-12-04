const fs=require('node:fs'),path=require('node:path');
const target=path.resolve(process.argv[2]),out=path.join(target,'vendor/scan');
fs.mkdirSync(out,{recursive:true});
const files=['tesseract.js/dist/tesseract.min.js','tesseract.js/dist/worker.min.js',
 'tesseract.js/dist/tesseract.min.js.LICENSE.txt','tesseract.js/dist/worker.min.js.LICENSE.txt',
 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js','tesseract.js-core/tesseract-core-lstm.wasm.js',
 'jsqr/dist/jsQR.js','@techstark/opencv-js/dist/opencv.js',
 ...['rus','eng'].map(code=>'@tesseract.js-data/'+code+'/4.0.0_best_int/'+code+'.traineddata.gz')];
for(const f of files)if(f.endsWith('.gz'))fs.writeFileSync(path.join(out,path.basename(f,'.gz')),require('node:zlib').gunzipSync(fs.readFileSync(path.join(__dirname,'node_modules',f))));else fs.copyFileSync(path.join(__dirname,'node_modules',f),path.join(out,path.basename(f)));
for(const pkg of ['tesseract.js','tesseract.js-core','jsqr','@techstark/opencv-js']){
 fs.copyFileSync(path.join(__dirname,'node_modules',pkg,pkg==='tesseract.js'?'LICENSE.md':'LICENSE'),path.join(out,path.basename(pkg)+'.license'));
}
for(const f of ['receipt.js','scan-ui.js'])fs.copyFileSync(path.join(__dirname,'../src/finance',f),path.join(target,'src/finance',f));

