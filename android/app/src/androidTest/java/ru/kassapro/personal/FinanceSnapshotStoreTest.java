package ru.kassapro.personal;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class FinanceSnapshotStoreTest {
    private static final String REAL = "kassa_pro_v2", DEMO = "kassa_pro_v2_demo";
    private Context context;
    private FinanceSnapshotStore store;
    private boolean fixtureAllowed;
    @Before public void open() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertTrue(context.getPackageName().endsWith(".beta"));
        assertTrue((context.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        assertTrue("Emulator-only destructive fixture", android.os.Build.HARDWARE.contains("ranchu") || android.os.Build.HARDWARE.contains("goldfish"));
        fixtureAllowed = true;
        context.deleteDatabase("kassa_finance.db");
        store = new FinanceSnapshotStore(context);
    }
    @After public void close() {
        if (store != null) store.close();
        if (fixtureAllowed) context.deleteDatabase("kassa_finance.db");
    }
    @Test public void fiftyThousandEntriesAndOneThousandJpegs() throws Exception {
        android.graphics.Bitmap sheet=android.graphics.Bitmap.createBitmap(400,800,android.graphics.Bitmap.Config.ARGB_8888);
        android.graphics.Canvas canvas=new android.graphics.Canvas(sheet);
        canvas.drawColor(android.graphics.Color.WHITE);
        android.graphics.Paint ink=new android.graphics.Paint();
        ink.setColor(android.graphics.Color.BLACK);ink.setTextSize(19);
        for(int i=0;i<20;i++)canvas.drawText("Молоко 2 x 50.00 = 100.00",30,30+33*i,ink);
        canvas.drawText("ИТОГО 2000.00",30,730,ink);
        java.io.ByteArrayOutputStream sample=new java.io.ByteArrayOutputStream();
        sheet.compress(android.graphics.Bitmap.CompressFormat.JPEG,70,sample);sheet.recycle();
        byte[] input=sample.toByteArray();
        byte[] jpeg=new byte[input.length+6];jpeg[0]=-1;jpeg[1]=-40;jpeg[2]=-1;jpeg[3]=-2;jpeg[5]=4;
        System.arraycopy(input,2,jpeg,8,input.length-2);
        StringBuilder rows=new StringBuilder("{\"txs\":[");
        android.database.sqlite.SQLiteDatabase db=store.getWritableDatabase();
        db.beginTransaction();
        try {
            for(int i=0;i<50000;i++){
                if(i>0)rows.append(',');
                rows.append("{\"date\":\"2026-12-01\",\"type\":\"exp\",\"sum\":2000,\"id\":\"").append(i).append("\"");
                if(i<1000){
                    jpeg[6]=(byte)(i>>8);jpeg[7]=(byte)i;
                    String digest=FinanceSnapshotStore.putPhoto(db,REAL,jpeg);
                    String data="data:image/jpeg;base64,"+android.util.Base64.encodeToString(jpeg,android.util.Base64.NO_WRAP);
                    int hash=0x811c9dc5;
                    for(int k=0;k<data.length();k++)hash=(hash^data.charAt(k))*16777619;
                    rows.append(",\"smartScan\":{\"items\":[],\"photoRef\":\"").append(digest)
                        .append("\",\"checksum\":\"").append(Integer.toHexString(hash)).append("\"}");
                }
                rows.append("}");
            }
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
        String ledger=rows.append("]}").toString();
        String first=new org.json.JSONObject().put(REAL,ledger).toString();
        assertEquals(first,store.compareAndSetDetached(REAL,null,first));
        String edited=ledger.replaceFirst("2000","2500");
        String second=new org.json.JSONObject().put(REAL,edited).put(REAL+"_last_good",ledger).toString();
        assertEquals(second,store.compareAndSetDetached(REAL,first,second));
        store.close();store=new FinanceSnapshotStore(context);
        assertEquals(second,store.read(REAL));
        assertEquals(1000L*jpeg.length,new org.json.JSONObject(store.stats(REAL,0)).getLong("images"));
    }
    @Test public void initialWriteAndReopen() {
        assertNull(store.read(REAL));
        assertTrue(store.compareAndSet(REAL,null,"{\"data\":\"проверка\"}"));
        store.close();
        store = new FinanceSnapshotStore(context);
        assertEquals("{\"data\":\"проверка\"}",store.read(REAL));
        assertFalse(store.compareAndSet(REAL,null,"overwrite"));
    }
    @Test public void staleCompareAndSetIsRejected() {
        assertTrue(store.compareAndSet(REAL,null,"old"));
        assertTrue(store.compareAndSet(REAL,"old","new"));
        assertFalse(store.compareAndSet(REAL,"old","stale"));
        assertEquals("new",store.read(REAL));
    }
    @Test public void demoIsolation() {
        assertTrue(store.compareAndSet(REAL,null,"personal"));
        assertTrue(store.compareAndSet(DEMO,null,"demo"));
        assertEquals("personal",store.read(REAL));
        assertEquals("demo",store.read(DEMO));
    }
    @Test public void largeUtf8Snapshot() {
        String payload = "а🔑€".repeat(500000);
        assertTrue(store.compareAndSet(REAL,null,payload));
        assertEquals(payload,store.read(REAL));
        assertTrue(store.compareAndSet(REAL,payload,"updated"));
        assertEquals("updated",store.read(REAL));
    }
    @Test public void binaryPhotosDeduplicateAndIsolate() {
        byte[] jpeg={(byte)255,(byte)216,1,2,(byte)255,(byte)217};
        android.database.sqlite.SQLiteDatabase db=store.getWritableDatabase();
        String id=FinanceSnapshotStore.putPhoto(db,REAL,jpeg);
        assertEquals(id,FinanceSnapshotStore.putPhoto(db,REAL,jpeg));
        assertArrayEquals(jpeg,FinanceSnapshotStore.readPhoto(db,REAL,id));
        assertNull(FinanceSnapshotStore.readPhoto(db,DEMO,id));
        try(android.database.Cursor c=db.rawQuery("SELECT count(*) FROM receipt_photos",null)){
            assertTrue(c.moveToFirst());assertEquals(1,c.getInt(0));
        }
        store.close();store=new FinanceSnapshotStore(context);
        assertArrayEquals(jpeg,FinanceSnapshotStore.readPhoto(store.getReadableDatabase(),REAL,id));
    }
    @Test public void upgradePreservesLegacySnapshot() {
        store.close();
        context.deleteDatabase("kassa_finance.db");
        android.database.sqlite.SQLiteDatabase old=context.openOrCreateDatabase("kassa_finance.db",0,null);
        old.execSQL("CREATE TABLE snapshots (scope TEXT PRIMARY KEY NOT NULL, payload BLOB NOT NULL)");
        old.execSQL("INSERT INTO snapshots VALUES (?,?)",new Object[]{REAL,"legacy".getBytes(java.nio.charset.StandardCharsets.UTF_8)});
        old.setVersion(1);old.close();
        store=new FinanceSnapshotStore(context);
        assertEquals("legacy",store.read(REAL));
        assertTrue(store.compareAndSet(REAL,"legacy","updated"));
    }
    @Test public void stageLegacyPhotoAndRollback() throws Exception {
        android.database.sqlite.SQLiteDatabase db=store.getWritableDatabase();
        byte[] jpeg={(byte)255,(byte)216,1,2,(byte)255,(byte)217};
        String photo="data:image/jpeg;base64,"+android.util.Base64.encodeToString(jpeg,android.util.Base64.NO_WRAP);
        int hash=0x811c9dc5;
        for(int i=0;i<photo.length();i++) hash=(hash^photo.charAt(i))*0x01000193;
        org.json.JSONObject scan=new org.json.JSONObject().put("photo",photo).put("checksum",Integer.toHexString(hash));
        org.json.JSONObject original=new org.json.JSONObject().put("txs",new org.json.JSONArray().put(new org.json.JSONObject().put("smartScan",scan)));
        String id;
        db.beginTransaction();
        try {
            org.json.JSONObject migrated=FinanceSnapshotStore.detachPhotos(db,REAL,original);
            org.json.JSONObject item=migrated.getJSONArray("txs").getJSONObject(0).getJSONObject("smartScan");
            id=item.getString("photoRef");
            assertFalse(item.has("photo"));
            assertEquals(photo,scan.getString("photo"));
            assertArrayEquals(jpeg,FinanceSnapshotStore.readPhoto(db,REAL,id));
        } finally { db.endTransaction(); }
        assertNull(FinanceSnapshotStore.readPhoto(db,REAL,id));
        scan.put("checksum","wrong");
        db.beginTransaction();
        try {
            try { FinanceSnapshotStore.detachPhotos(db,REAL,original);fail("Corrupt attachment accepted"); }
            catch(IllegalArgumentException expected) { }
        } finally { db.endTransaction(); }
    }
    @Test public void exportRoundTripAndMissingAttachment() throws Exception {
        android.database.sqlite.SQLiteDatabase db=store.getWritableDatabase();
        byte[] jpeg={(byte)255,(byte)216,1,2,(byte)255,(byte)217};
        String photo="data:image/jpeg;base64,"+android.util.Base64.encodeToString(jpeg,android.util.Base64.NO_WRAP);
        int hash=0x811c9dc5;
        for(int i=0;i<photo.length();i++) hash=(hash^photo.charAt(i))*0x01000193;
        org.json.JSONObject scan=new org.json.JSONObject().put("photo",photo).put("checksum",Integer.toHexString(hash));
        org.json.JSONObject original=new org.json.JSONObject().put("txs",new org.json.JSONArray().put(new org.json.JSONObject().put("id","receipt1").put("smartScan",scan)));
        db.beginTransaction();
        try {
            org.json.JSONObject detached=FinanceSnapshotStore.detachPhotos(db,REAL,original);
            org.json.JSONObject exported=FinanceSnapshotStore.hydratePhotos(db,REAL,detached);
            org.json.JSONObject restored=exported.getJSONArray("txs").getJSONObject(0).getJSONObject("smartScan");
            assertEquals(photo,restored.getString("photo"));
            assertEquals(scan.getString("checksum"),restored.getString("checksum"));
            assertFalse(restored.has("photoRef"));
            org.json.JSONObject ref=detached.getJSONArray("txs").getJSONObject(0).getJSONObject("smartScan");
            assertFalse(ref.has("photo"));
            String digest=ref.getString("photoRef");
            try { FinanceSnapshotStore.hydratePhotos(db,DEMO,detached);fail("Cross-scope export accepted"); }
            catch(IllegalStateException expected) { }
            db.execSQL("UPDATE receipt_photos SET jpeg=? WHERE scope=? AND digest=?",new Object[]{new byte[]{1,2,3},REAL,digest});
            try { FinanceSnapshotStore.hydratePhotos(db,REAL,detached);fail("Corrupt binary accepted"); }
            catch(IllegalStateException expected) { }
            db.delete("receipt_photos","scope=? AND digest=?",new String[]{REAL,digest});
            try { FinanceSnapshotStore.hydratePhotos(db,REAL,detached);fail("Missing photo accepted"); }
            catch(IllegalStateException expected) { }
        } finally { db.endTransaction(); }
    }
    @Test public void migrateAllRecoverySlotsAtomically() throws Exception {
        byte[] jpeg={(byte)255,(byte)216,1,2,(byte)255,(byte)217};
        String photo="data:image/jpeg;base64,"+android.util.Base64.encodeToString(jpeg,android.util.Base64.NO_WRAP);
        int hash=0x811c9dc5;
        for(int i=0;i<photo.length();i++) hash=(hash^photo.charAt(i))*0x01000193;
        org.json.JSONObject scan=new org.json.JSONObject().put("photo",photo).put("checksum",Integer.toHexString(hash));
        org.json.JSONArray txs=new org.json.JSONArray().put(new org.json.JSONObject().put("id","receipt1").put("smartScan",scan));
        String ledger=new org.json.JSONObject().put("txs",txs).toString();
        org.json.JSONObject envelope=new org.json.JSONObject();
        String[] suffixes={"","_last_good","_before_restore","_before_transfer","_before_bank_import"};
        for(String suffix:suffixes) envelope.put(REAL+suffix,suffix.equals("_before_transfer")?txs.toString():ledger);
        String original=envelope.toString();
        assertTrue(store.compareAndSet(REAL,null,original));
        assertFalse(store.migratePhotoSnapshot(REAL,"stale"));
        assertEquals(original,store.read(REAL));
        assertTrue(store.migratePhotoSnapshot(REAL,original));
        String migrated=store.read(REAL);
        assertFalse(migrated.contains("data:image"));
        assertTrue(migrated.contains("photoRef"));
        android.database.sqlite.SQLiteDatabase db=store.getWritableDatabase();
        db.beginTransaction();
        try {
            String hydrated=FinanceSnapshotStore.transformPhotoEnvelope(db,REAL,migrated,true);
            org.json.JSONObject restored=new org.json.JSONObject(hydrated);
            // JSON field order may change when photo is detached and restored.
            for(String suffix:suffixes) {
                String before=envelope.getString(REAL+suffix),after=restored.getString(REAL+suffix);
                org.json.JSONArray left=suffix.equals("_before_transfer")?new org.json.JSONArray(before):new org.json.JSONObject(before).getJSONArray("txs");
                org.json.JSONArray right=suffix.equals("_before_transfer")?new org.json.JSONArray(after):new org.json.JSONObject(after).getJSONArray("txs");
                assertEquals(left.length(),right.length());
                assertEquals(left.getJSONObject(0).getString("id"),right.getJSONObject(0).getString("id"));
                org.json.JSONObject restoredScan=right.getJSONObject(0).getJSONObject("smartScan");
                assertEquals(photo,restoredScan.getString("photo"));
                assertEquals(scan.getString("checksum"),restoredScan.getString("checksum"));
                assertFalse(restoredScan.has("photoRef"));
            }
            try(android.database.Cursor c=db.rawQuery("SELECT count(*) FROM receipt_photos WHERE scope=?",new String[]{REAL})){
                assertTrue(c.moveToFirst());assertEquals(1,c.getInt(0));
            }
        } finally {db.endTransaction();}
        // A bad recovery slot must leave the entire demo snapshot unchanged.
        envelope=new org.json.JSONObject().put(DEMO,ledger).put(DEMO+"_last_good","broken");
        String bad=envelope.toString();
        assertTrue(store.compareAndSet(DEMO,null,bad));
        try {store.migratePhotoSnapshot(DEMO,bad);fail("Invalid recovery accepted");}
        catch(org.json.JSONException|IllegalArgumentException expected){}
        assertEquals(bad,store.read(DEMO));
        try(android.database.Cursor c=db.rawQuery("SELECT count(*) FROM receipt_photos WHERE scope=?",new String[]{DEMO})){
            assertTrue(c.moveToFirst());assertEquals(0,c.getInt(0));
        }
    }
    @Test public void detachedWritesAndLazyReadsPreserveAtomicity() throws Exception {
        byte[] jpeg={(byte)255,(byte)216,1,2,(byte)255,(byte)217};
        String photo="data:image/jpeg;base64,"+android.util.Base64.encodeToString(jpeg,android.util.Base64.NO_WRAP);
        int hash=0x811c9dc5;
        for(int i=0;i<photo.length();i++) hash=(hash^photo.charAt(i))*0x01000193;
        String checksum=Integer.toHexString(hash);
        org.json.JSONObject scan=new org.json.JSONObject().put("photo",photo).put("checksum",checksum);
        org.json.JSONObject tx=new org.json.JSONObject().put("id","receipt1").put("smartScan",scan);
        org.json.JSONObject ledger=new org.json.JSONObject().put("txs",new org.json.JSONArray().put(tx));
        String raw=new org.json.JSONObject().put(REAL,ledger.toString()).toString();
        String compact=store.compareAndSetDetached(REAL,null,raw);
        assertNotNull(compact);
        assertEquals(compact,store.read(REAL));
        assertFalse(compact.contains("data:image"));
        assertNull(store.compareAndSetDetached(REAL,null,raw));
        org.json.JSONObject envelope=new org.json.JSONObject(compact);
        ledger=new org.json.JSONObject(envelope.getString(REAL));
        scan=ledger.getJSONArray("txs").getJSONObject(0).getJSONObject("smartScan");
        String digest=scan.getString("photoRef");
        assertEquals(photo,store.readReceiptPhoto(REAL,digest,checksum));
        ledger.put("settings",new org.json.JSONObject().put("test",true));
        envelope.put(REAL,ledger.toString());
        String updated=store.compareAndSetDetached(REAL,compact,envelope.toString());
        assertNotNull(updated);assertFalse(updated.contains("data:image"));
        scan.put("photoRef","a".repeat(64));
        envelope.put(REAL,ledger.toString());
        try {store.compareAndSetDetached(REAL,updated,envelope.toString());fail("Missing reference accepted");}
        catch(IllegalStateException expected){}
        assertEquals(updated,store.read(REAL));
        try {store.readReceiptPhoto(DEMO,digest,checksum);fail("Cross-scope read accepted");}
        catch(IllegalStateException expected){}
        try {store.readReceiptPhoto(REAL,digest,"0");fail("Bad checksum accepted");}
        catch(IllegalStateException expected){}
    }
    @Test public void fullDatabaseRollsBackSnapshotAndRecoveryCopies() throws Exception {
        String ledger="{\"txs\":[{\"id\":\"old\",\"type\":\"inc\",\"sum\":100,\"date\":\"2026-12-01\"}]}";
        String old=new org.json.JSONObject().put(REAL,ledger).put(REAL+"_last_good",ledger).put(REAL+"_before_restore",ledger).toString();
        assertEquals(old,store.compareAndSetDetached(REAL,null,old));
        android.database.sqlite.SQLiteDatabase db=store.getWritableDatabase();
        long originalLimit=db.getMaximumSize();
        long pages;
        try(android.database.Cursor c=db.rawQuery("PRAGMA page_count",null)){
            assertTrue(c.moveToFirst());pages=c.getLong(0);
        }
        // Constrain the test database, not the device filesystem.
        // A large replacement must require more pages than the existing file.
        db.setMaximumSize((pages+2)*db.getPageSize());
        try{
            String large=new org.json.JSONObject().put("txs",new org.json.JSONArray()).put("fixture","x".repeat(2_000_000)).toString();
            String replacement=new org.json.JSONObject().put(REAL,large).put(REAL+"_last_good",ledger).put(REAL+"_before_restore",ledger).toString();
            try {
                store.compareAndSetDetached(REAL,old,replacement);
                fail("Expected SQLITE_FULL while writing a larger snapshot");
            } catch(android.database.sqlite.SQLiteFullException expected) {
                // SQLite rolls back the transaction, including the recovery slots.
            } catch(IllegalStateException expected) {
                assertEquals("Snapshot write failed",expected.getMessage());
            }
            assertEquals(old,store.read(REAL));
        } finally {db.setMaximumSize(originalLimit);}
        store.close();store=new FinanceSnapshotStore(context);
        assertEquals(old,store.read(REAL));
        String updated=new org.json.JSONObject(old).put(REAL,new org.json.JSONObject(ledger).put("retry",true).toString()).toString();
        assertEquals(updated,store.compareAndSetDetached(REAL,old,updated));
        assertEquals(updated,store.read(REAL));
    }
    @Test(expected=IllegalArgumentException.class) public void invalidScopeRejected() {
        store.read("arbitrary");
    }
}
