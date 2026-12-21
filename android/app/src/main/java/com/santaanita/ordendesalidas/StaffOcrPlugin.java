package com.santaanita.ordendesalidas;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.common.MlKitException;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

/**
 * Lee el texto de la foto de horarios en el teléfono, sin internet.
 * El modelo vive en Google Play Services; la app solo lo usa al tocar «Leer foto».
 */
@CapacitorPlugin(name = "StaffOcr")
public class StaffOcrPlugin extends Plugin {
    @PluginMethod
    public void read(PluginCall call) {
        String base64 = call.getString("base64");
        if (base64 == null || base64.isEmpty()) {
            call.reject("No llegó la foto.");
            return;
        }
        Bitmap bitmap;
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException error) {
            call.reject("La foto no se pudo abrir.");
            return;
        }
        if (bitmap == null) {
            call.reject("La foto no se pudo abrir.");
            return;
        }
        final int width = bitmap.getWidth();
        final int height = bitmap.getHeight();
        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        recognizer
            .process(InputImage.fromBitmap(bitmap, 0))
            .addOnSuccessListener(text -> {
                JSArray words = new JSArray();
                for (Text.TextBlock block : text.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        for (Text.Element element : line.getElements()) {
                            Rect box = element.getBoundingBox();
                            if (box == null) continue;
                            JSObject word = new JSObject();
                            word.put("text", element.getText());
                            word.put("left", box.left);
                            word.put("top", box.top);
                            word.put("right", box.right);
                            word.put("bottom", box.bottom);
                            words.put(word);
                        }
                    }
                }
                JSObject result = new JSObject();
                result.put("width", width);
                result.put("height", height);
                result.put("words", words);
                call.resolve(result);
            })
            .addOnFailureListener(error -> {
                if (error instanceof MlKitException && ((MlKitException) error).getErrorCode() == MlKitException.UNAVAILABLE) {
                    call.reject("El lector de texto aún se descarga con Google Play Services. Conéctate a internet un momento y vuelve a intentar.");
                } else {
                    call.reject("No se pudo leer la foto.", error instanceof Exception ? (Exception) error : null);
                }
            })
            .addOnCompleteListener(task -> {
                recognizer.close();
                bitmap.recycle();
            });
    }
}
