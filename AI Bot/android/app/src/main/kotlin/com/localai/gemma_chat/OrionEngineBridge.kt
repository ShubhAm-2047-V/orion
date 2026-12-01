package com.localai.gemma_chat

import android.content.Context
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.SamplerConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Shared bridge holding the local Gemma 4 E2B LiteRT-LM Engine so both
 * MainActivity (chat UI), ArtemisAgent (on-device UI automation), and
 * CommandDispatcher (PC Orion remote queries) can run local inference safely.
 */
object OrionEngineBridge {
    val mutex = Mutex()

    @Volatile
    var engine: Engine? = null

    @Volatile
    var modelPath: String? = null

    @Volatile
    var backendName: String? = null

    fun registerEngine(engine: Engine, modelPath: String, backendName: String) {
        this.engine = engine
        this.modelPath = modelPath
        this.backendName = backendName
    }

    fun clearEngine() {
        this.engine = null
        this.modelPath = null
        this.backendName = null
    }

    fun isReady(): Boolean = engine != null

    /**
     * Ensures the local Gemma 4 E2B engine is initialized, auto-discovering
     * the model file in filesDir/models if MainActivity hasn't loaded it yet.
     */
    suspend fun ensureInitialized(context: Context): Engine = mutex.withLock {
        engine?.let { return@withLock it }

        val modelsDir = File(context.filesDir, "models")
        val modelFile = File(modelsDir, "gemma-4-E2B-it.litertlm").takeIf {
            it.exists() && it.length() > 0L
        } ?: modelsDir.listFiles()?.firstOrNull {
            it.isFile && it.name.endsWith(".litertlm", ignoreCase = true) && it.length() > 0L
        } ?: throw IllegalStateException(
            "Gemma 4 E2B model not found on device. Open Orion AI and download/import the model first."
        )

        val created = withContext(Dispatchers.IO) {
            tryCreate(context, modelFile, "GPU") ?: tryCreate(context, modelFile, "CPU")
        } ?: throw IllegalStateException("Failed to initialize Gemma 4 E2B engine.")

        engine = created.first
        modelPath = modelFile.absolutePath
        backendName = created.second
        created.first
    }

    private fun tryCreate(context: Context, modelFile: File, backendLabel: String): Pair<Engine, String>? {
        val backend = if (backendLabel == "GPU") Backend.GPU() else Backend.CPU()
        val visionCandidates = listOf<Backend?>(Backend.CPU(), null)
        val persistentCacheDir = File(context.filesDir, "litert_cache").apply { mkdirs() }.absolutePath
        for (vision in visionCandidates) {
            try {
                val config = EngineConfig(
                    modelPath = modelFile.absolutePath,
                    backend = backend,
                    visionBackend = vision,
                    maxNumTokens = 2048,
                    cacheDir = persistentCacheDir
                )
                val eng = Engine(config)
                eng.initialize()
                return eng to backendLabel
            } catch (_: Throwable) {
                // try next
            }
        }
        return null
    }

    /**
     * Runs a clean single-turn inference on the local Gemma 4 E2B model.
     * Used by ArtemisAgent and PC Orion's `ask_ai` command.
     */
    suspend fun runSingleTurnInference(
        context: Context,
        systemPrompt: String,
        userPrompt: String,
        temperature: Double = 0.2
    ): String {
        val eng = ensureInitialized(context)
        return mutex.withLock {
            withContext(Dispatchers.IO) {
                val convConfig = ConversationConfig(
                    systemInstruction = Contents.of(systemPrompt),
                    initialMessages = emptyList(),
                    samplerConfig = SamplerConfig(
                        topK = 32,
                        topP = 0.9,
                        temperature = temperature
                    )
                )
                val conv = eng.createConversation(convConfig)
                val sb = StringBuilder()
                try {
                    conv.sendMessageAsync(userPrompt)
                        .catch { err -> throw err }
                        .collect { chunk ->
                            sb.append(chunk.toString())
                        }
                } finally {
                    runCatching { conv.close() }
                }
                sb.toString().trim()
            }
        }
    }

    /**
     * Blocking Java-friendly helper for CommandDispatcher.
     */
    @JvmStatic
    fun askAiBlocking(context: Context, prompt: String, systemPrompt: String?): String {
        return kotlinx.coroutines.runBlocking {
            val sys = if (systemPrompt.isNullOrBlank()) {
                "You are Orion AI running 100% locally on the user's Android phone. Be concise and helpful."
            } else {
                systemPrompt
            }
            runSingleTurnInference(context, sys, prompt, 0.4)
        }
    }
}

