package com.santaanita.ordendesalidas;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.File;
import java.io.FileInputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Sube las marcas pendientes cuando Android permite usar la red. No programa alarmas. */
public class SyncWorker extends Worker {
    public SyncWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        try {
            File file = new File(getApplicationContext().getFilesDir(), SyncQueuePlugin.FILE);
            byte[] raw = readAll(file);
            if (raw.length == 0) return Result.success();
            JSONObject payload = new JSONObject(new String(raw, StandardCharsets.UTF_8));
            HttpURLConnection connection = (HttpURLConnection) new URL(payload.getString("url") + "/v1/marks").openConnection();
            connection.setRequestMethod("PUT");
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(20000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Authorization", "Bearer " + payload.getString("key"));
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("X-Device-Id", new JSONObject(payload.getString("body")).optString("deviceId", "android"));
            byte[] body = payload.getString("body").getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body);
            }
            int code = connection.getResponseCode();
            connection.disconnect();
            if (code >= 200 && code < 300) return Result.success();
            if (code >= 500 || code == 429) return Result.retry();
            return Result.failure();
        } catch (Exception error) {
            return Result.retry();
        }
    }

    private static byte[] readAll(File file) throws Exception {
        if (!file.exists()) return new byte[0];
        try (FileInputStream in = new FileInputStream(file)) {
            return in.readAllBytes();
        }
    }
}
