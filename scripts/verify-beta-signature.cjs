const fs=require('node:fs');
function verifyBetaSignature(expected,output){
  expected=String(expected).trim().toLowerCase();
  if(!/^[a-f0-9]{64}$/.test(expected))throw Error('Invalid pinned beta certificate digest');
  const signers=[...String(output).matchAll(/^Number of signers:\s*(\d+)\s*$/gm)].map(m=>Number(m[1]));
  if(signers.length!==1||signers[0]!==1)throw Error('Expected exactly one APK signer');
  const found=[...String(output).matchAll(/^(?:Signer #\d+ |V\d+(?:\.\d+)* Signer: )certificate SHA-256 digest:\s*([a-fA-F0-9]{64})\s*$/gm)].map(m=>m[1].toLowerCase());
  if(!found.length||found.some(x=>x!==expected))throw Error('APK certificate does not match pinned beta identity');
  if(!/^Verifies\s*$/m.test(output))throw Error('APK verification did not succeed');
  return expected;
}
if(require.main===module){
  const [, ,cert,log]=process.argv;
  console.log('Verified beta certificate:',verifyBetaSignature(fs.readFileSync(cert,'utf8'),fs.readFileSync(log,'utf8')));
}
module.exports={verifyBetaSignature};
