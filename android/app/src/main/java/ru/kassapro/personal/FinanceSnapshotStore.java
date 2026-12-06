package ru.kassapro.personal;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.nio.charset.StandardCharsets;
import java.util.Objects;

/** Atomic snapshot store for the isolated Android beta; production activation remains gated. */
public final class FinanceSnapshotStore extends SQLiteOpenHelper {
    private static final int CHUNK = 65536;
    public FinanceSnapshotStore(Context context) {
        super(context.getApplicationContext(), "kassa_finance.db", null, 2);
    }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE snapshots (scope TEXT PRIMARY KEY NOT NULL, payload BLOB NOT NULL)");
        createAttachments(db);
    }
    @Override public void onUpgrade(SQLiteDatabase db,int oldVersion,int newVersion) {
        if(oldVersion==1 && newVersion==2) { createAttachments(db); return; }
        throw new IllegalStateException("Unsupported snapshot schema upgrade");
    }
    private static void createAttachments(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE receipt_photos (scope TEXT NOT NULL, digest TEXT NOT NULL, jpeg BLOB NOT NULL, PRIMARY KEY(scope,digest))");
    }
    // Content-addressed binary attachments, isolated per ledger.
    static String putPhoto(SQLiteDatabase db,String scope,byte[] jpeg) {
        checkScope(scope);
        if(jpeg==null || jpeg.length<4 || jpeg.length>525000 ||
           (jpeg[0]&255)!=255 || (jpeg[1]&255)!=216 ||
           (jpeg[jpeg.length-2]&255)!=255 || (jpeg[jpeg.length-1]&255)!=217)
            throw new IllegalArgumentException("Invalid JPEG attachment");
        String digest=photoDigest(jpeg);
        ContentValues row=new ContentValues();
        row.put("scope",scope); row.put("digest",digest); row.put("jpeg",jpeg);
        db.insertWithOnConflict("receipt_photos",null,row,SQLiteDatabase.CONFLICT_IGNORE);
        if(!java.util.Arrays.equals(jpeg,readPhoto(db,scope,digest)))
            throw new IllegalStateException("Attachment write verification failed");
        return digest;
    }
    private static String photoDigest(byte[] jpeg) {
        try {
            byte[] hash=java.security.MessageDigest.getInstance("SHA-256").digest(jpeg);
            StringBuilder hex=new StringBuilder(64);
            for(byte b:hash) {
                hex.append(Character.forDigit((b&255)>>>4,16));
                hex.append(Character.forDigit(b&15,16));
            }
            return hex.toString();
        } catch(java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    private static String legacyChecksum(String photo) {
        int hash=0x811c9dc5;
        for(int j=0;j<photo.length();j++) hash=(hash^photo.charAt(j))*0x01000193;
        return Integer.toHexString(hash);
    }
    static byte[] readPhoto(SQLiteDatabase db,String scope,String digest) {
        checkScope(scope);
        if(digest==null || !digest.matches("[0-9a-f]{64}")) throw new IllegalArgumentException("Invalid attachment ID");
        try(Cursor c=db.rawQuery("SELECT jpeg FROM receipt_photos WHERE scope=? AND digest=?",new String[]{scope,digest})) {
            if(!c.moveToFirst()) return null;
            byte[] jpeg=c.getBlob(0);
            if(jpeg==null || !digest.equals(photoDigest(jpeg)))
                throw new IllegalStateException("Attachment digest mismatch");
            return jpeg;
        }
    }
    // Staging helper only: callers must commit the transformed snapshot in the
    // same transaction as the attachment inserts. No active storage path uses it yet.
    static org.json.JSONObject detachPhotos(SQLiteDatabase db,String scope,org.json.JSONObject payload)
            throws org.json.JSONException {
        checkScope(scope);
        if(!db.inTransaction()) throw new IllegalStateException("Attachment migration requires a transaction");
        org.json.JSONObject result=new org.json.JSONObject(payload.toString());
        org.json.JSONArray txs=result.optJSONArray("txs");
        if(txs==null) return result;
        for(int i=0;i<txs.length();i++){
            org.json.JSONObject tx=txs.optJSONObject(i);
            if(tx==null) continue;
            org.json.JSONObject scan=tx.optJSONObject("smartScan");
            if(scan==null || !scan.has("photo")) continue;
            if(scan.has("photoRef")) throw new IllegalArgumentException("Conflicting attachment references");
            String photo=scan.getString("photo");
            String prefix="data:image/jpeg;base64,";
            if(photo.length()>700000 || !photo.startsWith(prefix) ||
               !photo.substring(prefix.length()).matches("[A-Za-z0-9+/]+={0,2}"))
                throw new IllegalArgumentException("Invalid legacy attachment");
            // Match the existing JS FNV-1a checksum exactly (unsigned hex).
            if(!legacyChecksum(photo).equals(scan.optString("checksum")))
                throw new IllegalArgumentException("Legacy attachment checksum mismatch");
            byte[] jpeg=android.util.Base64.decode(photo.substring(prefix.length()),android.util.Base64.NO_WRAP);
            if(!photo.equals(prefix+android.util.Base64.encodeToString(jpeg,android.util.Base64.NO_WRAP)))
                throw new IllegalArgumentException("Non-canonical attachment encoding");
            String digest=putPhoto(db,scope,jpeg);
            scan.put("photoRef",digest);
            scan.remove("photo");
            // Keep the legacy checksum for compatible export verification.
        }
        return result;
    }
    // Export adapter: only hydrate on explicit export or recovery, never on a normal ledger read.
    // The returned copy uses the existing portable backup representation.
    static org.json.JSONObject hydratePhotos(SQLiteDatabase db,String scope,org.json.JSONObject payload)
            throws org.json.JSONException {
        checkScope(scope);
        if(!db.inTransaction()) throw new IllegalStateException("Attachment export requires a transaction");
        org.json.JSONObject result=new org.json.JSONObject(payload.toString());
        org.json.JSONArray txs=result.optJSONArray("txs");
        if(txs==null) return result;
        for(int i=0;i<txs.length();i++){
            org.json.JSONObject tx=txs.optJSONObject(i);
            if(tx==null) continue;
            org.json.JSONObject scan=tx.optJSONObject("smartScan");
            if(scan==null || !scan.has("photoRef")) continue;
            if(scan.has("photo")) throw new IllegalArgumentException("Conflicting attachment references");
            byte[] jpeg=readPhoto(db,scope,scan.getString("photoRef"));
            if(jpeg==null) throw new IllegalStateException("Missing receipt attachment");
            String photo="data:image/jpeg;base64,"+android.util.Base64.encodeToString(jpeg,android.util.Base64.NO_WRAP);
            if(!legacyChecksum(photo).equals(scan.optString("checksum")))
                throw new IllegalStateException("Receipt checksum mismatch");
            scan.put("photo",photo);
            scan.remove("photoRef");
        }
        return result;
    }
    // Transform every recovery slot together; a failed attachment must not consume
    // either the live snapshot or any recovery copy. Preserve legacy array backups.
    static String transformPhotoEnvelope(SQLiteDatabase db,String scope,String raw,boolean hydrate)
            throws org.json.JSONException {
        checkScope(scope);
        if(!db.inTransaction()) throw new IllegalStateException("Envelope requires a transaction");
        org.json.JSONObject envelope=new org.json.JSONObject(raw);
        java.util.Set<String> allowed=new java.util.HashSet<>();
        for(String suffix:new String[]{"","_last_good","_before_restore","_before_transfer","_before_bank_import"})
            allowed.add(scope+suffix);
        java.util.Iterator<String> keys=envelope.keys();
        while(keys.hasNext()){
            String key=keys.next();
            if(!allowed.contains(key) || !(envelope.get(key) instanceof String))
                throw new IllegalArgumentException("Invalid snapshot slot");
            String original=envelope.getString(key);

            Object value=new org.json.JSONTokener(original).nextValue();
            boolean array=value instanceof org.json.JSONArray;
            org.json.JSONObject data;
            if(array) data=new org.json.JSONObject().put("txs",value);
            else if(value instanceof org.json.JSONObject) data=(org.json.JSONObject)value;
            else throw new IllegalArgumentException("Invalid financial snapshot");
            if(data.optJSONArray("txs")==null) throw new IllegalArgumentException("Missing ledger in snapshot");
            if(!hydrate&&!original.contains("\"photo\"")&&!original.contains("\\u"))continue;
            org.json.JSONObject result=hydrate?hydratePhotos(db,scope,data):detachPhotos(db,scope,data);
            // Do not normalize untouched recovery JSON unnecessarily.
            if(!result.toString().equals(data.toString()))
                envelope.put(key,array?result.getJSONArray("txs").toString():result.toString());
        }
        return envelope.toString();
    }
    private static void checkScope(String scope) {
        if (!"kassa_pro_v2".equals(scope) && !"kassa_pro_v2_demo".equals(scope))
            throw new IllegalArgumentException("Invalid finance scope");
    }
    private static String readSnapshot(SQLiteDatabase db,String scope) {
        // Read bounded BLOB slices so large histories do not exceed CursorWindow limits.
        int size;
        try (Cursor c=db.rawQuery("SELECT length(payload) FROM snapshots WHERE scope=?",new String[]{scope})) {
            if(!c.moveToFirst()) return null;
            size=c.getInt(0);
        }
        byte[] bytes=new byte[size];
        for(long offset=1;offset<=size;offset+=CHUNK) {
            try(Cursor c=db.rawQuery("SELECT substr(payload,?,?) FROM snapshots WHERE scope=?",
                    new String[]{Long.toString(offset),Integer.toString(CHUNK),scope})) {
                if(!c.moveToFirst()) throw new IllegalStateException("Missing snapshot");
                byte[] part=c.getBlob(0);
                if(part==null||part.length!=Math.min((long)CHUNK,size-offset+1))
                    throw new IllegalStateException("Incomplete snapshot");
                System.arraycopy(part,0,bytes,(int)(offset-1),part.length);
            }
        }
        return new String(bytes,StandardCharsets.UTF_8);
    }
    public synchronized String read(String scope) {
        checkScope(scope);
        SQLiteDatabase db=getReadableDatabase();
        db.beginTransaction();
        try {
            String result=readSnapshot(db,scope);
            db.setTransactionSuccessful();
            return result;
        } finally { db.endTransaction(); }
    }
    // Atomically migrate the live ledger and every recovery slot.
    synchronized boolean migratePhotoSnapshot(String scope,String expected) throws org.json.JSONException {
        checkScope(scope);
        if(expected==null) throw new IllegalArgumentException("Migration requires an existing snapshot");
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            String current=readSnapshot(db,scope);
            if(!Objects.equals(current,expected)) return false;
            String next=transformPhotoEnvelope(db,scope,current,false);
            // Verify that all detached references can be reconstructed before replacing the ledger.
            verifyReferences(db,scope,null,next);
            ContentValues row=new ContentValues();
            row.put("scope",scope);row.put("payload",next.getBytes(StandardCharsets.UTF_8));
            if(db.update("snapshots",row,"scope=?",new String[]{scope})!=1)
                throw new IllegalStateException("Migration write failed");
            db.setTransactionSuccessful();
            return true;
        } finally { db.endTransaction(); }
    }
    private static java.util.Map<String,String> referenceChecksums(String raw) throws org.json.JSONException {
        java.util.Map<String,String> refs=new java.util.HashMap<>();
        if(raw==null || (!raw.contains("photoRef")&&!raw.contains("\\u"))) return refs;
        org.json.JSONObject envelope=new org.json.JSONObject(raw);
        java.util.Iterator<String> keys=envelope.keys();
        while(keys.hasNext()){
            String slot=envelope.getString(keys.next());
            if(!slot.contains("photoRef")&&!slot.contains("\\u"))continue;
            try(android.util.JsonReader r=new android.util.JsonReader(new java.io.StringReader(slot))){
                if(r.peek()==android.util.JsonToken.BEGIN_ARRAY) scanRows(r,refs);
                else{
                    boolean ledger=false;r.beginObject();
                    while(r.hasNext()){
                        if("txs".equals(r.nextName())){scanRows(r,refs);ledger=true;}
                        else r.skipValue();
                    }
                    r.endObject();
                    if(!ledger)throw new IllegalArgumentException("Missing ledger");
                }
            }catch(java.io.IOException e){throw new IllegalArgumentException("Invalid snapshot",e);}
        }
        return refs;
    }
    // Do not allocate a second object graph for every ledger and recovery slot.
    private static void scanRows(android.util.JsonReader r,java.util.Map<String,String> refs)
            throws java.io.IOException {
        r.beginArray();
        while(r.hasNext()){
            r.beginObject();
            while(r.hasNext()){
                if(!"smartScan".equals(r.nextName())){r.skipValue();continue;}
                String digest=null,checksum=null;boolean inline=false;r.beginObject();
                while(r.hasNext()){
                    String key=r.nextName();
                    if("photoRef".equals(key))digest=r.nextString();
                    else if("checksum".equals(key))checksum=r.nextString();
                    else{if("photo".equals(key))inline=true;r.skipValue();}
                }
                r.endObject();
                if(digest==null)continue;
                if(inline||!digest.matches("[0-9a-f]{64}")||checksum==null||!checksum.matches("[0-9a-f]{1,8}"))
                    throw new IllegalArgumentException("Invalid attachment reference");
                String prior=refs.put(digest,checksum);
                if(prior!=null&&!prior.equals(checksum))throw new IllegalArgumentException("Conflicting receipt checksums");
            }
            r.endObject();
        }
        r.endArray();
    }
    private static void verifyReferences(SQLiteDatabase db,String scope,String before,String after)
            throws org.json.JSONException {
        java.util.Map<String,String> trusted=referenceChecksums(before);
        java.util.Set<String> present=new java.util.HashSet<>();
        if(!trusted.isEmpty())try(Cursor c=db.rawQuery("SELECT digest FROM receipt_photos WHERE scope=? AND length(jpeg)>=4",new String[]{scope})){
            while(c.moveToNext())present.add(c.getString(0));
        }
        for(java.util.Map.Entry<String,String> entry:referenceChecksums(after).entrySet()){
            String digest=entry.getKey(),checksum=entry.getValue();
            if(checksum.equals(trusted.get(digest))){
                // Unchanged references need only an existence check on ordinary saves.
                // Full digest verification happens on explicit read/export.
                if(!present.contains(digest))throw new IllegalStateException("Missing receipt attachment");
            }else{
                byte[] jpeg=readPhoto(db,scope,digest);
                if(jpeg==null || !checksum.equals(legacyChecksum("data:image/jpeg;base64,"+
                    android.util.Base64.encodeToString(jpeg,android.util.Base64.NO_WRAP))))
                    throw new IllegalStateException("Invalid receipt attachment");
            }
        }
    }
    // SQLite can roll back a failed write itself (SQLITE_FULL). Android may then
    // throw a secondary rollback error. Preserve the original failure, never
    // suppress an error during an otherwise successful commit.
    private static void finishTransaction(SQLiteDatabase db,Throwable failure){
        try { db.endTransaction(); }
        catch(RuntimeException rollback){
            if(failure==null)throw rollback;
            failure.addSuppressed(rollback);
        }
    }
    // Returns the exact committed compact snapshot, or null on a stale write.
    synchronized String compareAndSetDetached(String scope,String expected,String next) throws org.json.JSONException {
        checkScope(scope);
        if(next==null) throw new IllegalArgumentException("Snapshot cannot be null");
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        Throwable failure=null;
        try {
            String current=readSnapshot(db,scope);
            if(!Objects.equals(current,expected)) return null;
            String compact=(next.contains("\\\"photo\\\"")||next.contains("\\u"))?transformPhotoEnvelope(db,scope,next,false):next;
            verifyReferences(db,scope,current,compact);
            ContentValues row=new ContentValues();
            row.put("scope",scope);row.put("payload",compact.getBytes(StandardCharsets.UTF_8));
            if(db.insertWithOnConflict("snapshots",null,row,SQLiteDatabase.CONFLICT_REPLACE)==-1)
                throw new IllegalStateException("Snapshot write failed");
            db.setTransactionSuccessful();
            return compact;
        } catch(RuntimeException | org.json.JSONException | Error e){
            failure=e;throw e;
        } finally {finishTransaction(db,failure);}
    }
    synchronized String stagePhoto(String scope,String encoded,String digest){
        checkScope(scope);
        if(encoded.length()>700000)throw new IllegalArgumentException();
        byte[] jpeg=android.util.Base64.decode(encoded,android.util.Base64.NO_WRAP);
        if(!photoDigest(jpeg).equals(digest))throw new IllegalArgumentException("Invalid archive photo");
        return putPhoto(getWritableDatabase(),scope,jpeg);
    }
    synchronized String stats(String scope,long temp) throws org.json.JSONException {
        checkScope(scope);
        SQLiteDatabase db=getReadableDatabase();
        long ledger=android.database.DatabaseUtils.longForQuery(db,"SELECT length(payload) FROM snapshots WHERE scope=?",new String[]{scope});
        long images=android.database.DatabaseUtils.longForQuery(db,"SELECT coalesce(sum(length(jpeg)),0) FROM receipt_photos WHERE scope=?",new String[]{scope});
        return new org.json.JSONObject().put("ledger",ledger).put("images",images).put("temp",temp).toString();
    }
    synchronized int collect(String scope,String expected,String pinned) throws org.json.JSONException {
        checkScope(scope);
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try{
            String raw=readSnapshot(db,scope);
            if(raw==null||!raw.equals(expected))throw new IllegalStateException("Stale cleanup");
            org.json.JSONObject envelope=new org.json.JSONObject(raw);
            if(!envelope.has(scope))throw new IllegalStateException();
            java.util.Set<String> keep=new java.util.HashSet<>(referenceChecksums(raw).keySet());
            org.json.JSONArray extra=new org.json.JSONArray(pinned);
            for(int i=0;i<extra.length();i++)keep.add(extra.getString(i));
            java.util.List<String> unused=new java.util.ArrayList<>();
            try(Cursor c=db.rawQuery("SELECT digest FROM receipt_photos WHERE scope=?",new String[]{scope})){
                while(c.moveToNext())if(!keep.contains(c.getString(0)))unused.add(c.getString(0));
            }
            for(String id:unused)db.delete("receipt_photos","scope=? AND digest=?",new String[]{scope,id});
            db.setTransactionSuccessful();
            return unused.size();
        }finally{db.endTransaction();}
    }
    synchronized String readReceiptPhoto(String scope,String digest,String checksum){
        checkScope(scope);
        byte[] jpeg=readPhoto(getReadableDatabase(),scope,digest);
        if(jpeg==null) throw new IllegalStateException("Missing receipt attachment");
        String photo="data:image/jpeg;base64,"+android.util.Base64.encodeToString(jpeg,android.util.Base64.NO_WRAP);
        if(!legacyChecksum(photo).equals(checksum)) throw new IllegalStateException("Receipt checksum mismatch");
        return photo;
    }
    public synchronized boolean compareAndSet(String scope,String expected,String next) {
        checkScope(scope);
        if(next==null) throw new IllegalArgumentException("Snapshot cannot be null");
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        Throwable failure=null;
        try {
            String current=readSnapshot(db,scope);
            if(!Objects.equals(current,expected)) return false;
            ContentValues row=new ContentValues();
            row.put("scope",scope);
            row.put("payload",next.getBytes(StandardCharsets.UTF_8));
            if(db.insertWithOnConflict("snapshots",null,row,SQLiteDatabase.CONFLICT_REPLACE)==-1)
                throw new IllegalStateException("Snapshot write failed");
            db.setTransactionSuccessful();
            return true;
        } catch(RuntimeException | Error e){
            failure=e;throw e;
        } finally {finishTransaction(db,failure);}
    }
}
