package com.localai.gemma_chat

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.localai.gemma_chat.service.MobileAgentService
import com.localai.gemma_chat.service.OrionAccessibilityService
import java.net.Inet4Address
import java.net.NetworkInterface
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.SamplerConfig
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class MainActivity : FlutterFragmentActivity() {

    companion object {
        private const val METHOD_CHANNEL = "com.localai.gemma_chat/llm"
        private const val EVENT_CHANNEL = "com.localai.gemma_chat/llm_stream"
        private const val AGENT_METHOD_CHANNEL = "com.localai.gemma_chat/agent"
        private const val AGENT_EVENT_CHANNEL = "com.localai.gemma_chat/agent_events"
        private const val VOICE_METHOD_CHANNEL = "com.localai.gemma_chat/voice"
        private const val VOICE_EVENT_CHANNEL = "com.localai.gemma_chat/voice_events"
        private const val REQ_MOBILE_PERMS = 4091
        private const val REQ_AUDIO_PERM = 4092
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val mutex = OrionEngineBridge.mutex

    private var llmEngine: Engine? = null
    private var activeConversation: Conversation? = null
    private var activeConversationId: Int? = null
    private var loadedModelPath: String? = null
    private var loadedBackend: String? = null
    private var loadedMaxTokens: Int? = null
    private var lastModelPathForReload: String? = null
    private var lastBackendForReload: String? = null
    private var lastMaxTokensForReload: Int? = null

    private var eventSink: EventChannel.EventSink? = null
    private var agentEventSink: EventChannel.EventSink? = null
    private var voiceEventSink: EventChannel.EventSink? = null
    private var speechRecognizer: SpeechRecognizer? = null
    private var textToSpeech: TextToSpeech? = null
    private var ttsReady = false
    private var pendingTtsCallback: (() -> Unit)? = null
    private var pendingVoiceStartResult: MethodChannel.Result? = null
    private var pendingVoiceCallGreeting: String? = null
    private var generationJob: Job? = null
    private var voiceTtsJob: Job? = null
    private var voiceMediaPlayer: android.media.MediaPlayer? = null
    private var backgroundUnloadJob: Job? = null
    private val stopRequested = AtomicBoolean(false)
    @Volatile
    private var isActivityInForeground = false
    @Volatile
    private var isCallAudioActive = false
    private var proximityWakeLock: android.os.PowerManager.WakeLock? = null

    private var pendingCameraResult: MethodChannel.Result? = null
    private var pendingCameraFile: File? = null
    private lateinit var cameraLauncher: ActivityResultLauncher<Intent>

    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        handleIncomingCallIntent(intent)
        cameraLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) { activityResult ->
            val res = pendingCameraResult
            val file = pendingCameraFile
            pendingCameraResult = null
            pendingCameraFile = null
            if (activityResult.resultCode == Activity.RESULT_OK && file != null && file.exists() && file.length() > 0L) {
                res?.success(file.absolutePath)
            } else {
                res?.success(null)
            }
        }
        startMobileAgentServiceSafe()
    }

    @Suppress("DEPRECATION")
    private fun enableHighestRefreshRate() {
        runCatching {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
                val modes = display?.supportedModes ?: return@runCatching
                val best = modes.maxByOrNull { it.refreshRate } ?: return@runCatching
                val params = window.attributes
                params.preferredDisplayModeId = best.modeId
                window.attributes = params
            }
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        EventChannel(flutterEngine.dartExecutor.binaryMessenger, EVENT_CHANNEL)
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    eventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    eventSink = null
                }
            })

        EventChannel(flutterEngine.dartExecutor.binaryMessenger, AGENT_EVENT_CHANNEL)
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    agentEventSink = events
                    MobileAgentService.logListener = MobileAgentService.LogListener { msg ->
                        runOnUiThread {
                            agentEventSink?.success(
                                mapOf(
                                    "type" to "log",
                                    "message" to msg,
                                    "timestamp" to System.currentTimeMillis()
                                )
                            )
                        }
                    }
                }

                override fun onCancel(arguments: Any?) {
                    agentEventSink = null
                    MobileAgentService.logListener = null
                }
            })

        EventChannel(flutterEngine.dartExecutor.binaryMessenger, VOICE_EVENT_CHANNEL)
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    voiceEventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    voiceEventSink = null
                }
            })

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, VOICE_METHOD_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "startListening" -> startVoiceListening(result)
                    "stopListening" -> {
                        stopVoiceListening()
                        result.success(true)
                    }
                    "speakText" -> {
                        val text = call.argument<String>("text") ?: ""
                        speakVoiceText(text)
                        result.success(true)
                    }
                    "stopSpeaking" -> {
                        stopVoiceSpeaking()
                        result.success(true)
                    }
                    "setAudioRoute" -> {
                        val earpiece = call.argument<Boolean>("earpiece") ?: false
                        setVoiceAudioRoute(earpiece)
                        result.success(true)
                    }
                    "disposeVoice" -> {
                        disposeVoiceEngine()
                        result.success(true)
                    }
                    "consumePendingVoiceCall" -> {
                        val g = pendingVoiceCallGreeting
                        pendingVoiceCallGreeting = null
                        result.success(g)
                    }
                    else -> result.notImplemented()
                }
            }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, AGENT_METHOD_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getAgentStatus" -> {
                        result.success(buildAgentStatusMap())
                    }
                    "startMobileAgent" -> {
                        startMobileAgentServiceSafe()
                        MobileAgentService.restartBluetoothIfNeeded()
                        result.success(true)
                    }
                    "openAccessibilitySettings" -> {
                        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                        result.success(true)
                    }
                    "requestMobilePermissions" -> {
                        requestAllMobilePermissions()
                        result.success(true)
                    }
                    "getInstalledApps" -> {
                        scope.launch(Dispatchers.IO) {
                            val apps = loadInstalledLaunchableApps()
                            withContext(Dispatchers.Main) {
                                result.success(apps)
                            }
                        }
                    }
                    "setLockedApps" -> {
                        val pkgs = call.argument<List<String>>("packages") ?: emptyList()
                        saveLockedApps(pkgs)
                        result.success(true)
                    }
                    else -> result.notImplemented()
                }
            }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, METHOD_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "initModel" -> {
                        val modelPath = call.argument<String>("modelPath") ?: ""
                        val backend = call.argument<String>("backend") ?: "GPU"
                        val maxTokens = call.argument<Int>("maxTokens") ?: 2048
                        scope.launch {
                            try {
                                val actualBackend = initializeEngine(modelPath, backend, maxTokens)
                                result.success(mapOf("backend" to actualBackend))
                            } catch (e: Throwable) {
                                result.error(
                                    "INIT_FAILED",
                                    e.localizedMessage ?: "Failed to initialize Gemma 4 E2B",
                                    null
                                )
                            }
                        }
                    }

                    "generateReply" -> {
                        val conversationId = call.argument<Int>("conversationId") ?: -1
                        val systemPrompt = call.argument<String>("systemPrompt") ?: ""
                        val prompt = call.argument<String>("prompt") ?: ""
                        val imagePath = call.argument<String>("imagePath")
                        val temperature = call.argument<Double>("temperature") ?: 0.7
                        val topK = call.argument<Int>("topK") ?: 40
                        val topP = call.argument<Double>("topP") ?: 0.95
                        val forceReset = call.argument<Boolean>("forceReset") ?: false

                        @Suppress("UNCHECKED_CAST")
                        val historyRaw = call.argument<List<Map<String, String>>>("history") ?: emptyList()

                        startGeneration(
                            conversationId = conversationId,
                            systemPrompt = systemPrompt,
                            historyRaw = historyRaw,
                            prompt = prompt,
                            imagePath = imagePath,
                            temperature = temperature,
                            topK = topK,
                            topP = topP,
                            forceReset = forceReset
                        )
                        result.success(null)
                    }

                    "stopGeneration" -> {
                        stopRequested.set(true)
                        runCatching { activeConversation?.cancelProcess() }
                        generationJob?.cancel()
                        generationJob = null
                        result.success(null)
                    }

                    "resetSession" -> {
                        scope.launch {
                            mutex.withLock {
                                runCatching { activeConversation?.close() }
                                activeConversation = null
                                activeConversationId = null
                            }
                            result.success(null)
                        }
                    }

                    "getModelsDir" -> {
                        val dir = File(filesDir, "models").apply { if (!exists()) mkdirs() }
                        result.success(dir.absolutePath)
                    }

                    "extractTextFromFile" -> {
                        val filePath = call.argument<String>("filePath") ?: ""
                        scope.launch {
                            try {
                                val text = withContext(Dispatchers.IO) {
                                    extractTextFromLocalFile(filePath)
                                }
                                result.success(text)
                            } catch (e: Throwable) {
                                result.error(
                                    "OCR_FAILED",
                                    e.localizedMessage ?: "Failed to read file",
                                    null
                                )
                            }
                        }
                    }

                    "exportDocument" -> {
                        val format = call.argument<String>("format") ?: "pdf"
                        val title = call.argument<String>("title") ?: "GemmaChat Document"
                        val content = call.argument<String>("content") ?: ""
                        scope.launch {
                            try {
                                val file = withContext(Dispatchers.IO) {
                                    if (format.equals("pptx", ignoreCase = true)) {
                                        DocumentExporter.exportPptx(this@MainActivity, title, content)
                                    } else {
                                        DocumentExporter.exportPdf(this@MainActivity, title, content)
                                    }
                                }
                                result.success(file.absolutePath)
                            } catch (e: Throwable) {
                                result.error(
                                    "EXPORT_FAILED",
                                    e.localizedMessage ?: "Failed to export document",
                                    null
                                )
                            }
                        }
                    }

                    "openExportedFile" -> {
                        val path = call.argument<String>("filePath") ?: ""
                        val mimeType = call.argument<String>("mimeType") ?: "application/pdf"
                        runCatching {
                            DocumentExporter.openFile(this@MainActivity, File(path), mimeType)
                        }.onSuccess { result.success(null) }
                            .onFailure { result.error("OPEN_FAILED", it.localizedMessage, null) }
                    }

                    "shareExportedFile" -> {
                        val path = call.argument<String>("filePath") ?: ""
                        val mimeType = call.argument<String>("mimeType") ?: "application/pdf"
                        runCatching {
                            DocumentExporter.shareFile(this@MainActivity, File(path), mimeType)
                        }.onSuccess { result.success(null) }
                            .onFailure { result.error("SHARE_FAILED", it.localizedMessage, null) }
                    }

                    "shareText" -> {
                        val text = call.argument<String>("text") ?: ""
                        val subject = call.argument<String>("subject") ?: "GemmaChat"
                        val intent = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_SUBJECT, subject)
                            putExtra(Intent.EXTRA_TEXT, text)
                        }
                        startActivity(Intent.createChooser(intent, "Share Chat Link"))
                        result.success(null)
                    }

                    "authenticateDevice" -> {
                        val title = call.argument<String>("title") ?: "Unlock GemmaChat"
                        val subtitle = call.argument<String>("subtitle") ?: "Use fingerprint, face, or device PIN"
                        authenticateWithBiometricOrPin(title, subtitle, result)
                    }

                    "capturePhoto" -> {
                        if (pendingCameraResult != null) {
                            result.error("BUSY", "Camera already open", null)
                        } else {
                            try {
                                val photoFile = File(cacheDir, "cam_${System.currentTimeMillis()}.jpg")
                                val uri = FileProvider.getUriForFile(
                                    this@MainActivity,
                                    "${packageName}.fileprovider",
                                    photoFile
                                )
                                val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                                    putExtra(MediaStore.EXTRA_OUTPUT, uri)
                                    addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                                }
                                pendingCameraResult = result
                                pendingCameraFile = photoFile
                                cameraLauncher.launch(intent)
                            } catch (e: Throwable) {
                                pendingCameraResult = null
                                pendingCameraFile = null
                                result.error("CAMERA_FAILED", e.localizedMessage ?: "Unable to open camera", null)
                            }
                        }
                    }

                    else -> result.notImplemented()
                }
            }
    }

    private suspend fun initializeEngine(
        modelPath: String,
        preferredBackend: String,
        maxTokens: Int
    ): String = mutex.withLock {
        val modelFile = File(modelPath)
        require(modelFile.exists() && modelFile.length() > 0L) {
            "Model file not found at $modelPath"
        }

        if (llmEngine != null &&
            loadedModelPath == modelPath &&
            loadedBackend == preferredBackend &&
            loadedMaxTokens == maxTokens
        ) {
            return@withLock loadedBackend ?: preferredBackend
        }

        closeEngineLocked()

        val result = withContext(Dispatchers.IO) {
            tryCreateEngine(modelFile, preferredBackend, maxTokens)
                ?: if (preferredBackend == "GPU") {
                    tryCreateEngine(modelFile, "CPU", maxTokens)
                } else {
                    null
                }
        }

        val (engine, actualBackend) = result
            ?: throw IllegalStateException("Failed to load Gemma 4 E2B on $preferredBackend (and CPU fallback).")

        llmEngine = engine
        loadedModelPath = modelPath
        loadedBackend = actualBackend
        loadedMaxTokens = maxTokens
        lastModelPathForReload = modelPath
        lastBackendForReload = actualBackend
        lastMaxTokensForReload = maxTokens
        OrionEngineBridge.registerEngine(engine, modelPath, actualBackend)
        actualBackend
    }

    private fun tryCreateEngine(
        modelFile: File,
        backendName: String,
        maxTokens: Int
    ): Pair<Engine, String>? {
        val backend = if (backendName == "GPU") Backend.GPU() else Backend.CPU()
        val persistentCacheDir = File(filesDir, "litert_cache").apply { mkdirs() }.absolutePath
        val prefs = getSharedPreferences("orion_engine_prefs", MODE_PRIVATE)
        val prefKey = "vision_backend_$backendName"
        val cachedVision = prefs.getString(prefKey, null)

        val defaultOrder = listOf("NONE", "CPU")
        val orderedTags = if (cachedVision != null && cachedVision in defaultOrder) {
            listOf(cachedVision) + defaultOrder.filter { it != cachedVision }
        } else {
            defaultOrder
        }

        for (tag in orderedTags) {
            val vision: Backend? = when (tag) {
                "CPU" -> Backend.CPU()
                else -> null
            }
            try {
                android.util.Log.i("OrionEngine", "tryCreateEngine: backend=$backendName vision=$tag maxTokens=$maxTokens")
                val config = EngineConfig(
                    modelPath = modelFile.absolutePath,
                    backend = backend,
                    visionBackend = vision,
                    maxNumTokens = maxTokens,
                    cacheDir = persistentCacheDir
                )
                val engine = Engine(config)
                engine.initialize()
                android.util.Log.i("OrionEngine", "tryCreateEngine: SUCCESS backend=$backendName vision=$tag")
                if (cachedVision != tag) {
                    prefs.edit().putString(prefKey, tag).apply()
                }
                return engine to backendName
            } catch (t: Throwable) {
                android.util.Log.e("OrionEngine", "tryCreateEngine: FAILED backend=$backendName vision=$tag", t)
            }
        }
        return null
    }

    private fun startGeneration(
        conversationId: Int,
        systemPrompt: String,
        historyRaw: List<Map<String, String>>,
        prompt: String,
        imagePath: String?,
        temperature: Double,
        topK: Int,
        topP: Double,
        forceReset: Boolean
    ) {
        stopRequested.set(false)
        generationJob?.cancel()
        generationJob = scope.launch {
            try {
                val conversation = mutex.withLock {
                    var engine = llmEngine
                    if (engine == null && lastModelPathForReload != null) {
                        val reloadPath = lastModelPathForReload!!
                        val reloadBackend = lastBackendForReload ?: "GPU"
                        val reloadTokens = lastMaxTokensForReload ?: 2048
                        val res = withContext(Dispatchers.IO) {
                            val mf = File(reloadPath)
                            if (mf.exists()) {
                                tryCreateEngine(mf, reloadBackend, reloadTokens)
                                    ?: if (reloadBackend == "GPU") tryCreateEngine(mf, "CPU", reloadTokens) else null
                            } else null
                        }
                        if (res != null) {
                            llmEngine = res.first
                            loadedModelPath = reloadPath
                            loadedBackend = res.second
                            loadedMaxTokens = reloadTokens
                            OrionEngineBridge.registerEngine(res.first, reloadPath, res.second)
                            engine = res.first
                        }
                    }
                    val activeEngine = engine ?: throw IllegalStateException("Model not initialized")
                    if (forceReset || activeConversation == null || activeConversationId != conversationId) {
                        runCatching { activeConversation?.close() }
                        activeConversation = null

                        val initialMessages = historyRaw.mapNotNull { item ->
                            val role = item["role"]
                            val content = item["content"] ?: return@mapNotNull null
                            when (role) {
                                "user" -> Message.user(content)
                                "model" -> Message.model(content)
                                else -> null
                            }
                        }

                        val convConfig = ConversationConfig(
                            systemInstruction = Contents.of(systemPrompt),
                            initialMessages = initialMessages,
                            samplerConfig = SamplerConfig(
                                topK = topK,
                                topP = topP,
                                temperature = temperature
                            )
                        )
                        activeConversation = activeEngine.createConversation(convConfig)
                        activeConversationId = conversationId
                    }
                    activeConversation!!
                }

                withContext(Dispatchers.IO) {
                    val hasImage = !imagePath.isNullOrBlank() && File(imagePath).exists()
                    val stream = if (hasImage) {
                        conversation.sendMessageAsync(
                            Contents.of(
                                Content.ImageFile(imagePath!!),
                                Content.Text(prompt)
                            )
                        )
                    } else {
                        conversation.sendMessageAsync(prompt)
                    }
                    stream
                        .catch { err ->
                            withContext(Dispatchers.Main) {
                                eventSink?.success(
                                    mapOf(
                                        "type" to "error",
                                        "message" to (err.localizedMessage ?: "Generation error")
                                    )
                                )
                            }
                        }
                        .collect { chunk ->
                            if (stopRequested.get()) return@collect
                            withContext(Dispatchers.Main) {
                                if (!stopRequested.get()) {
                                    eventSink?.success(
                                        mapOf(
                                            "type" to "token",
                                            "text" to chunk.toString()
                                        )
                                    )
                                }
                            }
                        }
                }

                eventSink?.success(mapOf("type" to "done"))
            } catch (e: kotlinx.coroutines.CancellationException) {
                eventSink?.success(mapOf("type" to "done"))
            } catch (e: Throwable) {
                eventSink?.success(
                    mapOf(
                        "type" to "error",
                        "message" to (e.localizedMessage ?: "Generation failed")
                    )
                )
            }
        }
    }

    private fun closeEngineLocked() {
        runCatching { activeConversation?.close() }
        activeConversation = null
        activeConversationId = null
        runCatching { llmEngine?.close() }
        llmEngine = null
        loadedModelPath = null
        loadedBackend = null
        loadedMaxTokens = null
        OrionEngineBridge.clearEngine()
    }

    private suspend fun extractTextFromLocalFile(filePath: String): String {
        val file = File(filePath)
        require(file.exists() && file.isFile) { "File not found: $filePath" }
        val ext = file.extension.lowercase()

        return when (ext) {
            "jpg", "jpeg", "png", "webp", "bmp", "heic", "heif" -> {
                val image = InputImage.fromFilePath(this@MainActivity, Uri.fromFile(file))
                recognizeText(image).trim()
            }
            "pdf" -> extractTextFromPdf(file)
            else -> {
                val raw = file.readText(Charsets.UTF_8)
                if (raw.length > 24000) raw.take(24000) + "\n...[truncated]" else raw
            }
        }
    }

    private suspend fun extractTextFromPdf(file: File): String {
        val pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
        val sb = StringBuilder()
        pfd.use { descriptor ->
            PdfRenderer(descriptor).use { renderer ->
                val maxPages = minOf(renderer.pageCount, 10)
                for (i in 0 until maxPages) {
                    renderer.openPage(i).use { page ->
                        val scale = 2
                        val bitmap = Bitmap.createBitmap(
                            page.width * scale,
                            page.height * scale,
                            Bitmap.Config.ARGB_8888
                        )
                        val canvas = Canvas(bitmap)
                        canvas.drawColor(Color.WHITE)
                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                        val pageText = recognizeText(InputImage.fromBitmap(bitmap, 0)).trim()
                        bitmap.recycle()
                        if (pageText.isNotEmpty()) {
                            sb.append("--- Page ${i + 1} ---\n").append(pageText).append("\n\n")
                        }
                    }
                }
                if (renderer.pageCount > maxPages) {
                    sb.append("[Note: Showing first $maxPages of ${renderer.pageCount} pages]")
                }
            }
        }
        return sb.toString().trim()
    }

    private suspend fun recognizeText(image: InputImage): String =
        suspendCancellableCoroutine { cont ->
            val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
            recognizer.process(image)
                .addOnSuccessListener { visionText ->
                    recognizer.close()
                    if (cont.isActive) cont.resume(visionText.text)
                }
                .addOnFailureListener { err ->
                    recognizer.close()
                    if (cont.isActive) cont.resumeWithException(err)
                }
        }

    private fun authenticateWithBiometricOrPin(
        title: String,
        subtitle: String,
        result: MethodChannel.Result
    ) {
        val authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG or
            BiometricManager.Authenticators.BIOMETRIC_WEAK or
            BiometricManager.Authenticators.DEVICE_CREDENTIAL

        val manager = BiometricManager.from(this)
        if (manager.canAuthenticate(authenticators) != BiometricManager.BIOMETRIC_SUCCESS) {
            // No lock screen / biometric configured on device -> allow access
            result.success(true)
            return
        }

        val executor = ContextCompat.getMainExecutor(this)
        var replied = false
        val prompt = BiometricPrompt(
            this,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(authResult: BiometricPrompt.AuthenticationResult) {
                    if (!replied) {
                        replied = true
                        result.success(true)
                    }
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    if (!replied) {
                        replied = true
                        result.success(false)
                    }
                }

                override fun onAuthenticationFailed() {
                    // User can retry; don't close result yet
                }
            }
        )

        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle(title)
            .setSubtitle(subtitle)
            .setAllowedAuthenticators(authenticators)
            .build()

        prompt.authenticate(promptInfo)
    }

    private fun startMobileAgentServiceSafe() {
        runCatching {
            if (!MobileAgentService.isServiceRunning) {
                val intent = Intent(this, MobileAgentService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(intent)
                } else {
                    startService(intent)
                }
            }
        }
    }

    private fun buildAgentStatusMap(): Map<String, Any> {
        val hasCall = ContextCompat.checkSelfPermission(this, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
        val hasContacts = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
        val hasSms = ContextCompat.checkSelfPermission(this, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
        val hasBt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        return mapOf(
            "serviceRunning" to MobileAgentService.isServiceRunning,
            "accessibilityActive" to OrionAccessibilityService.isServiceActive,
            "modelReady" to OrionEngineBridge.isReady(),
            "ipAddress" to getLocalIpAddress(),
            "wifiPort" to 8888,
            "hasCallPermission" to hasCall,
            "hasContactsPermission" to hasContacts,
            "hasSmsPermission" to hasSms,
            "hasBluetoothPermission" to hasBt
        )
    }

    private fun requestAllMobilePermissions() {
        val perms = mutableListOf(
            Manifest.permission.CALL_PHONE,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.SEND_SMS
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            perms.add(Manifest.permission.BLUETOOTH_CONNECT)
            perms.add(Manifest.permission.BLUETOOTH_SCAN)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        ActivityCompat.requestPermissions(this, perms.toTypedArray(), REQ_MOBILE_PERMS)
    }

    private fun getLocalIpAddress(): String {
        return runCatching {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces.hasMoreElements()) {
                val intf = interfaces.nextElement()
                val addrs = intf.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (!addr.isLoopbackAddress && addr is Inet4Address) {
                        val ip = addr.hostAddress ?: continue
                        if (!ip.startsWith("169.254.")) return ip
                    }
                }
            }
            "127.0.0.1"
        }.getOrDefault("127.0.0.1")
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_MOBILE_PERMS) {
            MobileAgentService.restartBluetoothIfNeeded()
        } else if (requestCode == REQ_AUDIO_PERM) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            val res = pendingVoiceStartResult
            pendingVoiceStartResult = null
            if (granted && res != null) {
                startVoiceListeningInternal(res)
            } else {
                res?.success(false)
                emitVoiceEvent(mapOf("type" to "error", "message" to "Microphone permission denied"))
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingCallIntent(intent)
    }

    private fun handleIncomingCallIntent(intent: Intent?) {
        if (intent?.getBooleanExtra("extra_start_voice_call", false) == true) {
            val greeting = intent.getStringExtra("extra_call_greeting")
                ?: "Hey! I'm on a live Orion call with you now. How can I help?"
            intent.removeExtra("extra_start_voice_call")
            pendingVoiceCallGreeting = greeting
            emitVoiceEvent(mapOf("type" to "incoming_call_answered", "greeting" to greeting))
        }
    }

    private fun emitVoiceEvent(payload: Map<String, Any?>) {
        runOnUiThread {
            voiceEventSink?.success(payload)
        }
    }

    private fun startVoiceListening(result: MethodChannel.Result) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingVoiceStartResult = result
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), REQ_AUDIO_PERM)
            return
        }
        startVoiceListeningInternal(result)
    }

    private fun startVoiceListeningInternal(result: MethodChannel.Result) {
        runOnUiThread {
            ensureTtsInitialized(null)
            if (!SpeechRecognizer.isRecognitionAvailable(this)) {
                emitVoiceEvent(mapOf("type" to "error", "message" to "Speech recognition not available on this device"))
                result.success(false)
                return@runOnUiThread
            }
            try {
                speechRecognizer?.destroy()
                val sr = SpeechRecognizer.createSpeechRecognizer(this)
                speechRecognizer = sr
                sr.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: android.os.Bundle?) {
                        emitVoiceEvent(mapOf("type" to "ready"))
                    }
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {
                        emitVoiceEvent(mapOf("type" to "rms", "value" to rmsdB.toDouble()))
                    }
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onError(error: Int) {
                        emitVoiceEvent(mapOf("type" to "error", "code" to error))
                    }
                    override fun onResults(results: android.os.Bundle?) {
                        val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = list?.firstOrNull()?.trim().orEmpty()
                        if (text.isNotEmpty()) {
                            emitVoiceEvent(mapOf("type" to "result", "text" to text))
                        } else {
                            emitVoiceEvent(mapOf("type" to "error", "code" to SpeechRecognizer.ERROR_NO_MATCH))
                        }
                    }
                    override fun onPartialResults(partialResults: android.os.Bundle?) {
                        val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = list?.firstOrNull()?.trim().orEmpty()
                        if (text.isNotEmpty()) {
                            emitVoiceEvent(mapOf("type" to "partial", "text" to text))
                        }
                    }
                    override fun onEvent(eventType: Int, params: android.os.Bundle?) {}
                })

                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, java.util.Locale.getDefault().toLanguageTag())
                    if (isCallAudioActive) {
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 900L)
                        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 700L)
                    }
                }
                sr.startListening(intent)
                result.success(true)
            } catch (e: Exception) {
                emitVoiceEvent(mapOf("type" to "error", "message" to (e.message ?: "Mic error")))
                result.success(false)
            }
        }
    }

    private fun stopVoiceListening() {
        runOnUiThread {
            runCatching { speechRecognizer?.stopListening() }
            runCatching { speechRecognizer?.cancel() }
        }
    }

    private fun cleanTextForSpeech(raw: String): String {
        return raw
            .replace(Regex("```[\\s\\S]*?```"), " code block ")
            // Strip emojis, surrogate pairs, dingbats, variation selectors, and ZWJ
            .replace(Regex("[\\uD83C-\\uDBFF\\uDC00-\\uDFFF]+"), " ")
            .replace(Regex("[\\u2600-\\u27BF\\uFE00-\\uFE0F\\u200D\\u20E3]"), " ")
            .replace(Regex("(^|\\s)\\d+\\.\\s+"), " ")
            .replace(Regex("[`*_#~>|•]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    private fun selectBestNaturalVoice(tts: TextToSpeech) {
        runCatching {
            val targetLang = java.util.Locale.getDefault().language
            val voices = tts.voices ?: return@runCatching
            val best = voices
                .filter { v ->
                    v.locale != null &&
                        v.locale.language == targetLang &&
                        !v.isNetworkConnectionRequired &&
                        !(v.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) ?: false)
                }
                .maxByOrNull { v ->
                    val name = v.name.lowercase()
                    var score = v.quality
                    if (name.contains("neural") || name.contains("natural") || name.contains("wavenet")) score += 500
                    if (v.locale.country == java.util.Locale.getDefault().country) score += 100
                    score
                }
            if (best != null) {
                tts.voice = best
            }
        }
    }

    private fun setSystemBeepMuted(mute: Boolean) {
        runCatching {
            val am = getSystemService(android.content.Context.AUDIO_SERVICE) as? android.media.AudioManager ?: return@runCatching
            val dir = if (mute) android.media.AudioManager.ADJUST_MUTE else android.media.AudioManager.ADJUST_UNMUTE
            am.adjustStreamVolume(android.media.AudioManager.STREAM_NOTIFICATION, dir, 0)
            am.adjustStreamVolume(android.media.AudioManager.STREAM_SYSTEM, dir, 0)
        }
    }

    private fun setVoiceAudioRoute(earpiece: Boolean) {
        isCallAudioActive = earpiece
        setSystemBeepMuted(earpiece)
        runCatching {
            val pm = getSystemService(android.content.Context.POWER_SERVICE) as? android.os.PowerManager
            if (earpiece) {
                if (pm != null && proximityWakeLock == null) {
                    proximityWakeLock = pm.newWakeLock(
                        android.os.PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK,
                        "OrionAI:CallProximity"
                    )
                }
                if (proximityWakeLock?.isHeld == false) {
                    proximityWakeLock?.acquire(30 * 60 * 1000L)
                }
            } else {
                if (proximityWakeLock?.isHeld == true) {
                    proximityWakeLock?.release(android.os.PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY)
                }
            }
        }
        runCatching {
            val am = getSystemService(android.content.Context.AUDIO_SERVICE) as? android.media.AudioManager ?: return@runCatching
            if (earpiece) {
                am.mode = android.media.AudioManager.MODE_IN_COMMUNICATION
                @Suppress("DEPRECATION")
                am.isSpeakerphoneOn = false
                textToSpeech?.setAudioAttributes(
                    android.media.AudioAttributes.Builder()
                        .setUsage(android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
            } else {
                am.mode = android.media.AudioManager.MODE_NORMAL
                @Suppress("DEPRECATION")
                am.isSpeakerphoneOn = false
                textToSpeech?.setAudioAttributes(
                    android.media.AudioAttributes.Builder()
                        .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
            }
        }
    }

    private fun ensureTtsInitialized(onReady: (() -> Unit)?) {
        if (textToSpeech != null && ttsReady) {
            onReady?.invoke()
            return
        }
        if (onReady != null) {
            pendingTtsCallback = onReady
        }
        if (textToSpeech == null) {
            textToSpeech = TextToSpeech(this) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    ttsReady = true
                    textToSpeech?.let { tts ->
                        tts.language = java.util.Locale.getDefault()
                        selectBestNaturalVoice(tts)
                        tts.setPitch(1.02f)
                        tts.setSpeechRate(1.0f)
                        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                            override fun onStart(utteranceId: String?) {
                                emitVoiceEvent(mapOf("type" to "tts_start"))
                            }
                            override fun onDone(utteranceId: String?) {
                                emitVoiceEvent(mapOf("type" to "tts_done"))
                            }
                            @Deprecated("Deprecated in Java")
                            override fun onError(utteranceId: String?) {
                                emitVoiceEvent(mapOf("type" to "tts_done"))
                            }
                            override fun onError(utteranceId: String?, errorCode: Int) {
                                emitVoiceEvent(mapOf("type" to "tts_done"))
                            }
                        })
                    }
                    val cb = pendingTtsCallback
                    pendingTtsCallback = null
                    cb?.invoke()
                } else {
                    pendingTtsCallback = null
                    emitVoiceEvent(mapOf("type" to "tts_done"))
                }
            }
        }
    }

    private fun fetchPcClonedVoiceAudio(cleanText: String): File? {
        val endpoints = listOf(
            "http://10.222.177.188:8002/tts",
            "http://100.76.71.31:8002/tts",
            "http://127.0.0.1:8002/tts"
        )
        val payload = org.json.JSONObject().put("text", cleanText).toString().toByteArray(Charsets.UTF_8)
        for (urlStr in endpoints) {
            try {
                val conn = (java.net.URL(urlStr).openConnection() as java.net.HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 1500
                    readTimeout = 20000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                }
                conn.outputStream.use { it.write(payload) }
                if (conn.responseCode == 200) {
                    val ctype = conn.contentType ?: "audio/wav"
                    val ext = if (ctype.contains("mpeg") || ctype.contains("mp3")) "mp3" else "wav"
                    val outFile = File(cacheDir, "orion_tts.$ext")
                    conn.inputStream.use { input ->
                        outFile.outputStream().use { output -> input.copyTo(output) }
                    }
                    conn.disconnect()
                    android.util.Log.i("OrionTTS", "Fetched $urlStr (${outFile.length()} bytes, $ctype)")
                    if (outFile.length() > 128L) return outFile
                } else {
                    android.util.Log.w("OrionTTS", "$urlStr HTTP ${conn.responseCode}")
                }
                conn.disconnect()
            } catch (t: Throwable) {
                android.util.Log.w("OrionTTS", "$urlStr failed: ${t.message}")
            }
        }
        return null
    }

    private fun speakVoiceText(rawText: String) {
        val clean = cleanTextForSpeech(rawText)
        if (clean.isEmpty()) {
            emitVoiceEvent(mapOf("type" to "tts_done"))
            return
        }
        voiceTtsJob?.cancel()
        runOnUiThread {
            // Release SpeechRecognizer audio focus before TTS speaks
            runCatching { speechRecognizer?.destroy() }
            speechRecognizer = null
            runCatching { voiceMediaPlayer?.stop(); voiceMediaPlayer?.release() }
            voiceMediaPlayer = null
        }

        voiceTtsJob = scope.launch {
            val audioFile = withContext(Dispatchers.IO) { fetchPcClonedVoiceAudio(clean) }
            if (audioFile != null) {
                try {
                    val mp = android.media.MediaPlayer()
                    mp.setAudioAttributes(
                        android.media.AudioAttributes.Builder()
                            .setUsage(
                                if (isCallAudioActive) android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION
                                else android.media.AudioAttributes.USAGE_MEDIA
                            )
                            .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    mp.setDataSource(audioFile.absolutePath)
                    mp.setOnCompletionListener { player ->
                        runCatching { player.release() }
                        if (voiceMediaPlayer === player) voiceMediaPlayer = null
                        emitVoiceEvent(mapOf("type" to "tts_done"))
                    }
                    mp.setOnErrorListener { player, _, _ ->
                        runCatching { player.release() }
                        if (voiceMediaPlayer === player) voiceMediaPlayer = null
                        emitVoiceEvent(mapOf("type" to "tts_done"))
                        true
                    }
                    mp.prepare()
                    voiceMediaPlayer = mp
                    emitVoiceEvent(mapOf("type" to "tts_start"))
                    mp.start()
                    return@launch
                } catch (_: Throwable) {
                    runCatching { voiceMediaPlayer?.release() }
                    voiceMediaPlayer = null
                }
            }

            ensureTtsInitialized {
                textToSpeech?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "orion_tts_${System.currentTimeMillis()}")
            }
        }
    }

    private fun stopVoiceSpeaking() {
        voiceTtsJob?.cancel()
        runOnUiThread {
            runCatching { voiceMediaPlayer?.stop(); voiceMediaPlayer?.release() }
            voiceMediaPlayer = null
            runCatching { textToSpeech?.stop() }
        }
    }

    private fun disposeVoiceEngine() {
        runOnUiThread {
            pendingTtsCallback = null
            setVoiceAudioRoute(false)
            runCatching { speechRecognizer?.destroy() }
            speechRecognizer = null
            runCatching {
                textToSpeech?.stop()
                textToSpeech?.shutdown()
            }
            textToSpeech = null
            ttsReady = false
        }
    }

    override fun onStart() {
        super.onStart()
        isActivityInForeground = true
        backgroundUnloadJob?.cancel()
        backgroundUnloadJob = null
    }

    override fun onStop() {
        super.onStop()
        isActivityInForeground = false
        // Keep GPU engine warm across quick app switches/screen locks; unload after 3 min in background
        backgroundUnloadJob?.cancel()
        backgroundUnloadJob = scope.launch {
            kotlinx.coroutines.delay(180_000L)
            if (!isActivityInForeground && generationJob?.isActive != true) {
                mutex.withLock {
                    if (!isActivityInForeground && generationJob?.isActive != true) {
                        closeEngineLocked()
                    }
                }
            }
        }
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (!isActivityInForeground &&
            level >= android.content.ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL &&
            generationJob?.isActive != true
        ) {
            scope.launch {
                mutex.withLock {
                    if (!isActivityInForeground && generationJob?.isActive != true) {
                        closeEngineLocked()
                    }
                }
            }
        }
    }

    private fun loadInstalledLaunchableApps(): List<Map<String, Any>> {
        val locked = readLockedAppsSet()
        val pm = packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val resolved = pm.queryIntentActivities(mainIntent, 0)
        val seen = HashSet<String>()
        val result = ArrayList<Map<String, Any>>()
        for (ri in resolved) {
            val pkg = ri.activityInfo?.packageName ?: continue
            if (pkg == packageName || !seen.add(pkg)) continue
            val label = ri.loadLabel(pm)?.toString()?.trim().orEmpty().ifEmpty { pkg }
            result.add(
                mapOf(
                    "packageName" to pkg,
                    "appName" to label,
                    "isLocked" to locked.contains(pkg),
                )
            )
        }
        result.sortBy { (it["appName"] as String).lowercase() }
        return result
    }

    private fun readLockedAppsSet(): Set<String> {
        return try {
            val f = File(filesDir, "orion_locked_apps.json")
            if (!f.exists()) return emptySet()
            val arr = org.json.JSONArray(f.readText())
            val out = HashSet<String>()
            for (i in 0 until arr.length()) {
                val p = arr.optString(i, "").trim()
                if (p.isNotEmpty()) out.add(p)
            }
            out
        } catch (_: Exception) {
            emptySet()
        }
    }

    private fun saveLockedApps(packages: List<String>) {
        try {
            val arr = org.json.JSONArray()
            for (p in packages.distinct()) {
                if (p.isNotBlank() && p != packageName) arr.put(p)
            }
            File(filesDir, "orion_locked_apps.json").writeText(arr.toString())
        } catch (_: Exception) {}
    }

    override fun onDestroy() {
        generationJob?.cancel()
        runCatching { activeConversation?.close() }
        runCatching { llmEngine?.close() }
        OrionEngineBridge.clearEngine()
        scope.cancel()
        super.onDestroy()
    }
}
