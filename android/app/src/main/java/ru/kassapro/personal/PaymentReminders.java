package ru.kassapro.personal;

import android.app.*;
import android.content.*;
import org.json.*;
import java.time.*;
import java.util.Locale;

final class PaymentReminders {
    static final String CHANNEL = "payment_reminders";
    static final String ACTION = "ru.kassapro.personal.PAYMENT_REMINDER";
    static final String KEY = "kassa_pro_v2";
    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("payment_reminders", Context.MODE_PRIVATE);
    }
    static boolean available(Context context) { return context.getPackageName().endsWith(".beta"); }
    static void channel(Context context) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Напоминания о платежах", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Проверка платежей на сегодня и завтра");
        channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
    static boolean permitted(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return manager.areNotificationsEnabled() && (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }
    static String status(Context context) {
        try {
            SharedPreferences prefs = preferences(context);
            return new JSONObject().put("enabled", prefs.getBoolean("enabled", false))
                .put("time", prefs.getString("time", "09:00")).put("permitted", permitted(context)).toString();
        } catch (JSONException error) { throw new IllegalStateException(error); }
    }
    static void configure(Context context, boolean enabled, String time) {
        LocalTime parsed = LocalTime.parse(time);
        String normalized = String.format(Locale.ROOT, "%02d:%02d", parsed.getHour(), parsed.getMinute());
        if (!preferences(context).edit().putBoolean("enabled", enabled).putString("time", normalized).commit())
            throw new IllegalStateException("Не удалось сохранить настройки напоминаний");
        schedule(context);
        if (!enabled) context.getSystemService(NotificationManager.class).cancel(7201);
    }
    static long nextTime(String time, ZonedDateTime now) {
        LocalTime target = LocalTime.parse(time);
        ZonedDateTime next = now.toLocalDate().atTime(target).atZone(now.getZone());
        if (!next.isAfter(now)) next = now.toLocalDate().plusDays(1).atTime(target).atZone(now.getZone());
        return next.toInstant().toEpochMilli();
    }
    static void schedule(Context context) {
        PendingIntent alarm = PendingIntent.getBroadcast(context, 7201,
            new Intent(context, PaymentReminderReceiver.class).setAction(ACTION),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        manager.cancel(alarm);
        if (!available(context) || !preferences(context).getBoolean("enabled", false)) return;
        long at = nextTime(preferences(context).getString("time", "09:00"), ZonedDateTime.now());
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm);
    }
    static LocalDate paymentDate(JSONObject plan, YearMonth month) {
        int day = plan.optInt("day", 0);
        if (day < 1 || day > 31) throw new IllegalArgumentException("Invalid payment day");
        LocalDate date = month.atDay(Math.min(day, month.lengthOfMonth()));
        int weekday = date.getDayOfWeek().getValue();
        String shift = plan.optString("shift");
        if ("before".equals(shift) && weekday >= 6) date = date.minusDays(weekday - 5);
        if ("after".equals(shift) && weekday >= 6) date = date.plusDays(8 - weekday);
        return date;
    }
    static boolean completed(JSONObject plan, YearMonth month, LocalDate scheduled, JSONArray transactions) {
        String period = month.toString();
        if (period.equals(plan.optString("lastDone"))) return true;
        for (int i = 0; i < transactions.length(); i++) {
            JSONObject tx = transactions.optJSONObject(i);
            if (tx == null || !plan.optString("type").equals(tx.optString("type"))) continue;
            if (!plan.optString("id").isEmpty() && plan.optString("id").equals(tx.optString("planId"))
                && period.equals(tx.optString("planMonth"))) return true;
            if (!tx.optString("planId").isEmpty() && !tx.optString("planMonth").isEmpty()) continue;
            String date = tx.optString("date");
            if ((date.startsWith(period + "-") || date.equals(scheduled.toString()))
                && tx.optDouble("sum", -1) == plan.optDouble("sum", -2)
                && tx.optString("note").equals(plan.optString("name") + " (по плану)")) return true;
        }
        return false;
    }
    static String recurringKey(String name) {
        return name.trim().toLowerCase(new Locale("ru", "RU")).replaceAll("\\s+", " ")
            .replaceFirst(" \\(по плану\\)$", "").trim();
    }
    static boolean upcoming(JSONObject db, LocalDate today) {
        LocalDate tomorrow = today.plusDays(1);
        JSONArray txs = db.optJSONArray("txs");
        if (txs == null) return false;
        // Today's transactions are already included in the actual ledger.
        for (int i = 0; i < txs.length(); i++) {
            JSONObject tx = txs.optJSONObject(i);
            if (tx != null && "exp".equals(tx.optString("type")) && tx.optDouble("sum") > 0
                && tomorrow.toString().equals(tx.optString("date"))) return true;
        }
        JSONArray plans = db.optJSONArray("plans");
        if (plans != null) for (int i = 0; i < plans.length(); i++) {
            JSONObject plan = plans.optJSONObject(i);
            if (plan == null || !"exp".equals(plan.optString("type")) || !(plan.optDouble("sum") > 0)) continue;
            for (int offset = -1; offset <= 1; offset++) {
                YearMonth month = YearMonth.from(today).plusMonths(offset);
                try {
                    LocalDate date = paymentDate(plan, month);
                    if (!date.isBefore(today) && !date.isAfter(tomorrow) && !completed(plan, month, date, txs)) return true;
                } catch (IllegalArgumentException ignored) { /* Invalid legacy plans cannot be scheduled. */ }
            }
        }
        JSONObject settings = db.optJSONObject("settings");
        JSONArray cards = settings == null ? null : settings.optJSONArray("proCreditLines");
        if (cards != null) for (int i = 0; i < cards.length(); i++) {
            JSONObject card = cards.optJSONObject(i);
            if (card == null || !card.optBoolean("forecastMinimum") || !(card.optDouble("used") > 0)
                || !(card.optDouble("minimum") > 0)) continue;
            boolean represented = false;
            if (plans != null) for (int j = 0; j < plans.length(); j++) {
                JSONObject plan = plans.optJSONObject(j);
                if (plan != null && "exp".equals(plan.optString("type"))
                    && recurringKey(plan.optString("name")).equals(recurringKey(card.optString("name")))) {
                    represented = true; break;
                }
            }
            if (represented) continue;
            String due = card.optString("due");
            if (today.toString().equals(due) || tomorrow.toString().equals(due)) return true;
        }
        return false;
    }
    static void deliver(Context context) {
        if (!available(context) || !preferences(context).getBoolean("enabled", false)) return;
        channel(context);
        if (!permitted(context)) return;
        String today = LocalDate.now().toString();
        if (today.equals(preferences(context).getString("last_notified", ""))) return;
        try (FinanceSnapshotStore store = new FinanceSnapshotStore(context)) {
            String snapshot = store.read(KEY);
            if (snapshot == null) return;
            String raw = new JSONObject(snapshot).optString(KEY, "");
            if (raw.isEmpty() || !upcoming(new JSONObject(raw), LocalDate.parse(today))) return;
            PendingIntent open = PendingIntent.getActivity(context, 7201,
                new Intent(context, MainActivity.class).setAction("payments"),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notification notification = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(ru.kassapro.personal.R.drawable.kassa_icon)
                .setContentTitle("Касса PRO").setContentText("Проверь предстоящие платежи в приложении")
                .setVisibility(Notification.VISIBILITY_SECRET).setAutoCancel(true).setContentIntent(open).build();
            context.getSystemService(NotificationManager.class).notify(7201, notification);
            preferences(context).edit().putString("last_notified", today).commit();
        } catch (JSONException | RuntimeException error) {
            // Keep the source database intact. A later alarm will read it again.
            android.util.Log.w("KassaReminders", "Payment check unavailable");
        }
    }
}
