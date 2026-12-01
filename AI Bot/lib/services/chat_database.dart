import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import '../models/chat_models.dart';

class ChatDatabase {
  static final ChatDatabase instance = ChatDatabase._();
  ChatDatabase._();

  Database? _db;

  Future<Database> get database async {
    if (_db != null) return _db!;
    final dbPath = await getDatabasesPath();
    final fullPath = p.join(dbPath, 'gemma_chat.db');
    _db = await openDatabase(
      fullPath,
      version: 4,
      onConfigure: (db) async {
        await db.execute('PRAGMA foreign_keys = ON');
      },
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE conversations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            system_prompt TEXT NOT NULL,
            chat_memory TEXT NOT NULL DEFAULT '',
            is_archived INTEGER NOT NULL DEFAULT 0,
            is_locked INTEGER NOT NULL DEFAULT 0,
            project_id INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
          )
        ''');
        await db.execute('''
          CREATE TABLE messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversation_id INTEGER NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            timestamp INTEGER NOT NULL,
            tokens_per_sec REAL,
            FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
          )
        ''');
        await db.execute(
          'CREATE INDEX idx_messages_conv ON messages(conversation_id, timestamp, id)',
        );
        await db.execute('''
          CREATE TABLE user_memories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            fact TEXT NOT NULL UNIQUE,
            created_at INTEGER NOT NULL
          )
        ''');
      },
      onUpgrade: (db, oldVersion, newVersion) async {
        if (oldVersion < 2) {
          await db.execute(
            "ALTER TABLE conversations ADD COLUMN chat_memory TEXT NOT NULL DEFAULT ''",
          );
          await db.execute('''
            CREATE TABLE IF NOT EXISTS user_memories (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              fact TEXT NOT NULL UNIQUE,
              created_at INTEGER NOT NULL
            )
          ''');
        }
        if (oldVersion < 3) {
          await db.execute(
            'ALTER TABLE conversations ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0',
          );
          await db.execute(
            'ALTER TABLE conversations ADD COLUMN is_locked INTEGER NOT NULL DEFAULT 0',
          );
        }
        if (oldVersion < 4) {
          await db.execute('''
            CREATE TABLE IF NOT EXISTS projects (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              updated_at INTEGER NOT NULL
            )
          ''');
          await db.execute(
            'ALTER TABLE conversations ADD COLUMN project_id INTEGER',
          );
        }
      },
    );
    return _db!;
  }

  Future<List<Conversation>> getConversations({
    String query = '',
    bool archivedOnly = false,
    bool standaloneOnly = true,
  }) async {
    final db = await database;
    final trimmed = query.trim();
    final archVal = archivedOnly ? 1 : 0;
    final projClause = standaloneOnly && !archivedOnly ? 'AND project_id IS NULL' : '';
    final rows = trimmed.isEmpty
        ? await db.query(
            'conversations',
            where: 'is_archived = ? $projClause',
            whereArgs: [archVal],
            orderBy: 'updated_at DESC',
          )
        : await db.query(
            'conversations',
            where: 'is_archived = ? $projClause AND title LIKE ?',
            whereArgs: [archVal, '%$trimmed%'],
            orderBy: 'updated_at DESC',
          );
    return rows.map(Conversation.fromMap).toList();
  }

  Future<List<Project>> getProjects() async {
    final db = await database;
    final rows = await db.query('projects', orderBy: 'updated_at DESC');
    return rows.map(Project.fromMap).toList();
  }

  Future<int> createProject(String name) async {
    final db = await database;
    final now = DateTime.now().millisecondsSinceEpoch;
    return db.insert('projects', {
      'name': name.trim().isEmpty ? 'New Project' : name.trim(),
      'created_at': now,
      'updated_at': now,
    });
  }

  Future<void> renameProject(int id, String name) async {
    final db = await database;
    await db.update(
      'projects',
      {
        'name': name.trim().isEmpty ? 'Untitled Project' : name.trim(),
        'updated_at': DateTime.now().millisecondsSinceEpoch,
      },
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<void> deleteProject(int id) async {
    final db = await database;
    await db.delete('projects', where: 'id = ?', whereArgs: [id]);
  }

  Future<List<Conversation>> getProjectConversations(int projectId) async {
    final db = await database;
    final rows = await db.query(
      'conversations',
      where: 'project_id = ? AND is_archived = 0',
      whereArgs: [projectId],
      orderBy: 'updated_at DESC',
    );
    return rows.map(Conversation.fromMap).toList();
  }

  /// Collects shared conversation data across all other chats in the same Project
  /// so every chat in a Project shares full context with all sibling chats.
  Future<String> getProjectSharedContext(
    int projectId, {
    int? excludeConversationId,
  }) async {
    final db = await database;
    final projRows = await db.query(
      'projects',
      where: 'id = ?',
      whereArgs: [projectId],
      limit: 1,
    );
    if (projRows.isEmpty) return '';
    final projectName = projRows.first['name'] as String;

    final convs = await getProjectConversations(projectId);
    final siblingConvs = convs
        .where((c) => c.id != excludeConversationId)
        .take(6)
        .toList();
    if (siblingConvs.isEmpty) return '';

    final buf = StringBuffer(
      '[Shared Project Workspace: "$projectName" — Full context from other chats in this project]:\n',
    );
    var totalChars = 0;
    const maxChars = 6000;

    for (final conv in siblingConvs) {
      final msgs = await getMessages(conv.id);
      if (msgs.isEmpty && conv.chatMemory.trim().isEmpty) continue;

      final section = StringBuffer('\n--- Chat: "${conv.title}" ---\n');
      if (conv.chatMemory.trim().isNotEmpty) {
        section.writeln('Notes: ${conv.chatMemory.trim()}');
      }
      for (final m in msgs) {
        final snippet = m.content.length > 450
            ? '${m.content.substring(0, 450)}...'
            : m.content;
        section.writeln('${m.role == 'user' ? 'User' : 'Assistant'}: $snippet');
      }

      final text = section.toString();
      if (totalChars + text.length > maxChars) break;
      buf.write(text);
      totalChars += text.length;
    }

    return totalChars > 0 ? buf.toString() : '';
  }

  Future<void> setArchived(int id, bool archived) async {
    final db = await database;
    await db.update(
      'conversations',
      {'is_archived': archived ? 1 : 0},
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<void> setChatLocked(int id, bool locked) async {
    final db = await database;
    await db.update(
      'conversations',
      {'is_locked': locked ? 1 : 0},
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<Conversation?> getConversation(int id) async {
    final db = await database;
    final rows = await db.query(
      'conversations',
      where: 'id = ?',
      whereArgs: [id],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return Conversation.fromMap(rows.first);
  }

  Future<int> createConversation(
    String firstPrompt,
    String systemPrompt, {
    int? projectId,
  }) async {
    final db = await database;
    final now = DateTime.now().millisecondsSinceEpoch;
    final cleaned = firstPrompt.trim().replaceAll(RegExp(r'\s+'), ' ');
    final title = cleaned.length <= 42 ? cleaned : '${cleaned.substring(0, 39)}...';
    final id = await db.insert('conversations', {
      'title': title.isEmpty ? 'New Chat' : title,
      'system_prompt': systemPrompt,
      'project_id': projectId,
      'created_at': now,
      'updated_at': now,
    });
    if (projectId != null) {
      await db.update(
        'projects',
        {'updated_at': now},
        where: 'id = ?',
        whereArgs: [projectId],
      );
    }
    return id;
  }

  Future<void> renameConversation(int id, String newTitle) async {
    final db = await database;
    final title = newTitle.trim().isEmpty ? 'Untitled Chat' : newTitle.trim();
    await db.update(
      'conversations',
      {
        'title': title,
        'updated_at': DateTime.now().millisecondsSinceEpoch,
      },
      where: 'id = ?',
      whereArgs: [id],
    );
  }

  Future<void> deleteConversation(int id) async {
    final db = await database;
    await db.delete('conversations', where: 'id = ?', whereArgs: [id]);
  }

  Future<void> deleteAllConversations() async {
    final db = await database;
    await db.delete('conversations');
  }

  Future<List<ChatMessage>> getMessages(int conversationId) async {
    final db = await database;
    final rows = await db.query(
      'messages',
      where: 'conversation_id = ?',
      whereArgs: [conversationId],
      orderBy: 'timestamp ASC, id ASC',
    );
    return rows.map(ChatMessage.fromMap).toList();
  }

  Future<int> addMessage({
    required int conversationId,
    required String role,
    required String content,
    double? tokensPerSec,
  }) async {
    final db = await database;
    final now = DateTime.now().millisecondsSinceEpoch;
    final msgId = await db.insert('messages', {
      'conversation_id': conversationId,
      'role': role,
      'content': content,
      'timestamp': now,
      'tokens_per_sec': tokensPerSec,
    });
    await db.update(
      'conversations',
      {'updated_at': now},
      where: 'id = ?',
      whereArgs: [conversationId],
    );
    return msgId;
  }

  Future<void> deleteMessagesFrom(int conversationId, int fromMessageId) async {
    final db = await database;
    await db.delete(
      'messages',
      where: 'conversation_id = ? AND id >= ?',
      whereArgs: [conversationId, fromMessageId],
    );
  }

  Future<void> updateChatMemory(int conversationId, String memory) async {
    final db = await database;
    await db.update(
      'conversations',
      {'chat_memory': memory.trim()},
      where: 'id = ?',
      whereArgs: [conversationId],
    );
  }

  Future<List<UserMemory>> getUserMemories() async {
    final db = await database;
    final rows = await db.query('user_memories', orderBy: 'created_at DESC');
    return rows.map(UserMemory.fromMap).toList();
  }

  Future<void> addUserMemory(String fact) async {
    final cleaned = fact.trim();
    if (cleaned.isEmpty) return;
    final db = await database;
    await db.insert(
      'user_memories',
      {
        'fact': cleaned,
        'created_at': DateTime.now().millisecondsSinceEpoch,
      },
      conflictAlgorithm: ConflictAlgorithm.ignore,
    );
  }

  Future<void> deleteUserMemory(int id) async {
    final db = await database;
    await db.delete('user_memories', where: 'id = ?', whereArgs: [id]);
  }

  Future<void> clearUserMemories() async {
    final db = await database;
    await db.delete('user_memories');
  }
}

