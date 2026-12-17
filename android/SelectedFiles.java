package app.artsoul.pulse.preview;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient.FileChooserParams;

import java.util.ArrayList;
import java.util.Locale;

/** Scopes each request to a system chooser or camera. No persistent document grants. */
final class SelectedFiles {
    private static final int ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION
        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private final Context context;
    private final ValueCallback<Uri[]> callback;
    private final String kind;
    private final boolean multi, capture;
    private Uri destination;
    private Uri[] chosen;

    SelectedFiles(Context context, ValueCallback<Uri[]> cb, FileChooserParams params) {
        this.context = context;
        this.callback = cb;
        String accept = String.join(",", params.getAcceptTypes()).toLowerCase(Locale.ROOT);
        if (accept.contains("image/")) kind = "image/*";
        else if (accept.contains("video/")) kind = "video/*";
        else if (accept.contains("audio/")) kind = "audio/*";
        else if (accept.contains("vcard") || accept.contains(".vcf")) kind = "text/vcard";
        else if (accept.contains("gguf") || accept.contains("application/octet-stream")) kind = "gguf";
        else throw new IllegalArgumentException();
        capture = params.isCaptureEnabled() && ("image/*".equals(kind) || "video/*".equals(kind));
        multi = !capture && "image/*".equals(kind) && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
    }

    Intent intent() {
        if (capture) {
            boolean video = "video/*".equals(kind);
            destination = CaptureProvider.create(context, video);
            Intent camera = new Intent(video ? MediaStore.ACTION_VIDEO_CAPTURE : MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, destination).addFlags(ACCESS);
            camera.setClipData(ClipData.newRawUri("Pulse", destination));
            return camera;
        }
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multi).putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        if ("gguf".equals(kind)) return picker.setType("*/*");
        if ("text/vcard".equals(kind)) return picker.setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"text/vcard","text/x-vcard"});
        return picker.setType(kind);
    }

    private boolean valid(Uri uri) {
        if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null
                || CaptureProvider.authority(context).equals(uri.getAuthority())) return false;
        if (!"gguf".equals(kind)) return true;
        String[] columns = {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        try (Cursor cursor = context.getContentResolver().query(uri, columns, null, null, null)) {
            if (cursor == null || !cursor.moveToFirst()) return false;
            String name = cursor.getString(cursor.getColumnIndexOrThrow(columns[0]));
            long bytes = cursor.getLong(cursor.getColumnIndexOrThrow(columns[1]));
            return name != null && name.toLowerCase(Locale.ROOT).endsWith(".gguf") &&
                bytes > 0 && bytes <= 512L * 1024 * 1024;
        }
    }

    void receive(int resultCode, Intent result) {
        revoke();
        if (resultCode != Activity.RESULT_OK) return;
        if (capture) {
            chosen = new Uri[]{destination};
            return;
        }
        if (result == null) return;
        ClipData data = result.getClipData();
        int n = data == null ? 1 : data.getItemCount();
        if (n < 1 || n > (multi ? 32 : 1)) throw new IllegalArgumentException();
        ArrayList<Uri> uris = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            Uri uri = data == null ? result.getData() : data.getItemAt(i).getUri();
            if (!valid(uri)) throw new IllegalArgumentException();
            uris.add(uri);
        }
        chosen = uris.toArray(new Uri[0]);
    }

    private void revoke() {
        if (destination != null) context.revokeUriPermission(destination, ACCESS);
    }

    void complete(boolean unlocked) {
        revoke();
        callback.onReceiveValue(unlocked ? chosen : null);
    }
}
