package ru.kassapro.personal;
import android.os.Bundle;
import android.view.WindowManager;
import com.journeyapps.barcodescanner.CaptureActivity;
/** Local QR scanning only; no captured image is saved. */
public class ReceiptCaptureActivity extends CaptureActivity {
    @Override public void onCreate(Bundle state){
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        super.onCreate(state);
    }
}
