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
    @Test(expected=IllegalArgumentException.class) public void invalidScopeRejected() {
        store.read("arbitrary");
    }
}
