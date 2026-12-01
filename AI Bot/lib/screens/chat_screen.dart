import 'dart:async';
import 'dart:io';
import 'dart:math';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/chat_models.dart';
import '../services/chat_database.dart';
import '../services/chat_share_service.dart';
import '../services/gemma_service.dart';
import '../services/gemini_voice_service.dart';
import '../services/settings_service.dart';
import '../services/web_search_service.dart';
import '../widgets/chat_drawer.dart';
import '../widgets/glass_widgets.dart';
import '../widgets/markdown_view.dart';
import '../widgets/memory_dialog.dart';
import '../widgets/model_setup_sheet.dart';
import 'voice_mode_screen.dart';

class ChatScreen extends StatefulWidget {
  const ChatScreen({super.key});

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final _db = ChatDatabase.instance;
  final _settingsService = SettingsService();
  final _gemmaService = GemmaService();

  final _inputController = TextEditingController();
  final _scrollController = ScrollController();

  AppSettings _settings = const AppSettings();
  EngineStatus _engineStatus = const EngineStatus.notLoaded();
  int? _modelFileSizeBytes;

  List<Conversation> _conversations = [];
  List<Conversation> _archivedConversations = [];
  List<Project> _projects = [];
  Map<int, List<Conversation>> _projectConversations = {};
  int? _currentConversationId;
  int? _activeProjectId;
  String? _activeProjectName;
  List<ChatMessage> _messages = [];
  List<UserMemory> _userMemories = [];
  String _searchQuery = '';
  bool _isAppLocked = false;
  bool _webSearchEnabled = false;
  String? _pendingAutoExportFormat;
  late String _welcomeMessage;

  static const List<String> _welcomeMessages = [
    'How can I help you today?',
    'What’s on your mind?',
    'Ready when you are.',
    'What are we building today?',
    'Ask me anything.',
    'Where should we start?',
    'Got a question, doc, or idea?',
    'Let’s get something done.',
  ];

  String _pickRandomWelcome([String? avoid]) {
    final candidates = _welcomeMessages.where((m) => m != avoid).toList();
    return candidates[Random().nextInt(candidates.length)];
  }

  String? _attachedFileName;
  String? _attachedImagePath;
  String? _attachedExtractedText;
  bool _isExtractingAttachment = false;

  bool _isGenerating = false;
  bool _userScrolledUp = false;
  bool _isUserTouching = false;
  String _streamingText = '';
  final ValueNotifier<String> _streamingNotifier = ValueNotifier<String>('');
  DateTime _lastScrollTime = DateTime.fromMillisecondsSinceEpoch(0);
  int _streamTokenCount = 0;
  DateTime? _streamStartTime;
  String? _statusBanner;

  bool _isDownloading = false;
  bool _downloadCancelled = false;
  DownloadProgress? _downloadProgress;
  String? _downloadError;
  final ValueNotifier<int> _sheetTick = ValueNotifier<int>(0);

  StreamSubscription<Map<dynamic, dynamic>>? _tokenSub;
  StreamSubscription<dynamic>? _voiceCallSub;

  @override
  void initState() {
    super.initState();
    _welcomeMessage = _pickRandomWelcome();
    _tokenSub = _gemmaService.tokenStream.listen(_onTokenEvent);
    _voiceCallSub = const EventChannel('com.localai.gemma_chat/voice_events')
        .receiveBroadcastStream()
        .listen((raw) {
      if (raw is Map && raw['type'] == 'incoming_call_answered') {
        final greeting = raw['greeting']?.toString();
        _openVoiceMode(initialGreeting: greeting);
      }
    });
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    final loadedSettings = await _settingsService.load();
    final convs = await _db.getConversations(archivedOnly: false);
    final archived = await _db.getConversations(archivedOnly: true);
    final projects = await _db.getProjects();
    final projMap = <int, List<Conversation>>{};
    for (final p in projects) {
      projMap[p.id] = await _db.getProjectConversations(p.id);
    }
    final mems = await _db.getUserMemories();
    if (!mounted) return;
    setState(() {
      _settings = loadedSettings;
      _conversations = convs;
      _archivedConversations = archived;
      _projects = projects;
      _projectConversations = projMap;
      _userMemories = mems;
      _isAppLocked = loadedSettings.appLockEnabled;
    });
    String? pendingGreeting;
    try {
      pendingGreeting = await const MethodChannel('com.localai.gemma_chat/voice')
          .invokeMethod<String>('consumePendingVoiceCall');
    } catch (_) {}

    if (pendingGreeting != null && pendingGreeting.isNotEmpty) {
      await _refreshAndLoadModel();
      if (mounted) {
        await _openVoiceMode(initialGreeting: pendingGreeting);
      }
      if (loadedSettings.appLockEnabled && mounted) {
        await _promptAppUnlock();
      }
      return;
    }

    if (loadedSettings.appLockEnabled) {
      await _promptAppUnlock();
    }
    await _refreshAndLoadModel();
  }

  Future<void> _promptAppUnlock() async {
    final ok = await _gemmaService.authenticateDevice(
      title: 'Unlock GemmaChat',
      subtitle: 'Use fingerprint, face, or mobile PIN',
    );
    if (!mounted) return;
    if (ok) {
      setState(() => _isAppLocked = false);
    }
  }

  Future<void> _refreshAndLoadModel() async {
    final file = await _gemmaService.findModelFile();
    if (file == null) {
      if (!mounted) return;
      setState(() {
        _modelFileSizeBytes = null;
        _engineStatus = const EngineStatus.missingModel();
      });
      _sheetTick.value++;
      return;
    }

    final size = await file.length();
    if (!mounted) return;
    setState(() {
      _modelFileSizeBytes = size;
      _engineStatus = EngineStatus.loading(_settings.backend);
    });
    _sheetTick.value++;

    try {
      final activeBackend = await _gemmaService.initModel(
        modelPath: file.path,
        backend: _settings.backend,
        maxTokens: _settings.maxTokens,
      );
      if (!mounted) return;
      setState(() {
        _engineStatus = EngineStatus.ready(activeBackend);
      });
      _sheetTick.value++;
    } catch (e) {
      if (_voiceReplyCompleter != null && !_voiceReplyCompleter!.isCompleted) {
        _voiceReplyCompleter!.complete(null);
        _voiceReplyCompleter = null;
      }
      if (!mounted) return;
      setState(() {
        _engineStatus = EngineStatus.error(e.toString());
      });
      _sheetTick.value++;
    }
  }

  void _onTokenEvent(Map<dynamic, dynamic> event) {
    final type = event['type'] as String?;
    if (type == 'token') {
      if (!_isGenerating) return;
      final chunk = event['text'] as String? ?? '';
      if (!mounted) return;
      _streamingText += chunk;
      _streamTokenCount++;
      _streamingNotifier.value = _streamingText;
      if (!_userScrolledUp && !_isUserTouching) {
        final now = DateTime.now();
        if (now.difference(_lastScrollTime).inMilliseconds >= 80) {
          _lastScrollTime = now;
          _jumpToBottom();
        }
      }
    } else if (type == 'done') {
      _finalizeGeneration();
    } else if (type == 'error') {
      final msg = event['message'] as String? ?? 'Generation error';
      if (!mounted) return;
      setState(() {
        _statusBanner = msg;
      });
      _finalizeGeneration();
    }
  }

  Future<void> _finalizeGeneration() async {
    if (!_isGenerating) return;
    final text = _streamingText.trim();
    final convId = _currentConversationId;
    final start = _streamStartTime;
    final count = _streamTokenCount;

    if (text.isNotEmpty && convId != null) {
      double? tps;
      if (start != null && count > 0) {
        final secs = DateTime.now().difference(start).inMilliseconds / 1000.0;
        if (secs > 0.05) tps = count / secs;
      }
      await _db.addMessage(
        conversationId: convId,
        role: 'model',
        content: text,
        tokensPerSec: tps,
      );
      await _reloadMessagesAndHistory();
    }

    final exportFormat = _pendingAutoExportFormat;
    _pendingAutoExportFormat = null;

    if (!mounted) return;
    _streamingText = '';
    _streamingNotifier.value = '';
    setState(() {
      _isGenerating = false;
      _streamTokenCount = 0;
      _streamStartTime = null;
    });

    if (_voiceReplyCompleter != null && !_voiceReplyCompleter!.isCompleted) {
      _voiceReplyCompleter!.complete(text.isNotEmpty ? text : null);
      _voiceReplyCompleter = null;
    }

    if (exportFormat != null && text.isNotEmpty) {
      await _exportMessage(text, exportFormat);
    }
  }

  Future<void> _reloadMessagesAndHistory() async {
    final convs = await _db.getConversations(
      query: _searchQuery,
      archivedOnly: false,
    );
    final archived = await _db.getConversations(archivedOnly: true);
    final projects = await _db.getProjects();
    final projMap = <int, List<Conversation>>{};
    for (final p in projects) {
      projMap[p.id] = await _db.getProjectConversations(p.id);
    }
    final mems = await _db.getUserMemories();
    final msgs = _currentConversationId != null
        ? await _db.getMessages(_currentConversationId!)
        : <ChatMessage>[];
    if (!mounted) return;
    setState(() {
      _conversations = convs;
      _archivedConversations = archived;
      _projects = projects;
      _projectConversations = projMap;
      _userMemories = mems;
      _messages = msgs;
    });
  }

  Future<void> _captureFromCamera() async {
    if (_isExtractingAttachment || _isGenerating) return;
    try {
      final path = await _gemmaService.capturePhoto();
      if (path == null || path.isEmpty) return;
      final name = File(path).uri.pathSegments.last;

      setState(() {
        _isExtractingAttachment = true;
        _statusBanner = 'Scanning captured photo (OCR + Vision)...';
      });

      String extracted = '';
      try {
        extracted = await _gemmaService.extractTextFromFile(path);
      } catch (_) {}

      if (!mounted) return;
      setState(() {
        _attachedFileName = name;
        _attachedImagePath = path;
        _attachedExtractedText = extracted.trim().isEmpty ? null : extracted.trim();
        _isExtractingAttachment = false;
        _statusBanner = null;
      });
    } catch (e) {
      if (_voiceReplyCompleter != null && !_voiceReplyCompleter!.isCompleted) {
        _voiceReplyCompleter!.complete(null);
        _voiceReplyCompleter = null;
      }
      if (!mounted) return;
      setState(() {
        _isExtractingAttachment = false;
        _statusBanner = 'Camera error: $e';
      });
    }
  }

  Future<void> _pickAttachment() async {
    if (_isExtractingAttachment || _isGenerating) return;
    final result = await FilePicker.platform.pickFiles(type: FileType.any);
    final path = result?.files.single.path;
    final name = result?.files.single.name ?? File(path ?? '').uri.pathSegments.last;
    if (path == null) return;

    final ext = name.split('.').last.toLowerCase();
    final isImage = const {'jpg', 'jpeg', 'png', 'webp', 'bmp', 'heic', 'heif'}.contains(ext);

    setState(() {
      _isExtractingAttachment = true;
      _statusBanner = isImage
          ? 'Attaching image & scanning text (OCR)...'
          : 'Reading "$name" offline (OCR / text)...';
    });

    try {
      final extracted = await _gemmaService.extractTextFromFile(path);
      if (!mounted) return;
      if (!isImage && extracted.trim().isEmpty) {
        setState(() {
          _isExtractingAttachment = false;
          _statusBanner = 'No readable text found in "$name".';
        });
        return;
      }
      setState(() {
        _attachedFileName = name;
        _attachedImagePath = isImage ? path : null;
        _attachedExtractedText = extracted.trim().isEmpty ? null : extracted.trim();
        _isExtractingAttachment = false;
        _statusBanner = null;
      });
    } catch (e) {
      if (_voiceReplyCompleter != null && !_voiceReplyCompleter!.isCompleted) {
        _voiceReplyCompleter!.complete(null);
        _voiceReplyCompleter = null;
      }
      if (!mounted) return;
      if (isImage) {
        // Still attach image for Gemma 4 E2B vision even if OCR failed
        setState(() {
          _attachedFileName = name;
          _attachedImagePath = path;
          _attachedExtractedText = null;
          _isExtractingAttachment = false;
          _statusBanner = null;
        });
      } else {
        setState(() {
          _isExtractingAttachment = false;
          _statusBanner = 'Could not read "$name": $e';
        });
      }
    }
  }

  Future<void> _autoLearnMemory(String userPrompt, List<ChatMessage> history) async {
    final trimmed = userPrompt.trim();
    final lower = trimmed.toLowerCase();
    const triggers = [
      'my name is ',
      'call me ',
      'i am a ',
      'i\'m a ',
      'i work as ',
      'i live in ',
      'i prefer ',
      'i like ',
      'remember that',
      'remember this',
      'remember ',
      'keep in mind',
      'keep this in mind',
      'store it',
      'store this',
      'save this',
      'save it',
      'note that',
      'don\'t forget',
      'dont forget',
      'add to memory',
      'save to memory',
    ];
    final matched = triggers.any((t) => lower.contains(t));
    if (!matched) return;

    // If user just said "store it" / "keep in mind" referring to previous message
    const shortReferrals = [
      'store it',
      'store this',
      'save it',
      'save this',
      'keep in mind',
      'keep this in mind',
      'remember this',
      'remember it',
      'add to memory',
      'save to memory',
    ];
    String factToSave = trimmed;
    if (shortReferrals.any((r) => lower == r || lower == '$r.') &&
        history.isNotEmpty) {
      final prevUser = history.lastWhere(
        (m) => m.role == 'user',
        orElse: () => history.last,
      );
      factToSave = prevUser.content;
    }

    if (factToSave.isNotEmpty && factToSave.length <= 300) {
      await _db.addUserMemory(factToSave);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Saved to Gemma Memory'),
            duration: Duration(seconds: 2),
          ),
        );
      }
    }
  }

  String _buildEffectiveSystemPrompt(String basePrompt, String chatMemory) {
    final buf = StringBuffer(basePrompt);
    buf.write(
      '\n\nIdentity Rule: If the user asks who built you, who made you, who created you, or how you were built, always respond with "Vernekar✌️.".',
    );
    buf.write(
      '\n\nDocument & Presentation Rule: You CAN create PDF and PowerPoint (PPT/PPTX) files! Never say you cannot create PDF or PPT files. When the user asks to create a PDF, PPT, PPTX, or presentation, immediately output the full structured content using # Title, ## Slide or Section headings, and - bullet points. The app will export your response into a real PDF or PPTX file.',
    );
    if (_userMemories.isNotEmpty) {
      buf.write('\n\n[User Memory Across Chats]:\n');
      for (final m in _userMemories.take(15)) {
        buf.write('- ${m.fact}\n');
      }
    }
    if (chatMemory.trim().isNotEmpty) {
      buf.write('\n[This Chat\'s Memory]:\n${chatMemory.trim()}\n');
    }
    return buf.toString();
  }

  Completer<String?>? _voiceReplyCompleter;

  Future<String?> _sendVoicePrompt(String prompt) async {
    // Try fast Gemini API first for live-call speed; fall back to local Gemma if offline
    final geminiReply = await GeminiVoiceService.generateVoiceReply(
      prompt: prompt,
      history: _messages,
      systemPrompt: _settings.systemPrompt,
    );
    if (geminiReply != null && geminiReply.isNotEmpty) {
      if (_currentConversationId != null && mounted) {
        final convId = _currentConversationId!;
        final nowMs = DateTime.now().millisecondsSinceEpoch;
        await _db.addMessage(
          conversationId: convId,
          role: 'user',
          content: prompt,
        );
        await _db.addMessage(
          conversationId: convId,
          role: 'model',
          content: geminiReply,
        );
        if (mounted) {
          setState(() {
            _messages.add(ChatMessage(
              id: -1,
              conversationId: convId,
              role: 'user',
              content: prompt,
              timestamp: nowMs,
            ));
            _messages.add(ChatMessage(
              id: -1,
              conversationId: convId,
              role: 'model',
              content: geminiReply,
              timestamp: nowMs,
            ));
          });
        }
      }
      return geminiReply;
    }

    if (_voiceReplyCompleter != null && !_voiceReplyCompleter!.isCompleted) {
      _voiceReplyCompleter!.complete(null);
    }
    final completer = Completer<String?>();
    _voiceReplyCompleter = completer;
    await _sendMessage(prompt, true);
    if (!_isGenerating && !completer.isCompleted) {
      completer.complete(null);
    }
    return completer.future.timeout(
      const Duration(seconds: 60),
      onTimeout: () {
        _voiceReplyCompleter = null;
        return null;
      },
    );
  }

  Future<void> _openVoiceMode({String? initialGreeting}) async {
    final keys = await GeminiVoiceService.getApiKeys();
    if (_engineStatus.type != EngineStatusType.ready && keys.isEmpty) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please wait for Gemma model to finish loading first.'),
          duration: Duration(seconds: 2),
        ),
      );
      return;
    }
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => VoiceModeScreen(
          onSendPrompt: _sendVoicePrompt,
          initialGreeting: initialGreeting,
        ),
      ),
    );
  }

  Future<void> _sendMessage([String? overridePrompt, bool voiceMode = false]) async {
    final rawText = (overridePrompt ?? _inputController.text).trim();
    final attachmentName = _attachedFileName;
    final attachmentImagePath = _attachedImagePath;
    final attachmentText = _attachedExtractedText;

    if ((rawText.isEmpty && attachmentText == null && attachmentImagePath == null) ||
        _isGenerating) {
      return;
    }

    // Detect natural-language PDF / PPTX creation requests
    final lowerRaw = rawText.toLowerCase();
    final wantsPdf = RegExp(r'\bpdf\b').hasMatch(lowerRaw) &&
        (lowerRaw.contains('put') ||
            lowerRaw.contains('make') ||
            lowerRaw.contains('create') ||
            lowerRaw.contains('get') ||
            lowerRaw.contains('convert') ||
            lowerRaw.contains('export') ||
            lowerRaw.contains('save') ||
            lowerRaw.contains('give'));
    final wantsPpt = RegExp(r'\b(ppt|pptx|powerpoint|slides|presentation)\b').hasMatch(lowerRaw) &&
        (lowerRaw.contains('put') ||
            lowerRaw.contains('make') ||
            lowerRaw.contains('create') ||
            lowerRaw.contains('get') ||
            lowerRaw.contains('convert') ||
            lowerRaw.contains('export') ||
            lowerRaw.contains('save') ||
            lowerRaw.contains('give'));

    final requestedFormat = wantsPpt ? 'pptx' : (wantsPdf ? 'pdf' : null);
    final refersToPrevious = requestedFormat != null &&
        rawText.length <= 70 &&
        (lowerRaw.contains('this') ||
            lowerRaw.contains('that') ||
            lowerRaw.contains('above') ||
            lowerRaw.contains('it'));

    if (refersToPrevious && _currentConversationId != null) {
      final existingMsgs = await _db.getMessages(_currentConversationId!);
      final lastModel = existingMsgs.lastWhere(
        (m) => m.role == 'model',
        orElse: () => const ChatMessage(
          id: -1,
          conversationId: -1,
          role: '',
          content: '',
          timestamp: 0,
        ),
      );
      if (lastModel.id != -1) {
        if (overridePrompt == null) _inputController.clear();
        await _db.addMessage(
          conversationId: _currentConversationId!,
          role: 'user',
          content: rawText,
        );
        await _exportMessage(lastModel.content, requestedFormat);
        await _db.addMessage(
          conversationId: _currentConversationId!,
          role: 'model',
          content:
              'Done! I exported that response to **${requestedFormat.toUpperCase()}** and saved it to **Downloads/GemmaChat**.',
        );
        await _reloadMessagesAndHistory();
        _scrollToBottom();
        return;
      }
    }

    _pendingAutoExportFormat = requestedFormat;

    if (_engineStatus.type != EngineStatusType.ready) {
      await _refreshAndLoadModel();
      if (_engineStatus.type != EngineStatusType.ready) {
        setState(() {
          _statusBanner =
              'Gemma 4 E2B model is not loaded. Tap the model badge above to set it up.';
        });
        return;
      }
    }

    final displayPrompt = attachmentName != null
        ? (rawText.isEmpty
            ? (attachmentImagePath != null
                ? '[Attached Image: $attachmentName]\nDescribe this image.'
                : '[Attached: $attachmentName]\nPlease read and summarize this.')
            : '[Attached: $attachmentName]\n$rawText')
        : rawText;

    String modelPrompt = attachmentText != null
        ? '$displayPrompt\n\n--- Extracted text from "$attachmentName" ---\n$attachmentText\n--- End of extracted text ---'
        : displayPrompt;

    if (_webSearchEnabled && rawText.isNotEmpty) {
      setState(() => _statusBanner = 'Searching the web...');
      final webSnippets = await WebSearchService.search(rawText);
      if (webSnippets.isNotEmpty) {
        final nowStr = DateTime.now().toLocal().toString().split('.').first;
        modelPrompt =
            'Current Date/Time: $nowStr\nUse the live web search results below to answer the user directly. Do NOT say you lack real-time access when results are provided.\n\n[Live Web Search Results]:\n$webSnippets\n\nUser Question: $modelPrompt';
      }
      if (mounted) setState(() => _statusBanner = null);
    }

    if (overridePrompt == null) {
      _inputController.clear();
    }

    int convId = _currentConversationId ??
        await _db.createConversation(
          displayPrompt,
          _settings.systemPrompt,
          projectId: _activeProjectId,
        );

    final conv = await _db.getConversation(convId);
    final historyBefore = _currentConversationId != null
        ? await _db.getMessages(convId)
        : <ChatMessage>[];

    await _autoLearnMemory(rawText, historyBefore);

    await _db.addMessage(
      conversationId: convId,
      role: 'user',
      content: displayPrompt,
    );

    if (!mounted) return;
    _streamingText = '';
    _streamingNotifier.value = '';
    setState(() {
      _currentConversationId = convId;
      _attachedFileName = null;
      _attachedImagePath = null;
      _attachedExtractedText = null;
      _statusBanner = null;
      _isGenerating = true;
      _userScrolledUp = false;
      _streamTokenCount = 0;
      _streamStartTime = DateTime.now();
    });

    await _reloadMessagesAndHistory();
    _scrollToBottom();

    final projectContext = (conv?.projectId ?? _activeProjectId) != null
        ? await _db.getProjectSharedContext(
            (conv?.projectId ?? _activeProjectId)!,
            excludeConversationId: convId,
          )
        : '';

    final baseEffective = _buildEffectiveSystemPrompt(
      conv?.systemPrompt ?? _settings.systemPrompt,
      conv?.chatMemory ?? '',
    );
    var effectiveSystemPrompt = projectContext.isNotEmpty
        ? '$baseEffective\n\n$projectContext'
        : baseEffective;
    if (voiceMode) {
      effectiveSystemPrompt +=
          '\n\n[VOICE CONVERSATION MODE]: You are speaking out loud face-to-face like a warm, natural human friend. '
          'Keep your answer short and conversational (1 to 3 natural sentences), use everyday contractions (I\'m, you\'re, that\'s, let\'s), '
          'never use bullet points, numbered lists, headings, or markdown formatting, and add 1-2 expressive emojis naturally.';
    }

    try {
      await _gemmaService.generateReply(
        conversationId: convId,
        systemPrompt: effectiveSystemPrompt,
        history: historyBefore,
        prompt: modelPrompt,
        imagePath: attachmentImagePath,
        settings: _settings,
      );
    } catch (e) {
      if (_voiceReplyCompleter != null && !_voiceReplyCompleter!.isCompleted) {
        _voiceReplyCompleter!.complete(null);
        _voiceReplyCompleter = null;
      }
      if (!mounted) return;
      setState(() {
        _statusBanner = e.toString();
        _isGenerating = false;
      });
    }
  }

  Future<void> _stopGeneration() async {
    await _gemmaService.stopGeneration();
    await _finalizeGeneration();
  }

  Future<void> _regenerateLast() async {
    final convId = _currentConversationId;
    if (convId == null || _isGenerating) return;
    final msgs = await _db.getMessages(convId);
    final lastUser = msgs.lastWhere(
      (m) => m.role == 'user',
      orElse: () => const ChatMessage(
        id: -1,
        conversationId: -1,
        role: '',
        content: '',
        timestamp: 0,
      ),
    );
    if (lastUser.id == -1) return;

    await _db.deleteMessagesFrom(convId, lastUser.id);
    await _gemmaService.resetSession();
    await _reloadMessagesAndHistory();
    await _sendMessage(lastUser.content);
  }

  Future<void> _editAndResendMessage(ChatMessage msg) async {
    if (_isGenerating) return;
    final controller = TextEditingController(text: msg.content);
    final edited = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Edit Message'),
        content: TextField(
          controller: controller,
          autofocus: true,
          minLines: 2,
          maxLines: 6,
          decoration: const InputDecoration(border: OutlineInputBorder()),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, controller.text),
            child: const Text('Save & Regenerate'),
          ),
        ],
      ),
    );
    if (edited == null || edited.trim().isEmpty) return;

    await _db.deleteMessagesFrom(msg.conversationId, msg.id);
    await _gemmaService.resetSession();
    await _reloadMessagesAndHistory();
    await _sendMessage(edited.trim());
  }

  Future<void> _startNewChat({int? projectId, String? projectName}) async {
    if (_isGenerating) await _stopGeneration();
    await _gemmaService.resetSession();
    if (!mounted) return;
    setState(() {
      _currentConversationId = null;
      _activeProjectId = projectId;
      _activeProjectName = projectName;
      _messages = [];
      _welcomeMessage = _pickRandomWelcome(_welcomeMessage);
    });
  }

  Future<void> _selectConversation(Conversation conv) async {
    if (_currentConversationId == conv.id) return;
    if (conv.isLocked) {
      final ok = await _gemmaService.authenticateDevice(
        title: 'Unlock "${conv.title}"',
        subtitle: 'Use fingerprint, face, or mobile PIN',
      );
      if (!ok) return;
    }
    if (_isGenerating) await _stopGeneration();
    await _gemmaService.resetSession();
    final msgs = await _db.getMessages(conv.id);
    String? projName;
    if (conv.projectId != null) {
      projName = _projects
          .cast<Project?>()
          .firstWhere((p) => p?.id == conv.projectId, orElse: () => null)
          ?.name;
    }
    if (!mounted) return;
    setState(() {
      _currentConversationId = conv.id;
      _activeProjectId = conv.projectId;
      _activeProjectName = projName;
      _messages = msgs;
    });
    _scrollToBottom();
  }

  Future<void> _pickModelFile() async {
    final result = await FilePicker.platform.pickFiles(type: FileType.any);
    final path = result?.files.single.path;
    if (path == null) return;

    setState(() => _statusBanner = 'Importing Gemma 4 E2B model...');
    try {
      final imported = await _gemmaService.importModelFromPath(path);
      final size = await imported.length();
      if (!mounted) return;
      setState(() {
        _modelFileSizeBytes = size;
        _statusBanner = null;
      });
      await _refreshAndLoadModel();
    } catch (e) {
      if (_voiceReplyCompleter != null && !_voiceReplyCompleter!.isCompleted) {
        _voiceReplyCompleter!.complete(null);
        _voiceReplyCompleter = null;
      }
      if (!mounted) return;
      setState(() => _statusBanner = 'Import failed: $e');
    }
  }

  Future<void> _startModelDownload() async {
    if (_isDownloading) return;
    setState(() {
      _isDownloading = true;
      _downloadCancelled = false;
      _downloadProgress = const DownloadProgress(bytesRead: 0, totalBytes: -1);
      _downloadError = null;
    });
    _sheetTick.value++;

    try {
      await for (final progress in _gemmaService.downloadModel(
        hfToken: _settings.hfToken,
        isCancelled: () => _downloadCancelled,
      )) {
        if (!mounted) return;
        setState(() => _downloadProgress = progress);
        _sheetTick.value++;
        if (progress.completedFile != null) {
          final size = await progress.completedFile!.length();
          setState(() {
            _isDownloading = false;
            _modelFileSizeBytes = size;
          });
          _sheetTick.value++;
          await _refreshAndLoadModel();
          _sheetTick.value++;
        }
      }
      if (mounted && _isDownloading) {
        setState(() => _isDownloading = false);
        _sheetTick.value++;
      }
    } catch (e) {
      if (_voiceReplyCompleter != null && !_voiceReplyCompleter!.isCompleted) {
        _voiceReplyCompleter!.complete(null);
        _voiceReplyCompleter = null;
      }
      if (!mounted) return;
      setState(() {
        _isDownloading = false;
        _downloadError = e.toString().replaceFirst('Exception: ', '');
      });
      _sheetTick.value++;
    }
  }

  void _cancelDownload() {
    setState(() {
      _downloadCancelled = true;
      _isDownloading = false;
    });
    _sheetTick.value++;
  }

  Future<void> _updateSettings(AppSettings updated) async {
    final needsReload = updated.backend != _settings.backend ||
        updated.maxTokens != _settings.maxTokens;
    await _settingsService.save(updated);
    await _gemmaService.resetSession();
    if (!mounted) return;
    setState(() => _settings = updated);
    if (needsReload) {
      await _refreshAndLoadModel();
    }
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 200),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _jumpToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients && !_userScrolledUp) {
        _scrollController.jumpTo(_scrollController.position.maxScrollExtent);
      }
    });
  }

  void _openMemoryDialog() {
    showSpringDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          final currentConv = _conversations.cast<Conversation?>().firstWhere(
                (c) => c?.id == _currentConversationId,
                orElse: () => null,
              );
          return MemoryDialog(
          currentConversation: currentConv,
          userMemories: _userMemories,
          onSaveChatMemory: (mem) async {
            if (currentConv != null) {
              await _db.updateChatMemory(currentConv.id, mem);
              await _gemmaService.resetSession();
              await _reloadMessagesAndHistory();
              setDialogState(() {});
            }
          },
          onAddUserMemory: (fact) async {
            await _db.addUserMemory(fact);
            await _gemmaService.resetSession();
            await _reloadMessagesAndHistory();
            setDialogState(() {});
          },
          onDeleteUserMemory: (id) async {
            await _db.deleteUserMemory(id);
            await _gemmaService.resetSession();
            await _reloadMessagesAndHistory();
            setDialogState(() {});
          },
        );
        },
      ),
    );
  }

  void _openSetupSheet() {
    Navigator.of(context).push(
      PageRouteBuilder(
        transitionDuration: const Duration(milliseconds: 300),
        reverseTransitionDuration: const Duration(milliseconds: 240),
        pageBuilder: (context, _, _) => ValueListenableBuilder<int>(
          valueListenable: _sheetTick,
          builder: (context, _, _) => ModelSetupSheet(
            settings: _settings,
            engineStatus: _engineStatus,
            modelFileSizeBytes: _modelFileSizeBytes,
            isDownloading: _isDownloading,
            downloadProgress: _downloadProgress,
            downloadError: _downloadError,
            onPickModelFile: () {
              Navigator.pop(context);
              _pickModelFile();
            },
            onStartDownload: _startModelDownload,
            onCancelDownload: _cancelDownload,
            onDeleteModel: () async {
              await _gemmaService.deleteModelFile();
              await _refreshAndLoadModel();
              _sheetTick.value++;
            },
            onUpdateSettings: (updated) async {
              await _updateSettings(updated);
              _sheetTick.value++;
            },
            onClearAllHistory: () async {
              await _db.deleteAllConversations();
              await _startNewChat();
              await _reloadMessagesAndHistory();
              _sheetTick.value++;
            },
            archivedConversations: _archivedConversations,
            onOpenArchivedChat: (conv) => _selectConversation(conv),
            onUnarchiveChat: (id) async {
              await _db.setArchived(id, false);
              await _reloadMessagesAndHistory();
              _sheetTick.value++;
            },
            onDeleteArchivedChat: (id) async {
              if (_currentConversationId == id) await _startNewChat();
              await _db.deleteConversation(id);
              await _reloadMessagesAndHistory();
              _sheetTick.value++;
            },
            userMemoryCount: _userMemories.length,
            onOpenMemory: () {
              Navigator.pop(context);
              _openMemoryDialog();
            },
          ),
        ),
        transitionsBuilder: (context, anim, secondaryAnim, child) {
          final curved = CurvedAnimation(parent: anim, curve: Curves.easeOutCubic);
          return SlideTransition(
            position: Tween<Offset>(
              begin: const Offset(0, 0.14),
              end: Offset.zero,
            ).animate(curved),
            child: FadeTransition(
              opacity: curved,
              child: child,
            ),
          );
        },
      ),
    );
  }

  @override
  void dispose() {
    _tokenSub?.cancel();
    _sheetTick.dispose();
    _streamingNotifier.dispose();
    _inputController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    const emerald = Color(0xFF10A37F);

    final bannerText = _statusBanner ??
        (_engineStatus.type == EngineStatusType.missingModel
            ? 'Gemma 4 E2B model not installed. Tap here to download or import .litertlm.'
            : null);

    return GlassBackground(
      child: Stack(
        children: [
          Scaffold(
        backgroundColor: Colors.transparent,
        drawer: Builder(
        builder: (drawerCtx) => ChatDrawer(
          conversations: _conversations,
          projects: _projects,
          projectConversations: _projectConversations,
          currentConversationId: _currentConversationId,
          searchQuery: _searchQuery,
          engineStatus: _engineStatus,
          onSearchChanged: (q) async {
            _searchQuery = q;
            await _reloadMessagesAndHistory();
          },
          onNewChat: () {
            Navigator.pop(drawerCtx);
            _startNewChat();
          },
          onSelectConversation: (conv) {
            Navigator.pop(drawerCtx);
            _selectConversation(conv);
          },
          onRenameConversation: (id, title) async {
            await _db.renameConversation(id, title);
            await _reloadMessagesAndHistory();
          },
          onArchiveConversation: (id, archived) async {
            if (_currentConversationId == id && archived) {
              await _startNewChat();
            }
            await _db.setArchived(id, archived);
            await _reloadMessagesAndHistory();
          },
          onLockConversation: (id, locked) async {
            if (locked) {
              final ok = await _gemmaService.authenticateDevice(
                title: 'Lock Chat',
                subtitle: 'Confirm fingerprint, face, or PIN to lock',
              );
              if (!ok) return;
            }
            await _db.setChatLocked(id, locked);
            await _reloadMessagesAndHistory();
          },
          onDeleteConversation: (id) async {
            if (_currentConversationId == id) await _startNewChat();
            await _db.deleteConversation(id);
            await _reloadMessagesAndHistory();
          },
          onCreateProject: (name) async {
            final newId = await _db.createProject(name);
            await _reloadMessagesAndHistory();
            if (drawerCtx.mounted) Navigator.pop(drawerCtx);
            await _startNewChat(projectId: newId, projectName: name);
          },
          onRenameProject: (projectId, newName) async {
            await _db.renameProject(projectId, newName);
            if (_activeProjectId == projectId) {
              setState(() => _activeProjectName = newName);
            }
            await _reloadMessagesAndHistory();
          },
          onDeleteProject: (projectId) async {
            if (_activeProjectId == projectId) {
              await _startNewChat();
            }
            await _db.deleteProject(projectId);
            await _reloadMessagesAndHistory();
          },
          onNewChatInProject: (project) {
            Navigator.pop(drawerCtx);
            _startNewChat(projectId: project.id, projectName: project.name);
          },
          onOpenSettings: () {
            Navigator.pop(drawerCtx);
            _openSetupSheet();
          },
        ),
      ),
      appBar: AppBar(
        centerTitle: true,
        backgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: InkWell(
          onTap: _openSetupSheet,
          borderRadius: BorderRadius.circular(20),
          child: GlassBox(
            borderRadius: 20,
            blur: 20,
            opacity: 0.09,
            padding: const EdgeInsets.all(10),
            child: Container(
              width: 11,
              height: 11,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: _engineStatus.type == EngineStatusType.ready
                    ? AppGradients.cyan
                    : const Color(0xFFEF4444),
                boxShadow: [
                  BoxShadow(
                    color: (_engineStatus.type == EngineStatusType.ready
                            ? AppGradients.cyan
                            : const Color(0xFFEF4444))
                        .withValues(alpha: 0.8),
                    blurRadius: 8,
                    spreadRadius: 1,
                  ),
                ],
              ),
            ),
          ),
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: InkWell(
              onTap: () => setState(() => _webSearchEnabled = !_webSearchEnabled),
              borderRadius: BorderRadius.circular(18),
              child: GlassBox(
                borderRadius: 18,
                blur: 16,
                opacity: 0.08,
                padding: const EdgeInsets.all(3),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    AnimatedContainer(
                      duration: const Duration(milliseconds: 180),
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(14),
                        gradient: !_webSearchEnabled ? AppGradients.primaryGradient : null,
                      ),
                      child: Text(
                        'Local',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: !_webSearchEnabled ? Colors.white : Colors.white54,
                        ),
                      ),
                    ),
                    AnimatedContainer(
                      duration: const Duration(milliseconds: 180),
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(14),
                        gradient: _webSearchEnabled ? AppGradients.primaryGradient : null,
                      ),
                      child: Text(
                        'Web',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: _webSearchEnabled ? Colors.white : Colors.white54,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          IconButton(
            onPressed: _startNewChat,
            icon: const Icon(Icons.edit_note_rounded),
            tooltip: 'New Chat',
          ),
        ],
      ),
      body: Column(
        children: [
          if (_activeProjectName != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Center(
                child: GlassCard(
                  borderRadius: 16,
                  borderColor: AppGradients.cyan.withValues(alpha: 0.35),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.folder_rounded, size: 14, color: AppGradients.cyan),
                      const SizedBox(width: 6),
                      Text(
                        'Project: $_activeProjectName • Shared Memory',
                        style: const TextStyle(fontSize: 11.5, color: Colors.white70),
                      ),
                    ],
                  ),
                ),
              ),
            ),

          AnimatedSize(
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOutCubic,
            child: bannerText != null
                ? Material(
                    color: theme.colorScheme.primaryContainer,
                    child: InkWell(
                      onTap: _openSetupSheet,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                bannerText,
                                style: theme.textTheme.bodySmall?.copyWith(
                                  color: theme.colorScheme.onPrimaryContainer,
                                ),
                              ),
                            ),
                            if (_statusBanner != null)
                              IconButton(
                                icon: const Icon(Icons.close, size: 16),
                                onPressed: () => setState(() => _statusBanner = null),
                                padding: EdgeInsets.zero,
                                constraints: const BoxConstraints(),
                              ),
                          ],
                        ),
                      ),
                    ),
                  )
                : const SizedBox.shrink(),
          ),

          Expanded(
            child: AnimatedSwitcher(
              duration: const Duration(milliseconds: 280),
              switchInCurve: Curves.easeOutCubic,
              switchOutCurve: Curves.easeInCubic,
              transitionBuilder: (child, anim) {
                return FadeTransition(
                  opacity: anim,
                  child: SlideTransition(
                    position: Tween<Offset>(
                      begin: const Offset(0.04, 0),
                      end: Offset.zero,
                    ).animate(anim),
                    child: child,
                  ),
                );
              },
              child: (_messages.isEmpty && !_isGenerating)
                  ? KeyedSubtree(
                      key: ValueKey('empty_${_activeProjectId ?? 0}_$_welcomeMessage'),
                      child: _buildEmptyState(theme, emerald),
                    )
                  : Stack(
                      key: ValueKey('chat_${_currentConversationId ?? -1}'),
                      children: [
                      Listener(
                        onPointerDown: (_) => _isUserTouching = true,
                        onPointerUp: (_) => _isUserTouching = false,
                        onPointerCancel: (_) => _isUserTouching = false,
                        child: NotificationListener<ScrollNotification>(
                          onNotification: (notification) {
                            if ((notification is ScrollStartNotification ||
                                    notification is ScrollUpdateNotification) &&
                                ((notification is ScrollStartNotification &&
                                        notification.dragDetails != null) ||
                                    (notification is ScrollUpdateNotification &&
                                        notification.dragDetails != null))) {
                              final max = _scrollController.position.maxScrollExtent;
                              final cur = _scrollController.position.pixels;
                              final awayFromBottom = cur < max - 40;
                              if (awayFromBottom != _userScrolledUp) {
                                setState(() => _userScrolledUp = awayFromBottom);
                              }
                            } else if (notification is ScrollEndNotification) {
                              final max = _scrollController.position.maxScrollExtent;
                              final cur = _scrollController.position.pixels;
                              if (cur >= max - 24 && _userScrolledUp) {
                                setState(() => _userScrolledUp = false);
                              }
                            }
                            return false;
                          },
                          child: RepaintBoundary(
                            child: ListView.builder(
                              controller: _scrollController,
                              addAutomaticKeepAlives: false,
                              physics: const BouncingScrollPhysics(
                                parent: AlwaysScrollableScrollPhysics(),
                              ),
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                            itemCount: _messages.length + (_isGenerating ? 1 : 0),
                            itemBuilder: (context, index) {
                              if (index == _messages.length) {
                                return ValueListenableBuilder<String>(
                                  valueListenable: _streamingNotifier,
                                  builder: (context, liveText, _) {
                                    return _buildAssistantBubble(
                                      theme,
                                      emerald,
                                      liveText.isEmpty ? 'Thinking...' : liveText,
                                      isStreaming: true,
                                    );
                                  },
                                );
                              }
                              final msg = _messages[index];
                              final isLastModel =
                                  msg.role == 'model' && index == _messages.length - 1;
                              if (msg.role == 'user') {
                                return AnimatedMessageEntrance(
                                  key: ValueKey('msg_${msg.id}'),
                                  child: _buildUserBubble(theme, msg),
                                );
                              }
                              return AnimatedMessageEntrance(
                                key: ValueKey('msg_${msg.id}'),
                                child: _buildAssistantBubble(
                                  theme,
                                  emerald,
                                  msg.content,
                                  tokensPerSec: msg.tokensPerSec,
                                  showRegenerate: isLastModel && !_isGenerating,
                                ),
                              );
                            },
                          ),
                        ),
                        ),
                      ),
                      Positioned(
                        right: 16,
                        bottom: 12,
                        child: AnimatedScale(
                          scale: _userScrolledUp ? 1.0 : 0.0,
                          duration: const Duration(milliseconds: 180),
                          curve: Curves.easeOutBack,
                          child: FloatingActionButton.small(
                            onPressed: () {
                              setState(() => _userScrolledUp = false);
                              _scrollToBottom();
                            },
                            child: const Icon(Icons.arrow_downward_rounded),
                          ),
                        ),
                      ),
                    ],
                  ),
            ),
          ),

          // Composer
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 12, 8),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  AnimatedSize(
                    duration: const Duration(milliseconds: 220),
                    curve: Curves.easeOutCubic,
                    child: _attachedFileName != null
                        ? Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: Align(
                              alignment: Alignment.centerLeft,
                              child: InputChip(
                                avatar: _attachedImagePath != null
                                    ? ClipRRect(
                                        borderRadius: BorderRadius.circular(4),
                                        child: Image.file(
                                          File(_attachedImagePath!),
                                          width: 24,
                                          height: 24,
                                          fit: BoxFit.cover,
                                        ),
                                      )
                                    : const Icon(Icons.description_outlined, size: 16),
                                label: Text(
                                  _attachedFileName!,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                onDeleted: () => setState(() {
                                  _attachedFileName = null;
                                  _attachedImagePath = null;
                                  _attachedExtractedText = null;
                                }),
                              ),
                            ),
                          )
                        : const SizedBox.shrink(),
                  ),
                  AnimatedGradientGlassBox(
                    borderRadius: 26,
                    padding: const EdgeInsets.fromLTRB(6, 4, 6, 4),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        IconButton(
                          onPressed: _isExtractingAttachment ? null : _showAttachmentOptions,
                          icon: _isExtractingAttachment
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(strokeWidth: 2),
                                )
                              : const Icon(Icons.add_rounded, size: 24),
                          tooltip: 'Add photo or file',
                          constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
                          padding: EdgeInsets.zero,
                        ),
                        const SizedBox(width: 4),
                        Expanded(
                          child: TextField(
                            controller: _inputController,
                            minLines: 1,
                            maxLines: 5,
                            textInputAction: TextInputAction.newline,
                            decoration: const InputDecoration(
                              hintText: 'Ask anything...',
                              border: InputBorder.none,
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        if (!_isGenerating) ...[
                          Container(
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: const Color(0xFF151824),
                              border: Border.all(
                                color: AppGradients.cyan.withValues(alpha: 0.45),
                              ),
                            ),
                            child: IconButton(
                              tooltip: 'Voice Mode',
                              onPressed: _openVoiceMode,
                              icon: const Icon(
                                Icons.graphic_eq_rounded,
                                size: 20,
                                color: Color(0xFF00D2FF),
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                        ],
                        AnimatedSwitcher(
                          duration: const Duration(milliseconds: 200),
                          transitionBuilder: (child, anim) =>
                              ScaleTransition(scale: anim, child: child),
                          child: _isGenerating
                              ? IconButton(
                                  key: const ValueKey('stop_btn'),
                                  onPressed: _stopGeneration,
                                  style: IconButton.styleFrom(
                                    backgroundColor: Colors.white,
                                    foregroundColor: Colors.black,
                                  ),
                                  icon: const Icon(Icons.stop_rounded, size: 20),
                                )
                              : Container(
                                  key: const ValueKey('send_btn'),
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    gradient: AppGradients.primaryGradient,
                                    boxShadow: [
                                      BoxShadow(
                                        color: AppGradients.cyan.withValues(alpha: 0.35),
                                        blurRadius: 10,
                                      ),
                                    ],
                                  ),
                                  child: IconButton(
                                    onPressed: () => _sendMessage(),
                                    icon: const Icon(
                                      Icons.arrow_upward_rounded,
                                      size: 20,
                                      color: Colors.white,
                                    ),
                                  ),
                                ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
      ),
      Positioned.fill(
        child: IgnorePointer(
          ignoring: !_isAppLocked,
          child: AnimatedSwitcher(
            duration: const Duration(milliseconds: 340),
            switchInCurve: Curves.easeOutCubic,
            switchOutCurve: Curves.easeInCubic,
            transitionBuilder: (child, anim) => FadeTransition(
              opacity: anim,
              child: ScaleTransition(
                scale: Tween<double>(begin: 1.06, end: 1.0).animate(anim),
                child: child,
              ),
            ),
            child: _isAppLocked
                ? KeyedSubtree(
                    key: const ValueKey('lock_overlay'),
                    child: _buildLockOverlay(theme),
                  )
                : const SizedBox.shrink(key: ValueKey('unlocked')),
          ),
        ),
      ),
        ],
      ),
    );
  }

  Widget _buildLockOverlay(ThemeData theme) {
    return GlassBox(
      borderRadius: 0,
      blur: 28,
        opacity: 0.10,
        borderColor: Colors.transparent,
        gradient: LinearGradient(
          colors: [
            const Color(0xEE05060B),
            const Color(0xDD0A0D18),
          ],
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
        ),
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(28),
            child: GlassCard(
              borderRadius: 24,
              padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 32),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: AppGradients.primaryGradient,
                      boxShadow: [
                        BoxShadow(
                          color: AppGradients.cyan.withValues(alpha: 0.4),
                          blurRadius: 20,
                        ),
                      ],
                    ),
                    child: const Icon(
                      Icons.lock_outline_rounded,
                      color: Colors.white,
                      size: 30,
                    ),
                  ),
                  const SizedBox(height: 18),
                  Text(
                    'Orion AI Locked',
                    style: theme.textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Verify with fingerprint, face, or mobile PIN',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: Colors.white60,
                    ),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 24),
                  Container(
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(14),
                      gradient: AppGradients.primaryGradient,
                    ),
                    child: FilledButton.icon(
                      onPressed: _promptAppUnlock,
                      style: FilledButton.styleFrom(
                        backgroundColor: Colors.transparent,
                        shadowColor: Colors.transparent,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 24,
                          vertical: 12,
                        ),
                      ),
                      icon: const Icon(Icons.fingerprint_rounded, color: Colors.white),
                      label: const Text(
                        'Unlock',
                        style: TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
  }

  Future<void> _shareCurrentChatLink() async {
    if (_messages.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Start a chat first before sharing a link.')),
      );
      return;
    }

    final currentConv = _conversations.cast<Conversation?>().firstWhere(
          (c) => c?.id == _currentConversationId,
          orElse: () => null,
        );
    final title = currentConv?.title ?? 'GemmaChat Conversation';

    String? generatedUrl;
    String? errorText;
    bool isLoading = true;
    bool started = false;

    await showSpringDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          if (!started) {
            started = true;
            ChatShareService.publishChatLink(
              title: title,
              messages: _messages,
            ).then((url) {
              if (ctx.mounted) {
                setDialogState(() {
                  generatedUrl = url;
                  isLoading = false;
                });
              }
            }).catchError((e) {
              if (ctx.mounted) {
                setDialogState(() {
                  errorText = e.toString().replaceFirst('Exception: ', '');
                  isLoading = false;
                });
              }
            });
          }

          return Dialog(
            backgroundColor: Colors.transparent,
            insetPadding: const EdgeInsets.symmetric(horizontal: 22),
            child: GlassBox(
              borderRadius: 26,
              blur: 28,
              borderGradient: const LinearGradient(
                colors: [
                  Color(0xBB00D2FF),
                  Color(0x886366F1),
                  Color(0xBBA855F7),
                ],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              gradient: LinearGradient(
                colors: [
                  const Color(0xFF0E1322).withValues(alpha: 0.88),
                  const Color(0xFF080A14).withValues(alpha: 0.92),
                ],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              padding: const EdgeInsets.all(22),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          gradient: AppGradients.primaryGradient,
                          boxShadow: [
                            BoxShadow(
                              color: AppGradients.cyan.withValues(alpha: 0.4),
                              blurRadius: 14,
                            ),
                          ],
                        ),
                        child: const Icon(Icons.link_rounded, color: Colors.white, size: 20),
                      ),
                      const SizedBox(width: 12),
                      const Expanded(
                        child: Text(
                          'Share Live Chat',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.bold,
                            color: Colors.white,
                          ),
                        ),
                      ),
                      IconButton(
                        onPressed: () => Navigator.pop(ctx),
                        icon: const Icon(Icons.close_rounded, color: Colors.white60),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),
                  if (isLoading) ...[
                    const SizedBox(height: 10),
                    const CircularProgressIndicator(color: AppGradients.cyan),
                    const SizedBox(height: 16),
                    const Text(
                      'Creating live shareable link...',
                      style: TextStyle(fontSize: 13.5, color: Colors.white70),
                    ),
                    const SizedBox(height: 10),
                  ] else if (errorText != null) ...[
                    Text(
                      errorText!,
                      style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 13),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 14),
                    TextButton(
                      onPressed: () => Navigator.pop(ctx),
                      child: const Text('Close'),
                    ),
                  ] else if (generatedUrl != null) ...[
                    const Align(
                      alignment: Alignment.centerLeft,
                      child: Text(
                        'Anyone with this link can read the full chat live:',
                        style: TextStyle(fontSize: 13, color: Colors.white70),
                      ),
                    ),
                    const SizedBox(height: 12),
                    GlassCard(
                      borderRadius: 14,
                      borderColor: AppGradients.cyan.withValues(alpha: 0.35),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      child: Row(
                        children: [
                          Expanded(
                            child: SelectableText(
                              generatedUrl!,
                              style: const TextStyle(
                                color: AppGradients.cyan,
                                fontSize: 13.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 18),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: () {
                              Clipboard.setData(ClipboardData(text: generatedUrl!));
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(content: Text('Link copied!')),
                              );
                            },
                            style: OutlinedButton.styleFrom(
                              side: BorderSide(color: Colors.white.withValues(alpha: 0.2)),
                              padding: const EdgeInsets.symmetric(vertical: 12),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                            ),
                            icon: const Icon(Icons.copy_rounded, size: 17),
                            label: const Text('Copy'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Container(
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(14),
                              gradient: AppGradients.primaryGradient,
                            ),
                            child: FilledButton.icon(
                              onPressed: () {
                                Navigator.pop(ctx);
                                _gemmaService.shareText(generatedUrl!, subject: title);
                              },
                              style: FilledButton.styleFrom(
                                backgroundColor: Colors.transparent,
                                shadowColor: Colors.transparent,
                                padding: const EdgeInsets.symmetric(vertical: 12),
                              ),
                              icon: const Icon(Icons.share_rounded, size: 17, color: Colors.white),
                              label: const Text('Share', style: TextStyle(color: Colors.white)),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  void _showAttachmentOptions() {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF0C0F1A),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (sheetCtx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 12, 18, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 38,
                height: 4,
                margin: const EdgeInsets.only(bottom: 16),
                decoration: BoxDecoration(
                  color: Colors.white24,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              Row(
                children: [
                  Expanded(
                    child: InkWell(
                      onTap: () {
                        Navigator.pop(sheetCtx);
                        _captureFromCamera();
                      },
                      borderRadius: BorderRadius.circular(16),
                      child: GlassCard(
                        borderRadius: 16,
                        padding: const EdgeInsets.symmetric(vertical: 18),
                        child: const Column(
                          children: [
                            Icon(Icons.camera_alt_rounded, color: AppGradients.cyan, size: 26),
                            SizedBox(height: 8),
                            Text('Camera', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: InkWell(
                      onTap: () {
                        Navigator.pop(sheetCtx);
                        _pickAttachment();
                      },
                      borderRadius: BorderRadius.circular(16),
                      child: GlassCard(
                        borderRadius: 16,
                        padding: const EdgeInsets.symmetric(vertical: 18),
                        child: const Column(
                          children: [
                            Icon(Icons.attach_file_rounded, color: AppGradients.violet, size: 26),
                            SizedBox(height: 8),
                            Text('File / Image', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: InkWell(
                      onTap: () {
                        Navigator.pop(sheetCtx);
                        _shareCurrentChatLink();
                      },
                      borderRadius: BorderRadius.circular(16),
                      child: GlassCard(
                        borderRadius: 16,
                        padding: const EdgeInsets.symmetric(vertical: 18),
                        child: const Column(
                          children: [
                            Icon(Icons.share_rounded, color: Color(0xFF10A37F), size: 26),
                            SizedBox(height: 8),
                            Text('Share Link', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildEmptyState(ThemeData theme, Color emerald) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const FloatingOrionOrb(),
            const SizedBox(height: 16),
            ShaderMask(
              shaderCallback: (bounds) =>
                  AppGradients.primaryGradient.createShader(bounds),
              child: const Text(
                'ORION AI',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 4.0,
                  color: Colors.white,
                ),
              ),
            ),
            const SizedBox(height: 8),
            AnimatedSwitcher(
              duration: const Duration(milliseconds: 280),
              child: Text(
                _welcomeMessage,
                key: ValueKey(_welcomeMessage),
                style: theme.textTheme.headlineSmall?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
                textAlign: TextAlign.center,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildUserBubble(ThemeData theme, ChatMessage msg) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Align(
        alignment: Alignment.centerRight,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Container(
              constraints: const BoxConstraints(maxWidth: 310),
              child: GlassCard(
                borderRadius: 18,
                borderColor: AppGradients.cyan.withValues(alpha: 0.30),
                gradient: LinearGradient(
                  colors: [
                    AppGradients.cyan.withValues(alpha: 0.18),
                    AppGradients.indigo.withValues(alpha: 0.15),
                  ],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                child: SelectableText(
                  msg.content,
                  style: theme.textTheme.bodyLarge,
                ),
              ),
            ),
            const SizedBox(height: 2),
            InkWell(
              onTap: _isGenerating ? null : () => _editAndResendMessage(msg),
              borderRadius: BorderRadius.circular(8),
              child: const Padding(
                padding: EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.edit_outlined, size: 13, color: Colors.white38),
                    SizedBox(width: 3),
                    Text(
                      'Edit',
                      style: TextStyle(fontSize: 11, color: Colors.white38),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _exportMessage(String content, String format) async {
    try {
      final firstHeading = content
          .split('\n')
          .map((l) => l.trim())
          .firstWhere(
            (l) => l.isNotEmpty,
            orElse: () => 'GemmaChat_Document',
          )
          .replaceAll(RegExp(r'^[#*>\s]+'), '')
          .replaceAll('**', '');
      final title = firstHeading.length > 40
          ? firstHeading.substring(0, 40)
          : firstHeading;

      final path = await _gemmaService.exportDocument(
        format: format,
        title: title,
        content: content,
      );
      if (!mounted) return;
      final fileName = File(path).uri.pathSegments.last;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Saved $fileName'),
          duration: const Duration(seconds: 5),
          action: SnackBarAction(
            label: 'Open',
            onPressed: () => _gemmaService.openExportedFile(path, format),
          ),
        ),
      );
    } catch (e) {
      if (_voiceReplyCompleter != null && !_voiceReplyCompleter!.isCompleted) {
        _voiceReplyCompleter!.complete(null);
        _voiceReplyCompleter = null;
      }
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Export failed: $e')),
      );
    }
  }

  Widget _buildAssistantBubble(
    ThemeData theme,
    Color emerald,
    String content, {
    double? tokensPerSec,
    bool showRegenerate = false,
    bool isStreaming = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          PulsingGemmaAvatar(isAnimating: isStreaming, size: 30),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (isStreaming && content == 'Thinking...')
                  const AnimatedThinkingDots()
                else
                  MarkdownView(
                    text: content,
                    onAskGemmaFromCanvas: (instruction, code) {
                      _sendMessage('$instruction:\n```\n$code\n```');
                    },
                  ),
                if (!isStreaming) ...[
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      IconButton(
                        onPressed: () {
                          Clipboard.setData(ClipboardData(text: content));
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text('Copied to clipboard'),
                              duration: Duration(seconds: 1),
                            ),
                          );
                        },
                        icon: Icon(
                          Icons.copy_rounded,
                          size: 16,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                        constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                        padding: EdgeInsets.zero,
                      ),
                      if (showRegenerate)
                        IconButton(
                          onPressed: _regenerateLast,
                          icon: Icon(
                            Icons.refresh_rounded,
                            size: 17,
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                          constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                          padding: EdgeInsets.zero,
                        ),
                      if (tokensPerSec != null)
                        Text(
                          '${tokensPerSec.toStringAsFixed(1)} tok/s',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

