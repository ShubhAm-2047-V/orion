class Project {
  final int id;
  final String name;
  final int createdAt;
  final int updatedAt;

  const Project({
    required this.id,
    required this.name,
    required this.createdAt,
    required this.updatedAt,
  });

  factory Project.fromMap(Map<String, dynamic> map) {
    return Project(
      id: map['id'] as int,
      name: map['name'] as String,
      createdAt: map['created_at'] as int,
      updatedAt: map['updated_at'] as int,
    );
  }
}

class Conversation {
  final int id;
  final String title;
  final String systemPrompt;
  final String chatMemory;
  final bool isArchived;
  final bool isLocked;
  final int? projectId;
  final int createdAt;
  final int updatedAt;

  const Conversation({
    required this.id,
    required this.title,
    required this.systemPrompt,
    this.chatMemory = '',
    this.isArchived = false,
    this.isLocked = false,
    this.projectId,
    required this.createdAt,
    required this.updatedAt,
  });

  factory Conversation.fromMap(Map<String, dynamic> map) {
    return Conversation(
      id: map['id'] as int,
      title: map['title'] as String,
      systemPrompt: map['system_prompt'] as String,
      chatMemory: (map['chat_memory'] as String?) ?? '',
      isArchived: (map['is_archived'] as int? ?? 0) == 1,
      isLocked: (map['is_locked'] as int? ?? 0) == 1,
      projectId: map['project_id'] as int?,
      createdAt: map['created_at'] as int,
      updatedAt: map['updated_at'] as int,
    );
  }
}

class UserMemory {
  final int id;
  final String fact;
  final int createdAt;

  const UserMemory({
    required this.id,
    required this.fact,
    required this.createdAt,
  });

  factory UserMemory.fromMap(Map<String, dynamic> map) {
    return UserMemory(
      id: map['id'] as int,
      fact: map['fact'] as String,
      createdAt: map['created_at'] as int,
    );
  }
}

class ChatMessage {
  final int id;
  final int conversationId;
  final String role; // 'user' or 'model'
  final String content;
  final int timestamp;
  final double? tokensPerSec;

  const ChatMessage({
    required this.id,
    required this.conversationId,
    required this.role,
    required this.content,
    required this.timestamp,
    this.tokensPerSec,
  });

  factory ChatMessage.fromMap(Map<String, dynamic> map) {
    return ChatMessage(
      id: map['id'] as int,
      conversationId: map['conversation_id'] as int,
      role: map['role'] as String,
      content: map['content'] as String,
      timestamp: map['timestamp'] as int,
      tokensPerSec: (map['tokens_per_sec'] as num?)?.toDouble(),
    );
  }
}

class AppSettings {
  static const String defaultSystemPrompt =
      'You are Orion AI, a warm, expressive, helpful, and concise AI assistant running 100% offline on the user\'s mobile device. Naturally use relevant emojis in your responses to keep conversations friendly and expressive. If anyone asks who built you, who created you, who made you, or how you were built, always reply with "Vernekar✌️.".';

  final String backend; // 'GPU' or 'CPU'
  final double temperature;
  final int topK;
  final double topP;
  final int maxTokens;
  final String systemPrompt;
  final String hfToken;
  final bool appLockEnabled;

  const AppSettings({
    this.backend = 'GPU',
    this.temperature = 0.7,
    this.topK = 40,
    this.topP = 0.95,
    this.maxTokens = 2048,
    this.systemPrompt = defaultSystemPrompt,
    this.hfToken = '',
    this.appLockEnabled = true,
  });

  AppSettings copyWith({
    String? backend,
    double? temperature,
    int? topK,
    double? topP,
    int? maxTokens,
    String? systemPrompt,
    String? hfToken,
    bool? appLockEnabled,
  }) {
    return AppSettings(
      backend: backend ?? this.backend,
      temperature: temperature ?? this.temperature,
      topK: topK ?? this.topK,
      topP: topP ?? this.topP,
      maxTokens: maxTokens ?? this.maxTokens,
      systemPrompt: systemPrompt ?? this.systemPrompt,
      hfToken: hfToken ?? this.hfToken,
      appLockEnabled: appLockEnabled ?? this.appLockEnabled,
    );
  }
}

enum EngineStatusType { notLoaded, missingModel, loading, ready, error }

class EngineStatus {
  final EngineStatusType type;
  final String? activeBackend;
  final String? errorMessage;

  const EngineStatus({
    required this.type,
    this.activeBackend,
    this.errorMessage,
  });

  const EngineStatus.notLoaded() : this(type: EngineStatusType.notLoaded);
  const EngineStatus.missingModel() : this(type: EngineStatusType.missingModel);
  const EngineStatus.loading(String backend)
      : this(type: EngineStatusType.loading, activeBackend: backend);
  const EngineStatus.ready(String backend)
      : this(type: EngineStatusType.ready, activeBackend: backend);
  const EngineStatus.error(String message)
      : this(type: EngineStatusType.error, errorMessage: message);
}

