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
    @Test(expected=IllegalArgumentException.class) public void invalidScopeRejected() {
        store.read("arbitrary");
    }
}
