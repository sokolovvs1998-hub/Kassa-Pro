package ru.kassapro.personal;

import android.content.*;

public final class PaymentReminderReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (!PaymentReminders.ACTION.equals(action) && !Intent.ACTION_BOOT_COMPLETED.equals(action)
            && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) && !Intent.ACTION_TIME_CHANGED.equals(action)
            && !Intent.ACTION_TIMEZONE_CHANGED.equals(action)) return;
        PendingResult result = goAsync();
        new Thread(() -> {
            try {
                PaymentReminders.schedule(context);
                if (PaymentReminders.ACTION.equals(action)) PaymentReminders.deliver(context);
            } catch (RuntimeException error) {
                android.util.Log.w("KassaReminders", "Reminder reschedule unavailable");
            } finally { result.finish(); }
        }, "kassa-reminders").start();
    }
}
