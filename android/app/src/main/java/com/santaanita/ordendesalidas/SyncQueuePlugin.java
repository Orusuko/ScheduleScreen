package com.santaanita.ordendesalidas;

import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Encola un envío cuando haya red. No usa alarmas ni pide salir del ahorro de batería.
 */
@CapacitorPlugin(name = "SyncQueue")
public class SyncQueuePlugin extends Plugin {
    static final String FILE = "sync-pending.json";
    static final String WORK = "sync-marks";

    @PluginMethod
    public void enqueue(PluginCall call) {
        String url = call.getString("url", "");
        String key = call.getString("key", "");
        String body = call.getString("body", "");
        if (url.isEmpty() || key.isEmpty()) {
            call.resolve();
            return;
        }
        try {
            JSONObject payload = new JSONObject();
            payload.put("url", url);
            payload.put("key", key);
            payload.put("body", body);
            File file = new File(getContext().getFilesDir(), FILE);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }
            Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
            OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(SyncWorker.class)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build();
            WorkManager.getInstance(getContext()).enqueueUniqueWork(WORK, ExistingWorkPolicy.REPLACE, request);
            call.resolve();
        } catch (Exception error) {
            call.reject("No se pudo dejar el envío pendiente", error);
        }
    }
}
