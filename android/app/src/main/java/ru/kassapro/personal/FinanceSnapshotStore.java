package ru.kassapro.personal;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Objects;

/** Atomic snapshot store for the isolated Android beta; production activation remains gated. */
public final class FinanceSnapshotStore extends SQLiteOpenHelper {
    private static final int CHUNK = 65536;
    public FinanceSnapshotStore(Context context) {
        super(context.getApplicationContext(), "kassa_finance.db", null, 1);
    }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE snapshots (scope TEXT PRIMARY KEY NOT NULL, payload BLOB NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db,int oldVersion,int newVersion) {
        throw new IllegalStateException("Unsupported snapshot schema upgrade");
    }
    private static void checkScope(String scope) {
        if (!"kassa_pro_v2".equals(scope) && !"kassa_pro_v2_demo".equals(scope))
            throw new IllegalArgumentException("Invalid finance scope");
    }
    private static String readSnapshot(SQLiteDatabase db,String scope) {
        // Read bounded BLOB slices so large histories do not exceed CursorWindow limits.
        int size;
        try (Cursor c=db.rawQuery("SELECT length(payload) FROM snapshots WHERE scope=?",new String[]{scope})) {
            if(!c.moveToFirst()) return null;
            size=c.getInt(0);
        }
        ByteArrayOutputStream bytes=new ByteArrayOutputStream(Math.min(size,CHUNK));
        for(long offset=1;offset<=size;offset+=CHUNK) {
            try(Cursor c=db.rawQuery("SELECT substr(payload,?,?) FROM snapshots WHERE scope=?",
                    new String[]{Long.toString(offset),Integer.toString(CHUNK),scope})) {
                if(!c.moveToFirst()) throw new IllegalStateException("Missing snapshot");
                byte[] part=c.getBlob(0);
                if(part==null||part.length!=Math.min((long)CHUNK,size-offset+1))
                    throw new IllegalStateException("Incomplete snapshot");
                bytes.write(part,0,part.length);
            }
        }
        return new String(bytes.toByteArray(),StandardCharsets.UTF_8);
    }
    public synchronized String read(String scope) {
        checkScope(scope);
        SQLiteDatabase db=getReadableDatabase();
        db.beginTransaction();
        try {
            String result=readSnapshot(db,scope);
            db.setTransactionSuccessful();
            return result;
        } finally { db.endTransaction(); }
    }
    public synchronized boolean compareAndSet(String scope,String expected,String next) {
        checkScope(scope);
        if(next==null) throw new IllegalArgumentException("Snapshot cannot be null");
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            String current=readSnapshot(db,scope);
            if(!Objects.equals(current,expected)) return false;
            ContentValues row=new ContentValues();
            row.put("scope",scope);
            row.put("payload",next.getBytes(StandardCharsets.UTF_8));
            if(db.insertWithOnConflict("snapshots",null,row,SQLiteDatabase.CONFLICT_REPLACE)==-1)
                throw new IllegalStateException("Snapshot write failed");
            db.setTransactionSuccessful();
            return true;
        } finally { db.endTransaction(); }
    }
}
