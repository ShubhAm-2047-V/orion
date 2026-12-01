import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

enum _VoicePhase { listening, thinking, speaking, paused }

class VoiceModeScreen extends StatefulWidget {
  final Future<String?> Function(String prompt) onSendPrompt;
  final String? initialGreeting;

  const VoiceModeScreen({
    super.key,
    required this.onSendPrompt,
    this.initialGreeting,
  });

  @override
  State<VoiceModeScreen> createState() => _VoiceModeScreenState();
}

class _VoiceModeScreenState extends State<VoiceModeScreen>
    with SingleTickerProviderStateMixin {
  static const _voiceChannel = MethodChannel('com.localai.gemma_chat/voice');
  static const _voiceEvents = EventChannel('com.localai.gemma_chat/voice_events');

  late final AnimationController _orbController;
  StreamSubscription? _eventSub;

  _VoicePhase _phase = _VoicePhase.listening;
  bool _micMuted = false;
  bool _earpieceMode = false;
  bool _disposed = false;
  double _rmsLevel = 0.0;
  String _caption = 'Listening...';
  String _subCaption = 'Speak naturally with Orion AI';

  @override
  void initState() {
    super.initState();
    _orbController = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 4),
    )..repeat();

    _eventSub = _voiceEvents.receiveBroadcastStream().listen(_onVoiceEvent);
    final greeting = widget.initialGreeting?.trim();
    if (greeting != null && greeting.isNotEmpty) {
      _earpieceMode = true;
      _phase = _VoicePhase.speaking;
      _caption = greeting;
      _subCaption = 'Orion Call (Earpiece) — Tap orb to interrupt';
      _voiceChannel.invokeMethod('setAudioRoute', {'earpiece': true}).then((_) {
        if (!_disposed) {
          _voiceChannel.invokeMethod('speakText', {'text': greeting}).catchError((_) {
            if (!_disposed && !_micMuted) _startListening();
          });
        }
      }).catchError((_) {});
    } else {
      _voiceChannel.invokeMethod('setAudioRoute', {'earpiece': false}).catchError((_) {});
      _startListening();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _eventSub?.cancel();
    _orbController.dispose();
    _voiceChannel.invokeMethod('disposeVoice').catchError((_) {});
    super.dispose();
  }

  void _onVoiceEvent(dynamic raw) {
    if (_disposed || raw is! Map) return;
    final type = raw['type']?.toString() ?? '';

    switch (type) {
      case 'ready':
        if (mounted && _phase == _VoicePhase.listening) {
          setState(() {
            _caption = 'Listening...';
            _subCaption = 'Speak naturally with Orion AI';
          });
        }
        break;
      case 'rms':
        final v = (raw['value'] as num?)?.toDouble() ?? 0.0;
        final normalized = ((v + 2.0) / 12.0).clamp(0.0, 1.0);
        final next = _rmsLevel * 0.5 + normalized * 0.5;
        if (mounted && (next - _rmsLevel).abs() > 0.02) {
          setState(() => _rmsLevel = next);
        }
        break;
      case 'partial':
        final text = raw['text']?.toString() ?? '';
        if (mounted && text.isNotEmpty) {
          setState(() {
            _caption = text;
            _subCaption = 'Listening...';
          });
        }
        break;
      case 'result':
        final text = raw['text']?.toString().trim() ?? '';
        if (text.isNotEmpty) {
          _handleUserSpeech(text);
        } else {
          _resumeListeningAfterDelay();
        }
        break;
      case 'error':
        final msg = raw['message']?.toString();
        if (msg != null && msg.contains('permission')) {
          if (mounted) {
            setState(() {
              _phase = _VoicePhase.paused;
              _caption = 'Microphone Permission Needed';
              _subCaption = 'Allow microphone access and tap the orb';
            });
          }
          return;
        }
        // On silence / no-match, gently continue listening if not muted/paused
        if (_phase == _VoicePhase.listening && !_micMuted) {
          _resumeListeningAfterDelay(ms: 220);
        }
        break;
      case 'tts_start':
        if (mounted) {
          setState(() => _phase = _VoicePhase.speaking);
        }
        break;
      case 'tts_done':
        if (!_disposed && !_micMuted && _phase == _VoicePhase.speaking) {
          _startListening();
        } else if (mounted && _micMuted) {
          setState(() {
            _phase = _VoicePhase.paused;
            _caption = 'Mic Muted';
            _subCaption = 'Tap mic or orb to continue';
          });
        }
        break;
    }
  }

  Future<void> _startListening() async {
    if (_disposed || _micMuted) return;
    if (mounted) {
      setState(() {
        _phase = _VoicePhase.listening;
        _rmsLevel = 0.0;
        _caption = 'Listening...';
        _subCaption = 'Speak naturally with Orion AI';
      });
    }
    try {
      await _voiceChannel.invokeMethod('startListening');
    } catch (_) {}
  }

  void _resumeListeningAfterDelay({int ms = 350}) {
    Future.delayed(Duration(milliseconds: ms), () {
      if (!_disposed && !_micMuted && _phase == _VoicePhase.listening) {
        _startListening();
      }
    });
  }

  Future<void> _handleUserSpeech(String userText) async {
    if (_disposed) return;
    setState(() {
      _phase = _VoicePhase.thinking;
      _rmsLevel = 0.0;
      _caption = userText;
      _subCaption = 'Orion is thinking...';
    });

    final reply = await widget.onSendPrompt(userText);
    if (_disposed) return;

    final cleanReply = (reply ?? '').trim();
    if (cleanReply.isEmpty) {
      _startListening();
      return;
    }

    setState(() {
      _phase = _VoicePhase.speaking;
      _caption = cleanReply.length > 180
          ? '${cleanReply.substring(0, 177)}...'
          : cleanReply;
      _subCaption = 'Tap orb to interrupt';
    });

    try {
      await _voiceChannel.invokeMethod('speakText', {'text': cleanReply});
    } catch (_) {
      if (!_disposed && !_micMuted) _startListening();
    }
  }

  Future<void> _onTapOrb() async {
    if (_phase == _VoicePhase.speaking) {
      await _voiceChannel.invokeMethod('stopSpeaking');
      if (!_micMuted) {
        await _startListening();
      } else if (mounted) {
        setState(() => _phase = _VoicePhase.paused);
      }
    } else if (_phase == _VoicePhase.paused) {
      setState(() => _micMuted = false);
      await _startListening();
    } else if (_phase == _VoicePhase.listening) {
      await _voiceChannel.invokeMethod('stopListening');
      setState(() {
        _phase = _VoicePhase.paused;
        _caption = 'Paused';
        _subCaption = 'Tap the orb to speak';
      });
    }
  }

  Future<void> _toggleMicMute() async {
    final nextMuted = !_micMuted;
    setState(() => _micMuted = nextMuted);
    if (nextMuted) {
      await _voiceChannel.invokeMethod('stopListening');
      if (_phase == _VoicePhase.listening) {
        setState(() {
          _phase = _VoicePhase.paused;
          _caption = 'Mic Muted';
          _subCaption = 'Tap mic to unmute';
        });
      }
    } else {
      if (_phase == _VoicePhase.paused) {
        await _startListening();
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF000000),
      body: SafeArea(
        child: Column(
          children: [
            // Top bar
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
              child: Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                    decoration: BoxDecoration(
                      color: const Color(0xFF111626),
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(
                        color: const Color(0xFF6366F1).withValues(alpha: 0.45),
                      ),
                    ),
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.graphic_eq_rounded, size: 15, color: Color(0xFF00D2FF)),
                        SizedBox(width: 6),
                        Text(
                          'ORION VOICE',
                          style: TextStyle(
                            color: Color(0xFFE2E8F0),
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            letterSpacing: 1.1,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const Spacer(),
                ],
              ),
            ),

            const Spacer(),

            // Interactive Voice Orb
            RepaintBoundary(
              child: GestureDetector(
                onTap: _onTapOrb,
                child: AnimatedBuilder(
                  animation: _orbController,
                  builder: (context, _) {
                    final t = _orbController.value * 2 * math.pi;
                    final breath = (math.sin(t) + 1) * 0.5;
                    final scale = switch (_phase) {
                      _VoicePhase.listening => 1.0 + _rmsLevel * 0.22 + breath * 0.04,
                      _VoicePhase.thinking => 0.96 + breath * 0.06,
                      _VoicePhase.speaking => 1.0 + (math.sin(t * 2.5) + 1) * 0.07,
                      _VoicePhase.paused => 0.92,
                    };

                    final (c1, c2) = switch (_phase) {
                      _VoicePhase.listening => (const Color(0xFF00D2FF), const Color(0xFF3B82F6)),
                      _VoicePhase.thinking => (const Color(0xFF6366F1), const Color(0xFFA855F7)),
                      _VoicePhase.speaking => (const Color(0xFF00D2FF), const Color(0xFFA855F7)),
                      _VoicePhase.paused => (const Color(0xFF334155), const Color(0xFF1E293B)),
                    };

                    return Transform.scale(
                      scale: scale,
                      child: Container(
                        width: 200,
                        height: 200,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          gradient: RadialGradient(
                            colors: [
                              Colors.white.withValues(alpha: 0.9),
                              c1.withValues(alpha: 0.85),
                              c2.withValues(alpha: 0.72),
                              Colors.transparent,
                            ],
                            stops: const [0.0, 0.35, 0.72, 1.0],
                          ),
                          boxShadow: [
                            BoxShadow(
                              color: c1.withValues(alpha: _phase == _VoicePhase.paused ? 0.12 : 0.38),
                              blurRadius: 24,
                              spreadRadius: 6,
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
            ),

            const SizedBox(height: 44),

            // Live captions
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 28),
              child: Column(
                children: [
                  Text(
                    _caption,
                    textAlign: TextAlign.center,
                    maxLines: 4,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Color(0xFFF1F5F9),
                      fontSize: 18,
                      fontWeight: FontWeight.w600,
                      height: 1.35,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Text(
                    _subCaption,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      color: Color(0xFF94A3B8),
                      fontSize: 13,
                    ),
                  ),
                ],
              ),
            ),

            const Spacer(),

            // Bottom controls (Mic Mute + Close)
            Padding(
              padding: const EdgeInsets.only(bottom: 36, left: 40, right: 40),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  _circleControl(
                    icon: _micMuted ? Icons.mic_off_rounded : Icons.mic_rounded,
                    color: _micMuted ? const Color(0xFFEF4444) : const Color(0xFFF1F5F9),
                    bgColor: _micMuted ? const Color(0xFF3B151A) : const Color(0xFF151824),
                    onTap: _toggleMicMute,
                  ),
                  _circleControl(
                    icon: _earpieceMode ? Icons.phone_in_talk_rounded : Icons.volume_up_rounded,
                    color: _earpieceMode ? const Color(0xFF00D2FF) : const Color(0xFFF1F5F9),
                    bgColor: const Color(0xFF151824),
                    onTap: () async {
                      final next = !_earpieceMode;
                      setState(() => _earpieceMode = next);
                      await _voiceChannel.invokeMethod('setAudioRoute', {'earpiece': next});
                    },
                  ),
                  _circleControl(
                    icon: Icons.close_rounded,
                    color: const Color(0xFFF87171),
                    bgColor: const Color(0xFF28131A),
                    onTap: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _circleControl({
    required IconData icon,
    required Color color,
    required Color bgColor,
    required VoidCallback onTap,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: 64,
        height: 64,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: bgColor,
          border: Border.all(color: Colors.white.withValues(alpha: 0.12)),
        ),
        child: Icon(icon, color: color, size: 28),
      ),
    );
  }
}

