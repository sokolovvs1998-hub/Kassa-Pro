const {test}=require('node:test');
const assert=require('node:assert/strict');
const {verifyBetaSignature}=require('../scripts/verify-beta-signature.cjs');
const a='a'.repeat(64),b='b'.repeat(64);
const log=line=>'Verifies\nNumber of signers: 1\n'+line+'\n';
test('accepts legacy apksigner format',()=>assert.equal(verifyBetaSignature(a,log('Signer #1 certificate SHA-256 digest: '+a)),a));
test('accepts new v3 signer format',()=>assert.equal(verifyBetaSignature(a,log('V3.0 Signer: certificate SHA-256 digest: '+a)),a));
test('rejects unexpected certificate even if public key digest matches',()=>assert.throws(()=>verifyBetaSignature(a,log('V3.0 Signer: certificate SHA-256 digest: '+b+'\nV3.0 Signer: public key SHA-256 digest: '+a))));
test('rejects multiple signers and absent certificate',()=>{
 assert.throws(()=>verifyBetaSignature(a,'Verifies\nNumber of signers: 2\nSigner #1 certificate SHA-256 digest: '+a));
 assert.throws(()=>verifyBetaSignature(a,log('V3.0 Signer: public key SHA-256 digest: '+a)));
});
test('rejects conflicting scheme certificates',()=>assert.throws(()=>verifyBetaSignature(a,log('V3.0 Signer: certificate SHA-256 digest: '+a+'\nV2.0 Signer: certificate SHA-256 digest: '+b))));
