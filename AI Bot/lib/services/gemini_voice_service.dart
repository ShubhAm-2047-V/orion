import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../models/chat_models.dart';

class GeminiVoiceService {
  static const String _prefsKey = 'gemini_api_keys';
  static const List<String> _models = ['gemini-2.5-flash', 'gemini-3.8-flash'];
  static const List<String> _defaultKeys = [
    'REPLACE_WITH_YOUR_GEMINI_API_KEY',
  ];

  static final http.Client _client = http.Client();
  static int _keyCursor = 0;

  static Future<List<String>> getApiKeys() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = (prefs.getString(_prefsKey) ?? '').trim();
    final keys = raw
        .split(RegExp(r'[\s,;]+'))
        .map((k) => k.trim())
        .where((k) => k.isNotEmpty)
        .toList();
    if (keys.isEmpty) {
      return List<String>.from(_defaultKeys);
    }
    return keys;
  }

  static Future<void> setApiKeys(List<String> keys) async {
    final prefs = await SharedPreferences.getInstance();
    final cleaned = keys.map((k) => k.trim()).where((k) => k.isNotEmpty).toList();
    await prefs.setString(_prefsKey, cleaned.join(','));
  }

  static Future<String?> generateVoiceReply({
    required String prompt,
    required List<ChatMessage> history,
    String systemPrompt = '',
  }) async {
    final keys = await getApiKeys();
    if (keys.isEmpty) return null;

    final contents = <Map<String, dynamic>>[];
    final recent = history.length > 10
        ? history.sublist(history.length - 10)
        : history;
    for (final msg in recent) {
      final text = msg.content.trim();
      if (text.isEmpty) continue;
      contents.add({
        'role': msg.role == 'user' ? 'user' : 'model',
        'parts': [
          {'text': text},
        ],
      });
    }
    contents.add({
      'role': 'user',
      'parts': [
        {'text': prompt},
      ],
    });

    final voiceInstruction = [
      if (systemPrompt.trim().isNotEmpty) systemPrompt.trim(),
      'You are Orion AI on a live voice phone call. Reply naturally, directly, and concisely in 1-3 short spoken sentences without markdown or bullet lists.',
    ].join('\n\n');

    final body = jsonEncode({
      'systemInstruction': {
        'parts': [
          {'text': voiceInstruction},
        ],
      },
      'contents': contents,
      'generationConfig': {
        'temperature': 0.7,
        'maxOutputTokens': 160,
        'thinkingConfig': {'thinkingBudget': 0},
      },
    });

    final startIdx = _keyCursor % keys.length;
    for (int attempt = 0; attempt < keys.length; attempt++) {
      final idx = (startIdx + attempt) % keys.length;
      final key = keys[idx];
      for (final model in _models) {
        final uri = Uri.parse(
          'https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent?key=$key',
        );
        try {
          final resp = await _client
              .post(
                uri,
                headers: {'Content-Type': 'application/json'},
                body: body,
              )
              .timeout(const Duration(seconds: 8));

          if (resp.statusCode == 200) {
            _keyCursor = (idx + 1) % keys.length;
            final data = jsonDecode(resp.body) as Map<String, dynamic>;
            final candidates = data['candidates'] as List<dynamic>?;
            if (candidates != null && candidates.isNotEmpty) {
              final content = candidates[0]['content'] as Map<String, dynamic>?;
              final parts = content?['parts'] as List<dynamic>?;
              if (parts != null && parts.isNotEmpty) {
                final text = (parts[0]['text'] as String? ?? '').trim();
                if (text.isNotEmpty) return text;
              }
            }
          } else if (resp.statusCode == 404) {
            // Newer keys may only allow newer Flash models -> try next model
            continue;
          } else if (resp.statusCode == 429 || resp.statusCode == 403 || resp.statusCode == 503) {
            // Rotate to next API key on quota/auth/demand limit
            break;
          }
        } catch (_) {
          // Network offline or timeout -> try next key/model or fall back to local Gemma
        }
      }
    }
    return null;
  }
}

