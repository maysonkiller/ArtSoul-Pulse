package app.artsoul.pulse.preview;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.UUID;

/** A single-use camera destination. No externally addressable paths or storage permissions. */
public final class CaptureProvider extends ContentProvider {
    static String authority(Context context) { return context.getPackageName() + ".capture"; }

    private static File folder(Context context) {
        return new File(context.getCacheDir(), "capture");
    }

    static Uri create(Context context, boolean video) {
        File dir = folder(context);
        if (!dir.exists() && !dir.mkdir()) throw new IllegalStateException();
        return new Uri.Builder().scheme("content").authority(authority(context))
            .appendPath(UUID.randomUUID() + (video ? ".mp4" : ".jpg")).build();
    }

    static void purge(Context context) {
        File[] files = folder(context).listFiles();
        if (files != null) for (File file : files) file.delete();
    }

    private File file(Uri uri) {
        String path = uri.getEncodedPath();
        if (!authority(getContext()).equals(uri.getEncodedAuthority()) || path == null
                || !path.matches("/[0-9a-f-]{36}[.](?:jpg|mp4)")) {
            throw new IllegalArgumentException();
        }
        return new File(folder(getContext()), path.substring(1));
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) {
        return file(uri).getName().endsWith(".mp4") ? "video/mp4" : "image/jpeg";
    }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.parseMode(mode));
    }
    @Override public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) {
        File file = file(uri);
        if (columns == null) columns = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(columns);
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String column : columns) {
            if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add(file.getName());
            else if (OpenableColumns.SIZE.equals(column)) row.add(file.length());
            else row.add(null);
        }
        return cursor;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues v, String w, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String w, String[] args) { throw new UnsupportedOperationException(); }
}
