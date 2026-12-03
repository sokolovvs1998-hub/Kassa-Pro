package ru.kassapro.personal;

import android.app.PendingIntent;
import android.appwidget.*;
import android.content.*;
import android.widget.RemoteViews;

public final class QuickEntryWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for(int id:ids){
            RemoteViews view=new RemoteViews(context.getPackageName(),R.layout.quick_entry_widget);
            String[] types={"exp","inc","save","move"};
            int[] buttons={R.id.quick_expense,R.id.quick_income,R.id.quick_saving,R.id.quick_transfer};
            for(int i=0;i<types.length;i++){
                String type=types[i];
                Intent intent=new Intent(context,MainActivity.class).setAction(type);
                PendingIntent open=PendingIntent.getActivity(context,7301+i,intent,
                    PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
                view.setOnClickPendingIntent(buttons[i],open);
            }
            manager.updateAppWidget(id,view);
        }
    }
}
