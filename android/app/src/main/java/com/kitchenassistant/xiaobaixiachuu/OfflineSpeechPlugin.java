package com.kitchenassistant.xiaobaixiachuu;

import android.Manifest;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.MediaRecorder;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.StorageService;

@CapacitorPlugin(name = "OfflineSpeech", permissions = {
    @Permission(alias = "speechRecognition", strings = { Manifest.permission.RECORD_AUDIO })
})
public class OfflineSpeechPlugin extends Plugin {
    private static final int RATE = 16000;
    private static final String MODEL = "vosk-model-small-cn-0.22";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicInteger generation = new AtomicInteger();
    private volatile boolean background;
    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("speechRecognition") != PermissionState.GRANTED || background) {
            call.reject("请在前台开启麦克风权限");
            return;
        }
        int id = generation.incrementAndGet();
        worker.execute(() -> listen(id, call));
    }

    private void listen(int id, PluginCall call) {
        boolean started = false;
        AudioRecord mic = null;
        AcousticEchoCanceler echo = null;
        try (Model model = new Model(StorageService.sync(getContext(), MODEL, "speech"));
             Recognizer decoder = new Recognizer(model, RATE)) {
            if (generation.get() != id) {
                call.reject("已取消");
                return;
            }
            int channel = AudioFormat.CHANNEL_IN_MONO;
            int format = AudioFormat.ENCODING_PCM_16BIT;
            int min = AudioRecord.getMinBufferSize(RATE, channel, format);
            if (min <= 0) throw new IOException("不支持 16 kHz 录音");
            mic = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,
                RATE, channel, format, Math.max(min * 2, RATE * 2));
            // Keep recognition available on devices without a working hardware AEC.
            try {
                if (AcousticEchoCanceler.isAvailable()) {
                    echo = AcousticEchoCanceler.create(mic.getAudioSessionId());
                    if (echo != null) echo.setEnabled(true);
                }
            } catch (RuntimeException ignored) { }
            mic.startRecording();
            if (mic.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                throw new IOException("无法录音，请检查麦克风是否被占用");
            }
            call.resolve();
            started = true;
            short[] frame = new short[1600];
            String previousPartial = "";
            while (generation.get() == id) {
                int count = mic.read(frame, 0, frame.length);
                if (count <= 0) throw new IOException("录音中断：" + count);
                if (!decoder.acceptWaveForm(frame, count)) {
                    String partial = new JSONObject(decoder.getPartialResult()).optString("partial").replace(" ", "");
                    if (!partial.equals(previousPartial) && generation.get() == id) {
                        previousPartial = partial;
                        if (!partial.isEmpty()) notifyListeners("partial", new JSObject().put("text", partial));
                    }
                    continue;
                }
                previousPartial = "";
                String text = new JSONObject(decoder.getResult()).optString("text").replace(" ", "");
                if (!text.isEmpty() && generation.get() == id) {
                    notifyListeners("transcript", new JSObject().put("text", text));
                }
            }
        } catch (Exception | LinkageError e) {
            String message = "离线识别失败：" + e.getMessage();
            if (!started) call.reject(message);
            else if (generation.get() == id) notifyListeners("failure", new JSObject().put("message", message));
        } finally {
            if (echo != null) echo.release();
            if (mic != null) mic.release();
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        generation.incrementAndGet();
        call.resolve();
    }

    @Override protected void handleOnPause() {
        background = true;
        generation.incrementAndGet();
        notifyListeners("failure", new JSObject().put("message", "已暂停录音，请重新开启语音控制"));
    }

    @Override protected void handleOnResume() { background = false; }

    @Override protected void handleOnDestroy() {
        generation.incrementAndGet();
        worker.shutdown();
    }
}
