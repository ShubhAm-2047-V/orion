import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../models/chat_models.dart';

class GemmaService {
  static const MethodChannel _methodChannel =
      MethodChannel('com.localai.gemma_chat/llm');
  static const EventChannel _eventChannel =
      EventChannel('com.localai.gemma_chat/llm_stream');

  static const String modelFilename = 'gemma-4-E2B-it.litertlm';
  static const String modelDownloadUrl =
      'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm';

  Stream<Map<dynamic, dynamic>>? _tokenStream;

  Stream<Map<dynamic, dynamic>> get tokenStream {
    _tokenStream ??= _eventChannel
        .receiveBroadcastStream()
        .map((event) => Map<dynamic, dynamic>.from(event as Map));
    return _tokenStream!;
  }

  Future<Directory> getModelsDir() async {
    try {
      final path = await _methodChannel.invokeMethod<String>('getModelsDir');
      if (path != null && path.isNotEmpty) {
        final dir = Directory(path);
        if (!await dir.exists()) await dir.create(recursive: true);
        return dir;
      }
    } catch (_) {}
    final docs = await getApplicationSupportDirectory();
    final dir = Directory(p.join(docs.path, 'models'));
    if (!await dir.exists()) await dir.create(recursive: true);
    return dir;
  }

  Future<File?> findModelFile() async {
    final modelsDir = await getModelsDir();
    final defaultFile = File(p.join(modelsDir.path, modelFilename));
    if (await defaultFile.exists() && await defaultFile.length() > 0) {
      return defaultFile;
    }
    if (await modelsDir.exists()) {
      await for (final entity in modelsDir.list()) {
        if (entity is File &&
            entity.path.toLowerCase().endsWith('.litertlm') &&
            await entity.length() > 0) {
          return entity;
        }
      }
    }
    return null;
  }

  Future<File> importModelFromPath(String sourcePath) async {
    final modelsDir = await getModelsDir();
    final target = File(p.join(modelsDir.path, modelFilename));
    final temp = File(p.join(modelsDir.path, '$modelFilename.importing'));
    if (await temp.exists()) await temp.delete();

    final sourceFile = File(sourcePath);
    final input = sourceFile.openRead();
    final output = temp.openWrite();
    await input.pipe(output);
    await output.close();

    if (await target.exists()) await target.delete();
    return temp.rename(target.path);
  }

  Future<bool> deleteModelFile() async {
    final file = await findModelFile();
    if (file != null && await file.exists()) {
      await file.delete();
      return true;
    }
    return false;
  }

  Future<String> initModel({
    required String modelPath,
    required String backend,
    required int maxTokens,
  }) async {
    final res = await _methodChannel.invokeMethod<Map<dynamic, dynamic>>(
      'initModel',
      {
        'modelPath': modelPath,
        'backend': backend,
        'maxTokens': maxTokens,
      },
    );
    return (res?['backend'] as String?) ?? backend;
  }

  Future<void> generateReply({
    required int conversationId,
    required String systemPrompt,
    required List<ChatMessage> history,
    required String prompt,
    String? imagePath,
    required AppSettings settings,
    bool forceReset = false,
  }) async {
    await _methodChannel.invokeMethod('generateReply', {
      'conversationId': conversationId,
      'systemPrompt': systemPrompt,
      'history': history
          .map((m) => {'role': m.role, 'content': m.content})
          .toList(),
      'prompt': prompt,
      'imagePath': imagePath,
      'temperature': settings.temperature,
      'topK': settings.topK,
      'topP': settings.topP,
      'forceReset': forceReset,
    });
  }

  Future<void> stopGeneration() async {
    await _methodChannel.invokeMethod('stopGeneration');
  }

  Future<void> resetSession() async {
    await _methodChannel.invokeMethod('resetSession');
  }

  Future<String> extractTextFromFile(String filePath) async {
    final text = await _methodChannel.invokeMethod<String>(
      'extractTextFromFile',
      {'filePath': filePath},
    );
    return text ?? '';
  }

  Future<String> exportDocument({
    required String format, // 'pdf' or 'pptx'
    required String title,
    required String content,
  }) async {
    final path = await _methodChannel.invokeMethod<String>('exportDocument', {
      'format': format,
      'title': title,
      'content': content,
    });
    if (path == null || path.isEmpty) {
      throw Exception('Export returned empty path');
    }
    return path;
  }

  Future<void> openExportedFile(String filePath, String format) async {
    final mime = format == 'pptx'
        ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        : 'application/pdf';
    await _methodChannel.invokeMethod('openExportedFile', {
      'filePath': filePath,
      'mimeType': mime,
    });
  }

  Future<void> shareExportedFile(String filePath, String format) async {
    final mime = format == 'pptx'
        ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        : 'application/pdf';
    await _methodChannel.invokeMethod('shareExportedFile', {
      'filePath': filePath,
      'mimeType': mime,
    });
  }

  Future<bool> authenticateDevice({
    String title = 'Unlock GemmaChat',
    String subtitle = 'Use fingerprint, face, or device PIN',
  }) async {
    final res = await _methodChannel.invokeMethod<bool>('authenticateDevice', {
      'title': title,
      'subtitle': subtitle,
    });
    return res ?? false;
  }

  Future<String?> capturePhoto() async {
    return _methodChannel.invokeMethod<String>('capturePhoto');
  }

  Future<void> shareText(String text, {String subject = 'GemmaChat'}) async {
    await _methodChannel.invokeMethod('shareText', {
      'text': text,
      'subject': subject,
    });
  }

  Stream<DownloadProgress> downloadModel({
    String hfToken = '',
    required bool Function() isCancelled,
  }) async* {
    final modelsDir = await getModelsDir();
    final target = File(p.join(modelsDir.path, modelFilename));
    final temp = File(p.join(modelsDir.path, '$modelFilename.part'));

    var bytesRead = await temp.exists() ? await temp.length() : 0;
    var totalBytes = -1;
    const maxRetries = 25;
    var attempt = 0;

    final client = HttpClient()
      ..connectionTimeout = const Duration(seconds: 30)
      ..idleTimeout = const Duration(seconds: 60);

    try {
      while (true) {
        if (isCancelled()) {
          if (await temp.exists()) await temp.delete();
          return;
        }

        try {
          final request = await client.getUrl(Uri.parse(modelDownloadUrl));
          if (hfToken.trim().isNotEmpty) {
            request.headers.set('Authorization', 'Bearer ${hfToken.trim()}');
          }
          if (bytesRead > 0) {
            request.headers.set('Range', 'bytes=$bytesRead-');
          }

          final response = await request.close();
          if (response.statusCode == 401 || response.statusCode == 403) {
            throw Exception(
              'Authentication required (HTTP ${response.statusCode}). Add your Hugging Face token or import the .litertlm file.',
            );
          }
          if (response.statusCode == 416 && totalBytes > 0 && bytesRead >= totalBytes) {
            // Already complete
            break;
          }
          if (response.statusCode < 200 || response.statusCode >= 300) {
            throw Exception('Download failed (HTTP ${response.statusCode})');
          }

          final isPartial = response.statusCode == 206;
          if (!isPartial && bytesRead > 0) {
            // Server ignored Range; restart from 0
            bytesRead = 0;
          }

          if (totalBytes <= 0 && response.contentLength > 0) {
            totalBytes = isPartial ? bytesRead + response.contentLength : response.contentLength;
          }

          var lastEmit = DateTime.now();
          final sink = temp.openWrite(
            mode: isPartial ? FileMode.append : FileMode.write,
          );

          try {
            await for (final chunk in response) {
              if (isCancelled()) {
                await sink.close();
                if (await temp.exists()) await temp.delete();
                return;
              }
              sink.add(chunk);
              bytesRead += chunk.length;
              final now = DateTime.now();
              if (now.difference(lastEmit).inMilliseconds >= 250 ||
                  (totalBytes > 0 && bytesRead >= totalBytes)) {
                yield DownloadProgress(bytesRead: bytesRead, totalBytes: totalBytes);
                lastEmit = now;
              }
            }
            await sink.flush();
          } finally {
            await sink.close();
          }

          // Stream finished cleanly
          if (totalBytes <= 0 || bytesRead >= totalBytes) {
            break;
          }
          // Incomplete stream: retry from bytesRead
          attempt++;
          if (attempt > maxRetries) {
            throw Exception('Download interrupted after $maxRetries retries. Tap Download to resume.');
          }
          await Future.delayed(const Duration(seconds: 2));
        } on SocketException catch (_) {
          attempt++;
          if (attempt > maxRetries) {
            throw Exception('Network connection lost. Tap Download to resume from ${formatBytes(bytesRead)}.');
          }
          await Future.delayed(const Duration(seconds: 2));
        } on HttpException catch (_) {
          attempt++;
          if (attempt > maxRetries) {
            throw Exception('Connection closed by server. Tap Download to resume from ${formatBytes(bytesRead)}.');
          }
          await Future.delayed(const Duration(seconds: 2));
        }
      }

      if (await target.exists()) await target.delete();
      final saved = await temp.rename(target.path);
      yield DownloadProgress(
        bytesRead: bytesRead,
        totalBytes: totalBytes > 0 ? totalBytes : bytesRead,
        completedFile: saved,
      );
    } finally {
      client.close(force: true);
    }
  }
}

class DownloadProgress {
  final int bytesRead;
  final int totalBytes;
  final File? completedFile;

  const DownloadProgress({
    required this.bytesRead,
    required this.totalBytes,
    this.completedFile,
  });

  double get fraction =>
      totalBytes > 0 ? (bytesRead / totalBytes).clamp(0.0, 1.0) : 0.0;
}

String formatBytes(int bytes) {
  if (bytes <= 0) return '0 B';
  final gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1.0) return '${gb.toStringAsFixed(2)} GB';
  final mb = bytes / (1024 * 1024);
  return '${mb.toStringAsFixed(1)} MB';
}

