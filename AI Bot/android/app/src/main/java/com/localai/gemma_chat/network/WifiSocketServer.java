package com.localai.gemma_chat.network;

import android.util.Log;
import com.localai.gemma_chat.dispatch.CommandDispatcher;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

public class WifiSocketServer {
    private static final String TAG = "WifiSocketServer";
    private final int port;
    private final CommandDispatcher dispatcher;
    private final LogCallback logCallback;
    private ServerSocket serverSocket;
    private volatile boolean isRunning = false;
    private Thread serverThread;

    public interface LogCallback {
        void onLog(String msg);
    }

    public WifiSocketServer(int port, CommandDispatcher dispatcher, LogCallback callback) {
        this.port = port;
        this.dispatcher = dispatcher;
        this.logCallback = callback;
    }

    public void start() {
        isRunning = true;
        serverThread = new Thread(() -> {
            try {
                serverSocket = new ServerSocket(port);
                if (logCallback != null) logCallback.onLog("[Wi-Fi] Server active on port " + port);

                while (isRunning) {
                    Socket client = null;
                    try {
                        client = serverSocket.accept();
                    } catch (Exception e) {
                        if (!isRunning) break;
                        continue;
                    }

                    if (client != null) {
                        if (logCallback != null) logCallback.onLog("[Wi-Fi] PC connected from " + client.getInetAddress().getHostAddress());
                        handleClient(client);
                    }
                }
            } catch (Exception e) {
                if (logCallback != null) logCallback.onLog("[Wi-Fi Error] " + e.getMessage());
            }
        });
        serverThread.start();
    }

    private void handleClient(Socket socket) {
        new Thread(() -> {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                 OutputStreamWriter writer = new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8)) {

                while (isRunning && !socket.isClosed()) {
                    String line = reader.readLine();
                    if (line == null) break;
                    if (line.trim().isEmpty()) continue;

                    if (logCallback != null) logCallback.onLog("[Received via Wi-Fi] " + line);
                    String resp = dispatcher.processCommandJson(line);
                    if (logCallback != null) logCallback.onLog("[Response] " + resp);

                    writer.write(resp + "\n");
                    writer.flush();
                }
            } catch (Exception e) {
                Log.w(TAG, "Wi-Fi client error: " + e.getMessage());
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
        if (logCallback != null) logCallback.onLog("[Wi-Fi] Server stopped.");
    }
}
