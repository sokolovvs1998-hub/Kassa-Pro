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
    private FinanceSnapshotStore financeStore;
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
                if(startup){web.setVisibility(android.view.View.VISIBLE);web.loadUrl(HOME);}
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
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        if(sqliteBeta())financeStore=new FinanceSnapshotStore(this);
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
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                WebResourceResponse res=loader.shouldInterceptRequest(req.getUrl());
                if(res!=null)return res;
                if("blob".equals(req.getUrl().getScheme())||"data".equals(req.getUrl().getScheme()))return null;
                return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",java.util.Collections.emptyMap(),new java.io.ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){String target=req.getUrl().toString();return !HOME.equals(target)&&!(HOME+"?demo=1").equals(target);}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(chooser!=null)chooser.onReceiveValue(null);chooser=cb;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("*/*");
                try{startActivityForResult(i,10);}catch(Exception e){chooser.onReceiveValue(null);chooser=null;}return true;
            }
        });
        web.addJavascriptInterface(new Object(){
            // The updater never loads a remote site in the privileged WebView.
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
            @JavascriptInterface public String sqliteRead(String scope){String raw=finance().read(scope);return raw==null?"":raw;}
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
        if(request==10&&chooser!=null){chooser.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);chooser=null;}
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
        if(financeStore!=null){financeStore.close();financeStore=null;}
        super.onDestroy();
    }
    @Override public void onBackPressed(){web.evaluateJavascript("(function(){var dialog=document.querySelector('dialog[open]');if(dialog){dialog.close('cancel');return true;}var x=document.querySelector('.sheet-wrap.open');if(x){x.classList.remove('open');return true;}return false;})()",r->{if(!"true".equals(r))new AlertDialog.Builder(this).setMessage("Закрыть Кассу PRO?").setNegativeButton("Отмена",null).setPositiveButton("Закрыть",(d,w)->finish()).show();});}
}
