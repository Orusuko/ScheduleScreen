package com.santaanita.ordendesalidas;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;

/** Muestra el aviso en el canal de salidas y abre Inicio al tocarlo. */
public final class AlertNotifier {
    public static final String CHANNEL_ID = "salidas";
    public static final String BREAKS_CHANNEL_ID = "descansos";

    private AlertNotifier() {}

    public static void show(Context context, int id, String title, String body, String channelId) {
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        boolean breaks = BREAKS_CHANNEL_ID.equals(channelId);
        String target = breaks ? BREAKS_CHANNEL_ID : CHANNEL_ID;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = breaks
                ? new NotificationChannel(target, "Descansos del personal", NotificationManager.IMPORTANCE_HIGH)
                : new NotificationChannel(target, "Salidas de sala", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription(breaks ? "Quién se va a descanso y cuándo debe regresar" : "Avisos antes de cada salida");
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        }
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(
            context,
            0,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, target)
            .setSmallIcon(R.drawable.ic_stat_salidas)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(content)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setColor(0xFF7C3AED);
        manager.notify(id, builder.build());
    }
}
