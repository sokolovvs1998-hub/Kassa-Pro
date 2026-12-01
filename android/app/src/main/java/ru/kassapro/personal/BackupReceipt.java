package ru.kassapro.personal;

import android.content.SharedPreferences;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Receipt for a completed external file write, not proof the file will remain accessible. */
final class BackupReceipt {
    static void write(OutputStream stream,String text,SharedPreferences receipt,long backupAt) throws IOException {
        if(stream==null)throw new IOException("Missing output stream");
        try(OutputStream out=stream){
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.flush();
        }
        // Only a successful write AND close of a full backup may update the receipt.
        if(backupAt>0&&!receipt.edit().putLong("last_saved_at",backupAt).commit())
            throw new IOException("Backup receipt not saved");
    }
}
