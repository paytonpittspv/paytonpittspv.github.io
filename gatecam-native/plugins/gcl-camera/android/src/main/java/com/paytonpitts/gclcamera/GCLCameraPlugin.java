package com.paytonpitts.gclcamera;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.agesignals.AgeSignalsAccessRequest;
import com.google.android.play.agesignals.AgeSignalsManager;
import com.google.android.play.agesignals.AgeSignalsManagerFactory;
import com.google.android.play.agesignals.AgeSignalsRequest;
import com.google.android.play.agesignals.ApplicableAgeFeaturesRequest;
import com.google.android.play.agesignals.model.AgeSignalsStatus;
import com.google.android.play.agesignals.model.ApplicableAgeFeature;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/**
 * The Android side of the GateCamLive plugin. A web view on Android can't open the share sheet, save a file,
 * print, or keep the screen on, so the app does those here. There is no high-speed camera on Android:
 * info(), record() and focus() are left out, and the web app hides those controls when they are missing.
 *
 * JS: Capacitor.Plugins.GCLCamera
 *   share({ b64, name, mime, save }) -> { completed } or { saved: true }
 *   print({ name }) -> {} once the print screen closes
 *   keepAwake({ on })
 *   sideways({ on })
 *   age() -> { status, lower?, upper? }
 */
@CapacitorPlugin(name = "GCLCamera")
public class GCLCameraPlugin extends Plugin {

    /** save: true puts a picture or video straight into the gallery; anything else opens the share sheet. */
    @PluginMethod
    public void share(PluginCall call) {
        String b64 = call.getString("b64");
        if (b64 == null || b64.isEmpty()) {
            call.reject("Nothing to share");
            return;
        }
        String name = new File(call.getString("name", "GateCamLive")).getName();
        String mime = call.getString("mime", "image/png").split(";")[0].trim();
        boolean save = Boolean.TRUE.equals(call.getBoolean("save", false));
        boolean media = mime.startsWith("image/") || mime.startsWith("video/");
        try {
            byte[] data = Base64.decode(b64, Base64.DEFAULT);
            // Android 9 and older need a storage permission to write to the gallery, so they get the share sheet instead
            if (save && media && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                saveToGallery(data, name, mime);
                call.resolve(new JSObject().put("saved", true));
                return;
            }
            Uri uri = writeShared(data, name);
            getActivity().runOnUiThread(() -> openShareSheet(call, uri, name, mime));
        } catch (IOException | IllegalArgumentException e) {
            call.reject(save ? "Couldn't save the file" : "Couldn't write the file", e);
        }
    }

    private void openShareSheet(PluginCall call, Uri uri, String name, String mime) {
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.setClipData(ClipData.newUri(getContext().getContentResolver(), name, uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(send, null));
            call.resolve(new JSObject().put("completed", true));
        } catch (RuntimeException e) {
            call.reject("Couldn't open the share sheet", e);
        }
    }

    private Uri writeShared(byte[] data, String name) throws IOException {
        File dir = new File(getContext().getCacheDir(), "shared");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No cache folder");
        // clear out files shared more than a day ago; newer ones may still be uploading in another app
        File[] old = dir.listFiles();
        long dayAgo = System.currentTimeMillis() - 24L * 60 * 60 * 1000;
        if (old != null) for (File f : old) if (f.lastModified() < dayAgo) f.delete();
        File file = new File(dir, name);
        try (OutputStream out = new FileOutputStream(file)) {
            out.write(data);
        }
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
    }

    private void saveToGallery(byte[] data, String name, String mime) throws IOException {
        boolean image = mime.startsWith("image/");
        Uri collection = image
            ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            : MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(
            MediaStore.MediaColumns.RELATIVE_PATH,
            (image ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_MOVIES) + "/GateCamLive"
        );
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        ContentResolver cr = getContext().getContentResolver();
        Uri uri = cr.insert(collection, v);
        if (uri == null) throw new IOException("The gallery didn't accept the file");
        try (OutputStream out = cr.openOutputStream(uri)) {
            if (out == null) throw new IOException("The gallery didn't accept the file");
            out.write(data);
        } catch (IOException e) {
            cr.delete(uri, null, null);
            throw e;
        }
        v.clear();
        v.put(MediaStore.MediaColumns.IS_PENDING, 0);
        cr.update(uri, v, null, null);
    }

    /** Print the page on screen. Resolves when the print screen closes, so the web app can leave its print layout. */
    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "GateCamLive report");
        getActivity().runOnUiThread(() -> {
            PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            if (pm == null) {
                call.reject("Printing isn't available on this phone");
                return;
            }
            PrintDocumentAdapter page = getBridge().getWebView().createPrintDocumentAdapter(name);
            PrintDocumentAdapter adapter = new PrintDocumentAdapter() {
                @Override
                public void onStart() {
                    page.onStart();
                }

                @Override
                public void onLayout(PrintAttributes was, PrintAttributes now, CancellationSignal c, LayoutResultCallback cb, Bundle extras) {
                    page.onLayout(was, now, c, cb, extras);
                }

                @Override
                public void onWrite(PageRange[] pages, ParcelFileDescriptor to, CancellationSignal c, WriteResultCallback cb) {
                    page.onWrite(pages, to, c, cb);
                }

                @Override
                public void onFinish() {
                    page.onFinish();
                    call.resolve();
                }
            };
            try {
                pm.print(name, adapter, new PrintAttributes.Builder().build());
            } catch (RuntimeException e) {
                call.reject("Couldn't open the print screen", e);
            }
        });
    }

    /**
     * The user's age range from Google Play, asked for only where the law makes apps ask (Texas, California and others).
     * status: 'none' (no law applies here), 'shared', 'notShared' or 'verify' (Google Play still has to check the age).
     * Nothing is saved here, and the web app keeps the answer in memory only.
     */
    @PluginMethod
    public void age(PluginCall call) {
        try {
            AgeSignalsManager m = AgeSignalsManagerFactory.create(getContext().getApplicationContext());
            m
                .getApplicableAgeFeatures(ApplicableAgeFeaturesRequest.builder().build())
                .addOnSuccessListener(f -> {
                    if (f.features().contains(ApplicableAgeFeature.MANDATORY_SHARING)) askAge(call, m);
                    else call.resolve(new JSObject().put("status", "none"));
                })
                .addOnFailureListener(e -> call.reject("Age check unavailable", e));
        } catch (RuntimeException e) {
            call.reject("Age check unavailable", e);
        }
    }

    private void askAge(PluginCall call, AgeSignalsManager m) {
        m
            .requestAgeSignalsAccess(AgeSignalsAccessRequest.builder().setActivity(getActivity()).build())
            .addOnSuccessListener(access -> {
                Integer status = access.ageSignalsStatus();
                if (status == null || status != AgeSignalsStatus.SHARED) {
                    boolean verify = status != null && status == AgeSignalsStatus.VERIFICATION_REQUIRED;
                    call.resolve(new JSObject().put("status", verify ? "verify" : "notShared"));
                    return;
                }
                m
                    .checkAgeSignals(AgeSignalsRequest.builder().build())
                    .addOnSuccessListener(r -> {
                        JSObject out = new JSObject().put("status", "shared");
                        if (r.ageLower() != null) out.put("lower", r.ageLower());
                        if (r.ageUpper() != null) out.put("upper", r.ageUpper());
                        call.resolve(out);
                    })
                    .addOnFailureListener(e -> call.reject("Age check unavailable", e));
            })
            .addOnFailureListener(e -> call.reject("Age check unavailable", e));
    }

    /** Keep the screen on while the phone is on the tripod timing. */
    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    /** Hold the screen sideways, either way up, while the camera is marking or timing. Works with rotation lock on. */
    @PluginMethod
    public void sideways(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            getActivity().setRequestedOrientation(
                on ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            );
            call.resolve();
        });
    }
}
