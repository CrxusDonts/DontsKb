package com.ddonts.dontskb.mobile;

import android.app.Activity;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileNotFoundException;

/** Separate test APK, with no dependence on classes loaded from the target app. */
public class ShareSenderActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        String text = getIntent().getStringExtra("shareText");
        if (text == null || !text.startsWith("Android-image-share-") || text.length() > 200) throw new IllegalArgumentException();
        File file = new File(getCacheDir(), "android-shared.png");
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(Base64.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=", Base64.DEFAULT));
        } catch (java.io.IOException error) { throw new IllegalStateException(error); }
        Uri uri = Uri.parse("content://" + getPackageName() + ".sender/android-shared.png");
        startActivity(new Intent(Intent.ACTION_SEND).setType("image/png")
            .setClassName("com.ddonts.dontskb.mobile.debug", "com.ddonts.dontskb.mobile.MainActivity")
            .putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_TEXT, text)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        finish();
    }

    public static class Images extends ContentProvider {
        @Override public boolean onCreate() { return true; }
        private File file(Uri uri) {
            if (!"/android-shared.png".equals(uri.getPath())) throw new IllegalArgumentException();
            return new File(getContext().getCacheDir(), "android-shared.png");
        }
        @Override public String getType(Uri uri) { file(uri); return "image/png"; }
        @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
            MatrixCursor cursor = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
            cursor.addRow(new Object[]{"android-shared.png", file(uri).length()});
            return cursor;
        }
        @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
            if (!"r".equals(mode)) throw new FileNotFoundException();
            return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY);
        }
        @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
        @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { throw new UnsupportedOperationException(); }
        @Override public int delete(Uri uri, String selection, String[] args) { throw new UnsupportedOperationException(); }
    }
}
