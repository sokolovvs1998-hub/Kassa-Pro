package ru.kassapro.personal;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.Before;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class WebViewMigrationTest {
    private static final String HOME = "https://appassets.androidplatform.net/assets/index.html";
    private static final String KEY = "kassa_pro_v2";
    private static final String DEMO = KEY + "_demo";
    private static final String ORIGINAL = "{\"txs\":[{\"id\":\"fixture-1\",\"type\":\"inc\",\"sum\":12345.67,\"cat\":\"Зарплата\",\"date\":\"2026-01-15\",\"note\":\"Проверка 🔑\",\"extra\":\"retain\"}],\"accounts\":[{\"id\":\"sav-1\",\"kind\":\"sav\",\"name\":\"Копилка\",\"cur\":\"₽\",\"start\":10},{\"id\":\"inv-1\",\"kind\":\"inv\",\"name\":\"Инвестиции\",\"cur\":\"₽\",\"start\":0}],\"settings\":{\"cur\":\"₽\"},\"extension\":{\"keep\":true}}";
    private static final String DEMO_ORIGINAL = "{\"txs\":[],\"extension\":{\"demo\":true}}";
    private Context context;
    private boolean fixtureAllowed;

    @Before public void setup() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertTrue(context.getPackageName().endsWith(".beta"));
        assertTrue((context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        assertTrue("Emulator-only migration fixture", Build.HARDWARE.contains("ranchu") || Build.HARDWARE.contains("goldfish"));
        fixtureAllowed = true;
        context.deleteDatabase("kassa_finance.db");
        context.getSharedPreferences("kassa_security",Context.MODE_PRIVATE).edit().clear().commit();
        context.getSharedPreferences("kassa_backup_receipt",Context.MODE_PRIVATE).edit().clear().commit();
    }
    @After public void cleanup() {
        if(fixtureAllowed) context.deleteDatabase("kassa_finance.db");
    }

    private void seedWebView() throws Exception {
        CountDownLatch done=new CountDownLatch(1);
        AtomicReference<String> result=new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->{
            WebView web=new WebView(context);
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setDomStorageEnabled(true);
            web.setWebViewClient(new WebViewClient(){
                @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request){
                    return new WebResourceResponse("text/html","UTF-8",new ByteArrayInputStream("<html><body>fixture</body></html>".getBytes(StandardCharsets.UTF_8)));
                }
                @Override public void onPageFinished(WebView v,String url){
                    String script="(function(){localStorage.removeItem('kassa_pro_v2_sqlite_initialized');localStorage.removeItem('kassa_pro_v2_demo_sqlite_initialized');localStorage.setItem("+JSONObject.quote(KEY)+","+JSONObject.quote(ORIGINAL)+");localStorage.setItem("+JSONObject.quote(DEMO)+","+JSONObject.quote(DEMO_ORIGINAL)+");localStorage.setItem("+JSONObject.quote(KEY+"_before_transfer")+","+JSONObject.quote(ORIGINAL)+");return localStorage.getItem("+JSONObject.quote(KEY)+")==="+JSONObject.quote(ORIGINAL)+";})()";
                    v.evaluateJavascript(script,value->{result.set(value);v.destroy();done.countDown();});
                }
            });
            web.loadUrl(HOME);
        });
        assertTrue("Seed WebView timed out",done.await(20,TimeUnit.SECONDS));
        assertEquals("true",result.get());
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
        assertTrue("JavaScript timed out",done.await(10,TimeUnit.SECONDS));
        return result.get();
    }
    private void ready(ActivityScenario<MainActivity> scenario) throws Exception {
        long end=SystemClock.elapsedRealtime()+45000;
        while(SystemClock.elapsedRealtime()<end){
            if("true".equals(evaluate(scenario,"Boolean(window.KassaFinance && window.KassaAndroid && document.querySelector('#proDashboard')?.children.length)")))return;
            SystemClock.sleep(300);
        }
        fail("MainActivity did not load finance UI");
    }
    @Test public void receiptRequiresSuccessfulFullBackupClose() throws Exception {
        android.content.SharedPreferences prefs=context.getSharedPreferences("kassa_backup_receipt",Context.MODE_PRIVATE);
        java.io.ByteArrayOutputStream ok=new java.io.ByteArrayOutputStream();
        BackupReceipt.write(ok,"копия",prefs,100);
        assertEquals("копия",ok.toString("UTF-8"));
        assertEquals(100L,prefs.getLong("last_saved_at",0));
        BackupReceipt.write(new java.io.ByteArrayOutputStream(),"CSV",prefs,0);
        assertEquals(100L,prefs.getLong("last_saved_at",0));
        try{
            BackupReceipt.write(new java.io.ByteArrayOutputStream(){
                @Override public void close() throws java.io.IOException {throw new java.io.IOException("close failed");}
            },"failed",prefs,200);
            fail("Expected close failure");
        }catch(java.io.IOException expected){}
        assertEquals(100L,prefs.getLong("last_saved_at",0));
    }
    @Test public void actualWebViewMigratesOnceAndRestartsWithoutDataLoss() throws Exception {
        seedWebView();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            ready(scenario);
            assertEquals("true",evaluate(scenario,"KassaAndroid.sqliteEnabled()"));
            assertEquals("0",evaluate(scenario,"KassaAndroid.lastBackupSavedAt()"));
            assertEquals("false",evaluate(scenario,"document.getElementById('backupReminder').hidden"));
            assertEquals("true",evaluate(scenario,"(function(){document.getElementById('backupReminderOpen').click();return !document.getElementById('backupReceiptStatus').hidden;})()"));
            assertEquals("true",evaluate(scenario,"(function(){document.getElementById('tabMonth').click();return !document.getElementById('backupReminder').hidden;})()"));
            assertEquals(ORIGINAL,new JSONTokener(evaluate(scenario,"localStorage.getItem("+JSONObject.quote(KEY)+")")).nextValue());
            try(FinanceSnapshotStore store=new FinanceSnapshotStore(context)){
                JSONObject snapshot=new JSONObject(store.read(KEY));
                JSONObject db=new JSONObject(snapshot.getString(KEY));
                assertEquals("fixture-1",db.getJSONArray("txs").getJSONObject(0).getString("id"));
                assertEquals("retain",db.getJSONArray("txs").getJSONObject(0).getString("extra"));
                assertTrue(db.getJSONObject("extension").getBoolean("keep"));
                assertEquals(ORIGINAL,snapshot.getString(KEY+"_before_transfer"));
                assertNull(store.read(DEMO));
            }
            assertEquals("true",evaluate(scenario,"(function(){DB.settings.fixtureRestart=true;return save()})()"));
            assertEquals(ORIGINAL,new JSONTokener(evaluate(scenario,"localStorage.getItem("+JSONObject.quote(KEY)+")")).nextValue());
            scenario.recreate();
            ready(scenario);
            assertEquals("true",evaluate(scenario,"DB.settings.fixtureRestart===true"));
            assertEquals("true",evaluate(scenario,"DB.txs.some(t=>t.id==='fixture-1')"));
        }
    }
    @Test public void intentionalScreenshotsAllowedWithoutChangingSecuritySettings() throws Exception {
        seedWebView();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            ready(scenario);
            String securityBefore=evaluate(scenario,"KassaAndroid.securityEnabled()");
            String before;
            try(FinanceSnapshotStore persisted=new FinanceSnapshotStore(context)){before=persisted.read(KEY);}
            scenario.onActivity(activity->assertEquals(0,activity.getWindow().getAttributes().flags & android.view.WindowManager.LayoutParams.FLAG_SECURE));
            android.graphics.Bitmap capture=InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot();
            assertNotNull("Android screenshot capture failed",capture);
            assertTrue(capture.getWidth()>0&&capture.getHeight()>0);
            capture.recycle();
            scenario.recreate();ready(scenario);
            scenario.onActivity(activity->assertEquals(0,activity.getWindow().getAttributes().flags & android.view.WindowManager.LayoutParams.FLAG_SECURE));
            assertEquals(securityBefore,evaluate(scenario,"KassaAndroid.securityEnabled()"));
            try(FinanceSnapshotStore persisted=new FinanceSnapshotStore(context)){assertEquals(before,persisted.read(KEY));}
        }
    }
    @Test public void operationDraftAndSavedExpenseSurviveActivityRecreation() throws Exception {
        seedWebView();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            ready(scenario);
            assertEquals("WebView decimal conversion","true",evaluate(scenario,"convertEntryAmount(1,80.085)===80.09 && convertEntryAmount(0.01,1.5)===0.02"));
            assertEquals("Draft step 1","true",evaluate(scenario,"(function(){try{return (function(){clearDraft();openTxSheet(null);setExpressType('exp',true);formSource='';renderAccChips();$('amount').value='125.34';$('note').value='Проверка после перезапуска';$('amount').dispatchEvent(new Event('input',{bubbles:true}));return DB.txs.length===1&&JSON.parse(localStorage.getItem(EXPRESS_DRAFT_KEY)).amount==='125.34';})();}catch(e){return String(e);}})()"));
            String before;
            try(FinanceSnapshotStore persisted=new FinanceSnapshotStore(context)){before=persisted.read(KEY);}
            for(int cycle=1;cycle<=3;cycle++){
                scenario.recreate();
                ready(scenario);
                assertEquals("Draft step 2, restart "+cycle,"true",evaluate(scenario,"(function(){try{return (function(){openTxSheet(null);return !$('txDraftBar').hidden&&DB.txs.length===1;})();}catch(e){return String(e);}})()"));
                assertEquals("Draft step 3, restart "+cycle,"true",evaluate(scenario,"(function(){try{return (function(){$('txDraftRestore').click();return $('amount').value==='125.34'&&$('note').value==='Проверка после перезапуска';})();}catch(e){return String(e);}})()"));
                try(FinanceSnapshotStore persisted=new FinanceSnapshotStore(context)){assertEquals(before,persisted.read(KEY));}
            }
            assertEquals("Draft step 4","true",evaluate(scenario,"(function(){try{return (function(){$('saveBtn').click();return DB.txs.length===2&&DB.txs[1].sum===125.34&&DB.txs[1].type==='exp'&&localStorage.getItem(EXPRESS_DRAFT_KEY)===null;})();}catch(e){return String(e);}})()"));
            String committed;
            try(FinanceSnapshotStore persisted=new FinanceSnapshotStore(context)){committed=persisted.read(KEY);assertNotEquals(before,committed);}
            scenario.recreate();
            ready(scenario);
            assertEquals("Draft step 5","true",evaluate(scenario,"(function(){try{return DB.txs.length===2&&DB.txs[1].sum===125.34&&DB.txs[1].note==='Проверка после перезапуска'&&localStorage.getItem(EXPRESS_DRAFT_KEY)===null;}catch(e){return String(e);}})()"));
            try(FinanceSnapshotStore persisted=new FinanceSnapshotStore(context)){assertEquals(committed,persisted.read(KEY));}
        }
    }
    @Test public void compactPhotoCommitRestartUndoAndCleanup() throws Exception {
        seedWebView();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            ready(scenario);
            assertEquals("true",evaluate(scenario,"storageBackend.detachedPhotos===true"));
            assertEquals("true",evaluate(scenario,"var pic=document.createElement('canvas').toDataURL('image/jpeg'),tx={id:'pic',sum:5,type:'exp',date:'2026-01-01',smartScan:{items:[],photo:pic,checksum:KassaFinance.photoChecksum(pic)}};DB.txs.push(tx);storage.save(DB);showAddedUndo(tx);!!undoAction.record.smartScan.photoRef&&!DB.txs[1].smartScan.photo&&storage.isCurrent()"));
            scenario.recreate();ready(scenario);
            assertEquals("true",evaluate(scenario,"var a=DB.txs[1].smartScan;storageBackend.readPhoto(a.photoRef,a.checksum)===savedDatabaseForBackup().txs[1].smartScan.photo"));
            evaluate(scenario,"var parts=[];KassaSQLiteStorage.pack(storage.read(),null,storageBackend.readPhoto,b=>parts.push(b)).then(()=>KassaSQLiteStorage.unpack(new Blob(parts),()=>null,JSON.parse,(id,encoded)=>{if(KassaAndroid.stagePhoto(KEY+'_demo',encoded,id)!==id)throw Error('stage')})).then(db=>window.packOK=db.txs.length===2).catch(e=>window.packOK=false);true");
            long limit=SystemClock.elapsedRealtime()+20000;
            while("true".equals(evaluate(scenario,"window.packOK===undefined"))&&SystemClock.elapsedRealtime()<limit)SystemClock.sleep(200);
            assertEquals("true",evaluate(scenario,"window.packOK"));
            assertEquals("0",evaluate(scenario,"deleteTx('pic');KassaAndroid.sqliteCollect(KEY,KassaAndroid.sqliteRead(KEY),'[]')"));
            assertEquals("true",evaluate(scenario,"$('undoBtn').click();!!DB.txs[1].smartScan.photoRef"));
        }
    }
    @Test public void offlineBundledOcrReadsWithoutWriting() throws Exception {
        seedWebView();
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            ready(scenario);
            evaluate(scenario,"openTxSheet(null);$('scanReceiptBtn').click();scanFrame=document.createElement('canvas');scanFrame.width=600;scanFrame.height=220;var ctx=scanFrame.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,600,220);ctx.fillStyle='black';ctx.font='42px sans-serif';ctx.fillText('МАГАЗИН',40,70);ctx.fillText('ИТОГО 123.45',40,145);readScan().finally(()=>window.ocrDone=true);true");
            long deadline=SystemClock.elapsedRealtime()+90000;
            while(!"true".equals(evaluate(scenario,"window.ocrDone===true"))){
                assertTrue("OCR timeout",SystemClock.elapsedRealtime()<deadline);SystemClock.sleep(500);
            }
            assertEquals(evaluate(scenario,"$('receiptError').textContent+' '+$('scanText').value"),"123.45",evaluate(scenario,"Receipt.parse($('scanText').value).amount"));
            assertEquals("1",evaluate(scenario,"DB.txs.length"));
        }
    }
    @Test public void expenseQuickEntryOpensWithoutSavingAnOperation() throws Exception {
        seedWebView();
        android.content.Intent intent=new android.content.Intent(context,MainActivity.class).setAction("exp");
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(intent)){
            ready(scenario);
            long deadline=SystemClock.elapsedRealtime()+10000;
            while(!"true".equals(evaluate(scenario,"document.getElementById('segExp').getAttribute('aria-pressed')==='true' && document.querySelector('.sheet-wrap.open')!==null"))){
                assertTrue("Expense quick entry did not open",SystemClock.elapsedRealtime()<deadline);SystemClock.sleep(100);
            }
            assertEquals("1",evaluate(scenario,"DB.txs.length"));
            assertEquals("true",evaluate(scenario,"DB.txs[0].id==='fixture-1' && DB.txs[0].sum===12345.67"));
        }
    }
    @Test public void nativeQuickEntryAndReminderSettingsPreserveLedger() throws Exception {
        seedWebView();
        android.content.Intent intent=new android.content.Intent(context,MainActivity.class).setAction("inc");
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(intent)){
            ready(scenario);
            long deadline=SystemClock.elapsedRealtime()+10000;
            while(!"true".equals(evaluate(scenario,"document.getElementById('segInc').getAttribute('aria-pressed')==='true' && document.querySelector('.sheet-wrap.open')!==null"))){
                assertTrue("Quick entry did not open",SystemClock.elapsedRealtime()<deadline);SystemClock.sleep(100);
            }
            String before;
            try(FinanceSnapshotStore store=new FinanceSnapshotStore(context)){before=store.read(KEY);}
            assertEquals("true",evaluate(scenario,"KassaAndroid.remindersAvailable()"));
            evaluate(scenario,"KassaAndroid.configureReminders(false,'18:30')");
            deadline=SystemClock.elapsedRealtime()+10000;
            while(!"true".equals(evaluate(scenario,"JSON.parse(KassaAndroid.reminderStatus()).time==='18:30'"))){
                assertTrue("Reminder setting did not persist",SystemClock.elapsedRealtime()<deadline);SystemClock.sleep(100);
            }
            assertEquals("false",evaluate(scenario,"JSON.parse(KassaAndroid.reminderStatus()).enabled"));
            evaluate(scenario,"closeTxSheet()");
            // Deliver through Android, using the same launch action so ActivityScenario
            // can still match lifecycle events to its original Intent when closing.
            scenario.onActivity(activity->activity.startActivity(new android.content.Intent(activity,MainActivity.class).setAction("inc")));
            deadline=SystemClock.elapsedRealtime()+10000;
            while(!"true".equals(evaluate(scenario,"document.getElementById('segInc').getAttribute('aria-pressed')==='true' && document.querySelector('.sheet-wrap.open')!==null"))){
                assertTrue("Warm quick entry did not open",SystemClock.elapsedRealtime()<deadline);SystemClock.sleep(100);
            }
            try(FinanceSnapshotStore store=new FinanceSnapshotStore(context)){assertEquals(before,store.read(KEY));}
        } finally { PaymentReminders.configure(context,false,"09:00"); }
    }

    @Test public void everyNativeQuickActionUsesTheAdaptiveFormWithoutChangingLedger() throws Exception {
        seedWebView();
        String[][] actions={{"save","segSave"},{"invest","segInvest"},{"move","segMove"},{"withdraw","segWithdraw"}};
        for(String[] entry:actions){
            String action=entry[0];
            try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(new android.content.Intent(context,MainActivity.class).setAction(action))){
                ready(scenario);
                long deadline=SystemClock.elapsedRealtime()+10000;
                String check="document.getElementById('"+entry[1]+"').getAttribute('aria-pressed')==='true' && document.getElementById('sheetWrap').classList.contains('open')";
                while(!"true".equals(evaluate(scenario,check))){
                    assertTrue("Native adaptive action did not open: "+action,SystemClock.elapsedRealtime()<deadline);SystemClock.sleep(100);
                }
                assertEquals("1",evaluate(scenario,"DB.txs.length"));
            }
        }
    }

}
