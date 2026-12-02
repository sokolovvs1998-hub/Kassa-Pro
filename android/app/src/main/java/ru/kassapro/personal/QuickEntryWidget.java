package ru.kassapro.personal;

import android.app.PendingIntent;
import android.appwidget.*;
import android.content.*;
import android.widget.RemoteViews;

public final class QuickEntryWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for(int id:ids){
            RemoteViews view=new RemoteViews(context.getPackageName(),R.layout.quick_entry_widget);
            for(String type:new String[]{"exp","inc"}){
                Intent intent=new Intent(context,MainActivity.class).setAction(type);
                PendingIntent open=PendingIntent.getActivity(context,type.equals("exp")?7301:7302,intent,
                    PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
                view.setOnClickPendingIntent(type.equals("exp")?R.id.quick_expense:R.id.quick_income,open);
            }
            manager.updateAppWidget(id,view);
        }
    }
}
