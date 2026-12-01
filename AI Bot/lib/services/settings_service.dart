import 'package:shared_preferences/shared_preferences.dart';
import '../models/chat_models.dart';

class SettingsService {
  static const _keyBackend = 'backend';
  static const _keyTemperature = 'temperature';
  static const _keyTopK = 'top_k';
  static const _keyTopP = 'top_p';
  static const _keyMaxTokens = 'max_tokens';
  static const _keySystemPrompt = 'system_prompt';
  static const _keyHfToken = 'hf_token';
  static const _keyAppLock = 'app_lock_enabled';

  Future<AppSettings> load() async {
    final prefs = await SharedPreferences.getInstance();
    return AppSettings(
      backend: prefs.getString(_keyBackend) ?? 'GPU',
      temperature: prefs.getDouble(_keyTemperature) ?? 0.7,
      topK: prefs.getInt(_keyTopK) ?? 40,
      topP: prefs.getDouble(_keyTopP) ?? 0.95,
      maxTokens: prefs.getInt(_keyMaxTokens) ?? 2048,
      systemPrompt: prefs.getString(_keySystemPrompt) ?? AppSettings.defaultSystemPrompt,
      hfToken: prefs.getString(_keyHfToken) ?? '',
      appLockEnabled: prefs.getBool(_keyAppLock) ?? true,
    );
  }

  Future<void> save(AppSettings settings) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_keyBackend, settings.backend);
    await prefs.setDouble(_keyTemperature, settings.temperature);
    await prefs.setInt(_keyTopK, settings.topK);
    await prefs.setDouble(_keyTopP, settings.topP);
    await prefs.setInt(_keyMaxTokens, settings.maxTokens);
    await prefs.setString(_keySystemPrompt, settings.systemPrompt);
    await prefs.setString(_keyHfToken, settings.hfToken);
    await prefs.setBool(_keyAppLock, settings.appLockEnabled);
  }
}

