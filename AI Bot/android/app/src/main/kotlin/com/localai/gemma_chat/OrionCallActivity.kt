package com.localai.gemma_chat

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity

class OrionCallActivity : ComponentActivity() {

    private var ringPlayer: MediaPlayer? = null
    private var vibrator: Vibrator? = null
    private var greeting: String = "Hey! I'm on a live Orion call with you now. How can I help?"
    private var callerTitle: String = "Orion AI"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            )
        }

        val customGreeting = intent?.getStringExtra("greeting")?.trim().orEmpty()
        if (customGreeting.isNotEmpty()) greeting = customGreeting
        val customCaller = intent?.getStringExtra("caller")?.trim().orEmpty()
        if (customCaller.isNotEmpty()) callerTitle = customCaller

        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(Color.BLACK)
            setPadding(64, 160, 64, 120)
        }

        val badge = TextView(this).apply {
            text = "INCOMING ORION CALL"
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#00D2FF"))
            letterSpacing = 0.14f
            setPadding(36, 14, 36, 14)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#111626"))
                cornerRadius = 40f
                setStroke(2, Color.parseColor("#6366F1"))
            }
        }

        val orb = TextView(this).apply {
            text = "📞"
            textSize = 44f
            gravity = Gravity.CENTER
            val size = 260
            layoutParams = LinearLayout.LayoutParams(size, size).apply {
                topMargin = 90
                bottomMargin = 60
            }
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.parseColor("#00D2FF"), Color.parseColor("#6366F1"), Color.parseColor("#A855F7"))
            ).apply {
                shape = GradientDrawable.OVAL
            }
        }

        val nameView = TextView(this).apply {
            text = callerTitle
            textSize = 28f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
        }

        val subView = TextView(this).apply {
            text = "Tap Answer to talk live with Orion"
            textSize = 14f
            setTextColor(Color.parseColor("#94A3B8"))
            gravity = Gravity.CENTER
            setPadding(0, 16, 0, 0)
        }

        val spacer = android.view.View(this).apply {
            layoutParams = LinearLayout.LayoutParams(1, 0, 1f)
        }

        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }

        val declineBtn = Button(this).apply {
            text = "Decline"
            isAllCaps = false
            textSize = 15f
            setTextColor(Color.WHITE)
            setPadding(56, 32, 56, 32)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#EF4444"))
                cornerRadius = 60f
            }
            setOnClickListener {
                stopRingtone()
                finish()
            }
        }

        val gap = android.view.View(this).apply {
            layoutParams = LinearLayout.LayoutParams(64, 1)
        }

        val answerBtn = Button(this).apply {
            text = "Answer"
            isAllCaps = false
            textSize = 15f
            setTextColor(Color.WHITE)
            setPadding(64, 32, 64, 32)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#10B981"))
                cornerRadius = 60f
            }
            setOnClickListener {
                stopRingtone()
                val launch = Intent(this@OrionCallActivity, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    putExtra("extra_start_voice_call", true)
                    putExtra("extra_call_greeting", greeting)
                }
                startActivity(launch)
                finish()
            }
        }

        btnRow.addView(declineBtn)
        btnRow.addView(gap)
        btnRow.addView(answerBtn)

        root.addView(badge)
        root.addView(orb)
        root.addView(nameView)
        root.addView(subView)
        root.addView(spacer)
        root.addView(btnRow)
        setContentView(root)

        startRingtone()
    }

    private fun startRingtone() {
        runCatching {
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            if (uri != null) {
                ringPlayer = MediaPlayer().apply {
                    setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    )
                    setDataSource(this@OrionCallActivity, uri)
                    isLooping = true
                    prepare()
                    start()
                }
            }
        }
        runCatching {
            @Suppress("DEPRECATION")
            vibrator = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 500, 600), 0))
            } else {
                @Suppress("DEPRECATION")
                vibrator?.vibrate(longArrayOf(0, 500, 600), 0)
            }
        }
    }

    private fun stopRingtone() {
        runCatching { ringPlayer?.stop() }
        runCatching { ringPlayer?.release() }
        ringPlayer = null
        runCatching { vibrator?.cancel() }
        vibrator = null
    }

    override fun onDestroy() {
        stopRingtone()
        super.onDestroy()
    }
}

