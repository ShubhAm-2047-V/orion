package com.localai.gemma_chat.network;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import android.util.Log;
import com.localai.gemma_chat.dispatch.CommandDispatcher;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

public class BluetoothRfcommServer {
    private static final String TAG = "BTRfcommServer";
    private static final String SERVICE_NAME = "OrionMobileAgent";
    public static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    private final CommandDispatcher dispatcher;
    private final LogCallback logCallback;
    private BluetoothServerSocket serverSocket;
    private volatile boolean isRunning = false;
    private Thread serverThread;

    public interface LogCallback {
        void onLog(String msg);
    }

    public BluetoothRfcommServer(CommandDispatcher dispatcher, LogCallback callback) {
        this.dispatcher = dispatcher;
        this.logCallback = callback;
    }

    @SuppressLint("MissingPermission")
    public void start() {
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            if (logCallback != null) logCallback.onLog("[Bluetooth] Adapter disabled or unavailable.");
            return;
        }

        isRunning = true;
        serverThread = new Thread(() -> {
            while (isRunning) {
                try {
                    if (serverSocket == null) {
                        serverSocket = adapter.listenUsingRfcommWithServiceRecord(SERVICE_NAME, SPP_UUID);
                        if (logCallback != null) logCallback.onLog("[Bluetooth] Listening for PC connections...");
                    }

                    BluetoothSocket socket = serverSocket.accept();
                    if (socket != null) {
                        String devName = socket.getRemoteDevice().getName();
                        if (logCallback != null) logCallback.onLog("[Bluetooth] Connected from: " + (devName != null ? devName : socket.getRemoteDevice().getAddress()));
                        handleClient(socket);
                    }
                } catch (Exception e) {
                    if (!isRunning) break;
                    try {
                        if (serverSocket != null) serverSocket.close();
                    } catch (Exception ignored) {}
                    serverSocket = null;
                    try { Thread.sleep(15000); } catch (InterruptedException ignored) {}
                }
            }
        });
        serverThread.start();
    }

    private void handleClient(BluetoothSocket socket) {
        new Thread(() -> {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                 OutputStreamWriter writer = new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8)) {

                while (isRunning && socket.isConnected()) {
                    String line = reader.readLine();
                    if (line == null) break;
                    if (line.trim().isEmpty()) continue;

                    if (logCallback != null) logCallback.onLog("[Received via Bluetooth] " + line);
                    String resp = dispatcher.processCommandJson(line);
                    if (logCallback != null) logCallback.onLog("[Response] " + resp);

                    writer.write(resp + "\n");
                    writer.flush();
                }
            } catch (Exception e) {
                Log.w(TAG, "Client socket error: " + e.getMessage());
            } finally {
                try { socket.close(); } catch (Exception ignored) {}
            }
        }).start();
    }

    public void stop() {
        isRunning = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (Exception ignored) {}
        if (serverThread != null) serverThread.interrupt();
        if (logCallback != null) logCallback.onLog("[Bluetooth] Server stopped.");
    }
}
