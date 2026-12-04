package ru.kassapro.personal;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

/** Two separate instrumentation invocations around an actual adb install -r. */
@RunWith(AndroidJUnit4.class)
public class ApkUpgradeTest {
    private static final String KEY="kassa_pro_v2";
    private static final String DEMO=KEY+"_demo";
    private static final long RECEIPT=1700000000000L;
    private static final String PERSONAL="{\"txs\":[{\"id\":\"upgrade-1\",\"type\":\"inc\",\"sum\":54321.25,\"cat\":\"Зарплата\",\"date\":\"2026-01-15\",\"note\":\"Проверка обновления\"}],\"accounts\":[{\"id\":\"upgrade-account\",\"kind\":\"cash\",\"name\":\"Карта\",\"cur\":\"₽\",\"start\":1234}],\"settings\":{\"cur\":\"₽\",\"proSimple\":true,\"proFont\":\"large\"},\"extension\":{\"keep\":true}}";
    private static final String DEMO_DATA="{\"txs\":[],\"extension\":{\"demo\":true}}";

    private Context fixture(String phase,int version) throws Exception {
        assumeTrue(phase.equals(InstrumentationRegistry.getArguments().getString("upgradePhase")));
        Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("ru.kassapro.personal.beta",context.getPackageName());
        assertTrue((context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE)!=0);
        assertTrue(Build.HARDWARE.contains("ranchu")||Build.HARDWARE.contains("goldfish"));
        assertEquals(version,context.getPackageManager().getPackageInfo(context.getPackageName(),0).versionCode);
        return context;
    }
    private WebView findWeb(View view){
        if(view instanceof WebView)return (WebView)view;
        if(view instanceof ViewGroup){
            ViewGroup group=(ViewGroup)view;
            for(int i=0;i<group.getChildCount();i++){WebView found=findWeb(group.getChildAt(i));if(found!=null)return found;}
        }
        return null;
    }
    private String evaluate(ActivityScenario<MainActivity> scenario,String js) throws Exception {
        CountDownLatch done=new CountDownLatch(1);
        AtomicReference<String> result=new AtomicReference<>();
        scenario.onActivity(activity->{
            WebView web=findWeb(activity.getWindow().getDecorView());
            assertNotNull(web);
            web.evaluateJavascript(js,value->{result.set(value);done.countDown();});
        });
        assertTrue("JS timed out",done.await(10,TimeUnit.SECONDS));
        return result.get();
    }
    private void ready(ActivityScenario<MainActivity> scenario) throws Exception {
        long end=SystemClock.elapsedRealtime()+45000;
        while(SystemClock.elapsedRealtime()<end){
            if("true".equals(evaluate(scenario,"Boolean(window.KassaFinance && window.KassaAndroid && document.querySelector('#proDashboard')?.children.length)")))return;
            SystemClock.sleep(300);
        }
        fail("Finance UI did not load");
    }
    @Test public void seed() throws Exception {
        Context context=fixture("seed",101);
        try(FinanceSnapshotStore store=new FinanceSnapshotStore(context)){
            assertNull(store.read(KEY));
            assertNull(store.read(DEMO));
            String photo="data:image/jpeg;base64,/9gBA//Z";
            int hash=0x811c9dc5;
            for(int i=0;i<photo.length();i++)hash=(hash^photo.charAt(i))*16777619;
            JSONObject source=new JSONObject(PERSONAL);
            source.getJSONArray("txs").put(new JSONObject().put("id","upgrade-photo").put("type","exp")
                .put("sum",1).put("date","2026-01-01").put("smartScan",new JSONObject()
                .put("items",new org.json.JSONArray()).put("photo",photo).put("checksum",Integer.toHexString(hash))));
            JSONObject personal=new JSONObject().put(KEY,source.toString()).put(KEY+"_before_transfer",PERSONAL);
            assertTrue(store.compareAndSet(KEY,null,personal.toString()));
            assertTrue(store.compareAndSet(DEMO,null,new JSONObject().put(DEMO,DEMO_DATA).toString()));
        }
        assertTrue(context.getSharedPreferences("kassa_backup_receipt",Context.MODE_PRIVATE).edit().putLong("last_saved_at",RECEIPT).commit());
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            ready(scenario);
            assertEquals("true",evaluate(scenario,"DB.txs.some(t=>t.id==='upgrade-1')"));
            assertEquals("true",evaluate(scenario,"(function(){DB.settings.upgradeFixture=true;return save()})()"));
        }
    }
    @Test public void verify() throws Exception {
        Context context=fixture("verify",102);
        try(FinanceSnapshotStore store=new FinanceSnapshotStore(context)){
            JSONObject snapshot=new JSONObject(store.read(KEY));
            JSONObject db=new JSONObject(snapshot.getString(KEY));
            JSONObject tx=db.getJSONArray("txs").getJSONObject(0);
            assertEquals("upgrade-1",tx.getString("id"));
            JSONObject scan=db.getJSONArray("txs").getJSONObject(1).getJSONObject("smartScan");
            assertFalse(scan.has("photo"));
            assertEquals("data:image/jpeg;base64,/9gBA//Z",store.readReceiptPhoto(KEY,scan.getString("photoRef"),scan.getString("checksum")));
            assertEquals(54321.25,tx.getDouble("sum"),0.001);
            assertEquals("upgrade-account",db.getJSONArray("accounts").getJSONObject(0).getString("id"));
            assertTrue(db.getJSONObject("settings").getBoolean("upgradeFixture"));
            assertTrue(db.getJSONObject("settings").getBoolean("proSimple"));
            assertEquals("large",db.getJSONObject("settings").getString("proFont"));
            assertTrue(db.getJSONObject("extension").getBoolean("keep"));
            assertEquals(PERSONAL,snapshot.getString(KEY+"_before_transfer"));
            assertEquals(DEMO_DATA,new JSONObject(store.read(DEMO)).getString(DEMO));
        }
        assertEquals(RECEIPT,context.getSharedPreferences("kassa_backup_receipt",Context.MODE_PRIVATE).getLong("last_saved_at",0));
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            ready(scenario);
            assertEquals("true",evaluate(scenario,"DB.txs.some(t=>t.id==='upgrade-1'&&t.sum===54321.25)"));
            assertEquals("true",evaluate(scenario,"DB.settings.upgradeFixture===true && DB.settings.proSimple===true"));
            assertEquals("true",evaluate(scenario,"KassaAndroid.lastBackupSavedAt()===1700000000000"));
        }
    }
}
