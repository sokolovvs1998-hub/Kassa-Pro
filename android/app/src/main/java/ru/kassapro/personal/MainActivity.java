package ru.kassapro.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.webkit.WebViewAssetLoader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private WebView web;
    private WebView reportWeb;
    private String pendingReminderTime;
    private String pendingAction;
    private boolean pageReady;
    private boolean scanningReceipt;
    private android.webkit.PermissionRequest cameraRequest;
    private FinanceSnapshotStore financeStore;
    private volatile java.io.File archive;
    private volatile long archiveLength;
    private volatile boolean copying,fullArchive;
    private java.io.File archiveFile(String scope){
        if(!"kassa_pro_v2".equals(scope)&&!"kassa_pro_v2_demo".equals(scope))throw new IllegalArgumentException();
        return new java.io.File(getCacheDir(),scope+".archive.part");
    }
    private boolean sqliteBeta(){return getPackageName().endsWith(".beta");}
    private FinanceSnapshotStore finance(){if(financeStore==null)throw new IllegalStateException("SQLite unavailable");return financeStore;}
    private boolean authenticating=false;
    private final java.util.concurrent.Executor authExecutor=command->runOnUiThread(command);
    private android.content.SharedPreferences security(){return getSharedPreferences("kassa_security",MODE_PRIVATE);}
    private int authenticators(){return android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_WEAK | android.hardware.biometrics.BiometricManager.Authenticators.DEVICE_CREDENTIAL;}
    private boolean authAvailable(){
        if(android.os.Build.VERSION.SDK_INT<30)return false;
        android.hardware.biometrics.BiometricManager manager=getSystemService(android.hardware.biometrics.BiometricManager.class);
        return manager!=null && manager.canAuthenticate(authenticators())==android.hardware.biometrics.BiometricManager.BIOMETRIC_SUCCESS;
    }
    private void authenticate(boolean startup, boolean enable){
        if(authenticating)return;
        if(!authAvailable()){
            Toast.makeText(this,"Настройте блокировку экрана или биометрию в Android",Toast.LENGTH_LONG).show();
            if(startup)finish();return;
        }
        authenticating=true;
        if(startup)web.setVisibility(android.view.View.INVISIBLE);
        android.hardware.biometrics.BiometricPrompt prompt=new android.hardware.biometrics.BiometricPrompt.Builder(this)
            .setTitle(startup?"Открыть Кассу PRO":enable?"Включить защиту":"Отключить защиту")
            .setSubtitle("Подтвердите личность средствами Android")
            .setAllowedAuthenticators(authenticators()).build();
        prompt.authenticate(new android.os.CancellationSignal(),authExecutor,new android.hardware.biometrics.BiometricPrompt.AuthenticationCallback(){
            @Override public void onAuthenticationSucceeded(android.hardware.biometrics.BiometricPrompt.AuthenticationResult result){
                authenticating=false;
                if(startup){web.setVisibility(android.view.View.VISIBLE);if(pageReady)dispatchQuickAction();else web.loadUrl(HOME);}
                else{security().edit().putBoolean("enabled",enable).apply();web.evaluateJavascript("window.proRefreshSecurity && window.proRefreshSecurity()",null);}
            }
            @Override public void onAuthenticationError(int code,CharSequence msg){authenticating=false;if(startup)finish();else web.evaluateJavascript("window.proRefreshSecurity && window.proRefreshSecurity()",null);}
        });
    }
    private ValueCallback<Uri[]> chooser;
    private String pendingText;
    private long pendingBackupAt;
    private android.content.SharedPreferences backupReceipt(){return getSharedPreferences("kassa_backup_receipt",MODE_PRIVATE);}
    private static final String HOME="https://appassets.androidplatform.net/assets/index.html";
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        acceptAction(getIntent());
        // Allow user screenshots while keeping biometric entry protection unchanged.
        getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        // The recent-apps preview is separate from intentional screenshots.
        if(android.os.Build.VERSION.SDK_INT>=33)setRecentsScreenshotEnabled(false);
        if(sqliteBeta())financeStore=new FinanceSnapshotStore(this);
        PaymentReminders.channel(this);
        try{PaymentReminders.schedule(this);}catch(RuntimeException error){android.util.Log.w("KassaReminders","Reminder reschedule unavailable");}
        web=new WebView(this);
        FrameLayout root=new FrameLayout(this);
        root.addView(web,new FrameLayout.LayoutParams(-1,-1));
        root.setOnApplyWindowInsetsListener((v,insets)->{
            // Apply system-bar padding only once, at the native container.
            if(android.os.Build.VERSION.SDK_INT>=30){
                android.graphics.Insets bars=insets.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
                android.graphics.Insets ime=insets.getInsets(android.view.WindowInsets.Type.ime());
                v.setPadding(bars.left,bars.top,bars.right,Math.max(bars.bottom,ime.bottom));
            }else{
                v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            }
            return android.os.Build.VERSION.SDK_INT>=30?android.view.WindowInsets.CONSUMED:insets.consumeSystemWindowInsets();
        });
        setContentView(root);
        root.requestApplyInsets();
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        WebViewAssetLoader loader=new WebViewAssetLoader.Builder().addPathHandler("/assets/",new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClient(){
            @Override public void onPageFinished(WebView view,String url){pageReady=true;dispatchQuickAction();}

            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                WebResourceResponse res=loader.shouldInterceptRequest(req.getUrl());
                if(res!=null)return res;
                if("blob".equals(req.getUrl().getScheme())||"data".equals(req.getUrl().getScheme()))return null;
                return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",java.util.Collections.emptyMap(),new java.io.ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){String target=req.getUrl().toString();return !HOME.equals(target)&&!(HOME+"?demo=1").equals(target);}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(android.webkit.PermissionRequest request){
                String video=android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE;
                if(!sqliteBeta()||authenticating||cameraRequest!=null||!HOME.equals(web.getUrl())&&!(HOME+"?demo=1").equals(web.getUrl())
                    ||!"https://appassets.androidplatform.net".equals(request.getOrigin().toString().replaceFirst("/$", ""))
                    ||!java.util.Arrays.asList(request.getResources()).contains(video)){request.deny();return;}
                if(checkSelfPermission(android.Manifest.permission.CAMERA)==0){request.grant(new String[]{video});return;}
                cameraRequest=request;
                requestPermissions(new String[]{android.Manifest.permission.CAMERA},74);
            }
            @Override public void onPermissionRequestCanceled(android.webkit.PermissionRequest request){
                if(cameraRequest==request)cameraRequest=null;
            }
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(chooser!=null)chooser.onReceiveValue(null);chooser=cb;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(java.util.Arrays.asList(params.getAcceptTypes()).contains("image/*")?"image/*":"*/*");
                try{startActivityForResult(i,10);}catch(Exception e){chooser.onReceiveValue(null);chooser=null;}return true;
            }
        });
        web.addJavascriptInterface(new Object(){
            // The updater never loads a remote site in the privileged WebView.
            @JavascriptInterface public void savedHaptic(){
                runOnUiThread(() -> web.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY));
            }
            @JavascriptInterface public void scanReceipt(){
                runOnUiThread(()->{
                    if(!sqliteBeta()||!pageReady||web==null||authenticating||web.getVisibility()!=android.view.View.VISIBLE||scanningReceipt)return;
                    try{
                        scanningReceipt=true;
                        new com.google.zxing.integration.android.IntentIntegrator(MainActivity.this)
                            .setCaptureActivity(ReceiptCaptureActivity.class)
                            .setDesiredBarcodeFormats(java.util.Collections.singletonList("QR_CODE"))
                            .setPrompt("Наведите камеру на QR-код чека")
                            .setBeepEnabled(false).setBarcodeImageEnabled(false).initiateScan();
                    }catch(RuntimeException error){scanningReceipt=false;Toast.makeText(MainActivity.this,"Не удалось открыть сканер",Toast.LENGTH_LONG).show();}
                });
            }
            @JavascriptInterface public boolean remindersAvailable(){return sqliteBeta();}
            @JavascriptInterface public String reminderStatus(){return PaymentReminders.status(MainActivity.this);}
            @JavascriptInterface public void configureReminders(boolean enabled,String time){
                if(!sqliteBeta())return;
                runOnUiThread(()->{
                    try{
                        java.time.LocalTime.parse(time);
                        if(enabled && android.os.Build.VERSION.SDK_INT>=33 &&
                           checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
                            pendingReminderTime=time;
                            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},7201);
                            return;
                        }
                        PaymentReminders.configure(MainActivity.this,enabled,time);
                    }catch(RuntimeException error){Toast.makeText(MainActivity.this,"Не удалось изменить напоминания",Toast.LENGTH_LONG).show();}
                    refreshNativeSettings();
                });
            }
            @JavascriptInterface public void printReport(String html){runOnUiThread(()->openReport(html));}
            @JavascriptInterface public boolean familyUpdatesAvailable(){return sqliteBeta();}
            @JavascriptInterface public String installedVersion(){
                try {
                    android.content.pm.PackageInfo p=getPackageManager().getPackageInfo(getPackageName(),0);
                    long code=android.os.Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode;
                    return p.versionName+" ("+code+")";
                } catch(android.content.pm.PackageManager.NameNotFoundException e){return "Не удалось определить версию";}
            }
            @JavascriptInterface public void openFamilyReleases(){
                if(!sqliteBeta())return;
                runOnUiThread(()->{
                    Intent i=new Intent(Intent.ACTION_VIEW,Uri.parse("https://github.com/sokolovvs1998-hub/Kassa-Pro/releases?q=family-beta"));
                    try{startActivity(i);}catch(android.content.ActivityNotFoundException e){Toast.makeText(MainActivity.this,"Не найден браузер",Toast.LENGTH_LONG).show();}
                });
            }
            @JavascriptInterface public boolean sqliteEnabled(){return sqliteBeta();}
            @JavascriptInterface public String sqliteRead(String scope){
                String raw=finance().read(scope);
                if("".equals(raw))throw new IllegalStateException("Empty SQLite snapshot");
                return raw==null?"":raw;
            }
            @JavascriptInterface public String sqliteCommit(String scope,String expected,String next){
                try{return finance().compareAndSetDetached(scope,expected,next);}
                catch(Exception | OutOfMemoryError e){return null;}
            }
            @JavascriptInterface public boolean sqliteMigrate(String scope,String expected){
                try{return finance().migratePhotoSnapshot(scope,expected);}
                catch(Exception | OutOfMemoryError e){return false;}
            }
            @JavascriptInterface public String sqliteStats(String scope)throws org.json.JSONException{
                return finance().stats(scope,archiveFile(scope).length());
            }
            @JavascriptInterface public int sqliteCollect(String scope,String expected,String pinned)throws org.json.JSONException{
                return finance().collect(scope,expected,pinned);
            }
            @JavascriptInterface public String stagePhoto(String scope,String encoded,String digest){
                return finance().stagePhoto(scope,encoded,digest);
            }
            @JavascriptInterface public boolean cleanArchive(String scope){
                java.io.File f=archiveFile(scope);
                if(copying)return false;
                if(f.equals(archive))archive=null;
                return !f.exists()||f.delete();
            }
            @JavascriptInterface public boolean archiveStart(String scope){
                if(archive!=null||!cleanArchive(scope))return false;
                archiveLength=0;archive=archiveFile(scope);return true;
            }
            @JavascriptInterface public boolean archiveAppend(String part){
                if(copying||archive==null||archive.length()!=archiveLength||part.length()>1000000)return false;
                try(java.io.FileOutputStream out=new java.io.FileOutputStream(archive,true)){
                    byte[] bytes=android.util.Base64.decode(part,android.util.Base64.NO_WRAP);
                    out.write(bytes);archiveLength+=bytes.length;return true;
                }catch(Exception e){return false;}
            }
            @JavascriptInterface public void archiveFinish(String name){
                if(archive==null||copying||archive.length()!=archiveLength)throw new IllegalStateException();
                copying=true;fullArchive=name.startsWith("kassa-archive-");
                runOnUiThread(()->{
                    Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("application/octet-stream");
                    i.putExtra(Intent.EXTRA_TITLE,name);
                    try{startActivityForResult(i,75);}catch(Exception e){
                        copying=false;archive.delete();archive=null;
                        Toast.makeText(MainActivity.this,"Не удалось открыть сохранение",Toast.LENGTH_LONG).show();
                    }
                });
            }
            @JavascriptInterface public String sqlitePhoto(String scope,String digest,String checksum){
                return finance().readReceiptPhoto(scope,digest,checksum);
            }
            @JavascriptInterface public boolean sqliteCompareAndSet(String scope,boolean hasExpected,String expected,String next){return finance().compareAndSet(scope,hasExpected?expected:null,next);}
            @JavascriptInterface public boolean securityEnabled(){return security().getBoolean("enabled",false);}
            @JavascriptInterface public boolean securityAvailable(){return authAvailable();}
            @JavascriptInterface public void setSecurity(boolean enabled){runOnUiThread(()->authenticate(false,enabled));}
            @JavascriptInterface public long lastBackupSavedAt(){return sqliteBeta()?backupReceipt().getLong("last_saved_at",0):0;}
            @JavascriptInterface public void exportBackupText(String name,String text,String mime){openExport(name,text,mime,sqliteBeta());}
            @JavascriptInterface public void exportText(String name,String text,String mime){openExport(name,text,mime,false);}
        },"KassaAndroid");
        if(security().getBoolean("enabled",false))authenticate(true,true);else web.loadUrl(HOME);
    }
    private void acceptAction(Intent intent){
        String action=intent==null?null:intent.getAction();
        pendingAction=("exp".equals(action)||"inc".equals(action)||"save".equals(action)||"invest".equals(action)
            ||"move".equals(action)||"withdraw".equals(action)||"payments".equals(action))?action:null;
    }
    private void dispatchQuickAction(){
        if(!pageReady||pendingAction==null||web==null)return;
        String action=pendingAction;pendingAction=null;
        web.evaluateJavascript("window.proHandleNativeAction && window.proHandleNativeAction("+org.json.JSONObject.quote(action)+")",null);
    }
    @Override protected void onNewIntent(Intent intent){
        super.onNewIntent(intent);setIntent(intent);acceptAction(intent);
        if(pendingAction==null)return;
        if(security().getBoolean("enabled",false))authenticate(true,true);else dispatchQuickAction();
    }
    private void refreshNativeSettings(){
        if(web!=null)web.evaluateJavascript("window.proRefreshReminders && window.proRefreshReminders()",null);
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==74&&cameraRequest!=null){
            if(!authenticating&&results.length>0&&results[0]==0)
                cameraRequest.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else cameraRequest.deny();
            cameraRequest=null;
        }
        if(code!=7201)return;
        String time=pendingReminderTime;pendingReminderTime=null;
        if(time!=null && results.length>0 && results[0]==android.content.pm.PackageManager.PERMISSION_GRANTED){
            try{PaymentReminders.configure(this,true,time);}
            catch(RuntimeException error){Toast.makeText(this,"Настройка не сохранена",Toast.LENGTH_LONG).show();}
        }
        refreshNativeSettings();
    }
    @Override protected void onResume(){
        super.onResume();
        refreshNativeSettings();
    }
    private void openReport(String html){
        if(reportWeb!=null){Toast.makeText(this,"Завершите сохранение предыдущего отчёта",Toast.LENGTH_SHORT).show();return;}
        if(html==null || html.length()>2000000){Toast.makeText(this,"Отчёт слишком большой",Toast.LENGTH_LONG).show();return;}
        WebView report=new WebView(this);reportWeb=report;
        report.getSettings().setJavaScriptEnabled(false);
        report.getSettings().setAllowFileAccess(false);
        report.getSettings().setAllowContentAccess(false);
        report.getSettings().setBlockNetworkLoads(true);
        report.setWebViewClient(new WebViewClient(){
            private boolean printing;
            @Override public void onPageFinished(WebView view,String url){
                if(printing || isFinishing())return;
                printing=true;
                android.print.PrintDocumentAdapter delegate=view.createPrintDocumentAdapter("Касса PRO — финансовый отчёт");
                android.print.PrintDocumentAdapter adapter=new android.print.PrintDocumentAdapter(){
                    @Override public void onStart(){delegate.onStart();}
                    @Override public void onLayout(android.print.PrintAttributes oldAttributes,android.print.PrintAttributes newAttributes,
                        android.os.CancellationSignal cancellation,LayoutResultCallback callback,Bundle extras){
                        delegate.onLayout(oldAttributes,newAttributes,cancellation,callback,extras);
                    }
                    @Override public void onWrite(android.print.PageRange[] pages,android.os.ParcelFileDescriptor file,
                        android.os.CancellationSignal cancellation,WriteResultCallback callback){
                        delegate.onWrite(pages,file,cancellation,callback);
                    }
                    @Override public void onFinish(){
                        delegate.onFinish();if(reportWeb==report){report.destroy();reportWeb=null;}
                    }
                };
                try{
                    getSystemService(android.print.PrintManager.class).print("Касса PRO — финансовый отчёт",adapter,
                        new android.print.PrintAttributes.Builder().setMediaSize(android.print.PrintAttributes.MediaSize.ISO_A4).build());
                }catch(RuntimeException error){
                    report.destroy();reportWeb=null;
                    Toast.makeText(MainActivity.this,"Не удалось открыть сохранение PDF",Toast.LENGTH_LONG).show();
                }
            }
        });
        report.loadDataWithBaseURL(null,html,"text/html","UTF-8",null);
    }
    private void openExport(String name,String text,String mime,boolean fullBackup){
        runOnUiThread(()->{
            if(pendingText!=null){Toast.makeText(this,"Завершите предыдущее сохранение",Toast.LENGTH_SHORT).show();return;}
            pendingText=text;
            pendingBackupAt=fullBackup?System.currentTimeMillis():0;
            Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType(mime.startsWith("text/csv")?"text/csv":"application/json");
            i.putExtra(Intent.EXTRA_TITLE,name);
            try{startActivityForResult(i,11);}catch(Exception e){
                pendingText=null;pendingBackupAt=0;
                Toast.makeText(this,"Не удалось открыть сохранение",Toast.LENGTH_LONG).show();
            }
        });
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==com.google.zxing.integration.android.IntentIntegrator.REQUEST_CODE){
            boolean expected=scanningReceipt;scanningReceipt=false;
            com.google.zxing.integration.android.IntentResult scanned=com.google.zxing.integration.android.IntentIntegrator.parseActivityResult(request,result,data);
            String raw=scanned==null?null:scanned.getContents();
            if(expected&&raw!=null&&raw.length()<=512&&web!=null&&pageReady&&!authenticating&&web.getVisibility()==android.view.View.VISIBLE)
                web.evaluateJavascript("window.proReceiptResult && window.proReceiptResult("+org.json.JSONObject.quote(raw)+")",null);
            return;
        }
        if(request==10&&chooser!=null){chooser.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);chooser=null;}
        if(request==75){
            final java.io.File file=archive;
            if(file==null){Toast.makeText(this,"Повторите создание копии",Toast.LENGTH_LONG).show();return;}
            if(result!=RESULT_OK||data==null||data.getData()==null){file.delete();archive=null;copying=false;return;}
            final long expected=archiveLength;
            new Thread(()->{
                try{
                    long count=0;
                    try(java.io.FileInputStream in=new java.io.FileInputStream(file);
                        java.io.OutputStream out=getContentResolver().openOutputStream(data.getData(),"wt")){
                        byte[] buffer=new byte[65536];int n;
                        while((n=in.read(buffer))!=-1){out.write(buffer,0,n);count+=n;}
                        out.flush();
                    }
                    if(count!=expected)throw new java.io.IOException();
                    if(fullArchive&&file.equals(archiveFile("kassa_pro_v2"))&&!backupReceipt().edit().putLong("last_saved_at",System.currentTimeMillis()).commit())throw new java.io.IOException();
                    runOnUiThread(()->{Toast.makeText(this,"Копия сохранена",Toast.LENGTH_LONG).show();
                        if(web!=null)web.evaluateJavascript("window.proRefreshBackupReceipt && window.proRefreshBackupReceipt()",null);});
                }catch(Exception e){runOnUiThread(()->Toast.makeText(this,"Копия не подтверждена. Повторите сохранение",Toast.LENGTH_LONG).show());}
                finally{file.delete();archive=null;copying=false;}
            }).start();
            return;
        }
        if(request==11){
            String text=pendingText;long backupAt=pendingBackupAt;
            pendingText=null;pendingBackupAt=0;
            if(result==RESULT_OK&&data!=null&&data.getData()!=null&&text!=null){
                try{
                    BackupReceipt.write(getContentResolver().openOutputStream(data.getData(),"wt"),text,backupReceipt(),backupAt);
                    Toast.makeText(this,"Файл сохранён",Toast.LENGTH_SHORT).show();
                    if(web!=null)web.evaluateJavascript("window.proRefreshBackupReceipt && window.proRefreshBackupReceipt()",null);
                }catch(Exception e){Toast.makeText(this,"Не удалось подтвердить сохранение файла",Toast.LENGTH_LONG).show();}
            }
        }
    }
    @Override protected void onDestroy(){
        if(web!=null){web.removeJavascriptInterface("KassaAndroid");web.stopLoading();web.destroy();web=null;}
        if(reportWeb!=null){reportWeb.destroy();reportWeb=null;}
        if(financeStore!=null){financeStore.close();financeStore=null;}
        super.onDestroy();
    }
    @Override public void onBackPressed(){web.evaluateJavascript("(function(){var dialog=document.querySelector('dialog[open]');if(dialog){dialog.close('cancel');return true;}var x=document.querySelector('.sheet-wrap.open');if(x){x.classList.remove('open');return true;}return false;})()",r->{if(!"true".equals(r))new AlertDialog.Builder(this).setMessage("Закрыть Кассу PRO?").setNegativeButton("Отмена",null).setPositiveButton("Закрыть",(d,w)->finish()).show();});}
}
