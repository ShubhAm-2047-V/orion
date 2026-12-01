import 'package:flutter/material.dart';
import '../models/chat_models.dart';
import 'glass_widgets.dart';

class ChatDrawer extends StatefulWidget {
  final List<Conversation> conversations;
  final List<Project> projects;
  final Map<int, List<Conversation>> projectConversations;
  final int? currentConversationId;
  final String searchQuery;
  final EngineStatus engineStatus;
  final ValueChanged<String> onSearchChanged;
  final VoidCallback onNewChat;
  final ValueChanged<Conversation> onSelectConversation;
  final void Function(int id, String newTitle) onRenameConversation;
  final void Function(int id, bool archived) onArchiveConversation;
  final void Function(int id, bool locked) onLockConversation;
  final ValueChanged<int> onDeleteConversation;
  final ValueChanged<String> onCreateProject;
  final void Function(int projectId, String newName) onRenameProject;
  final ValueChanged<int> onDeleteProject;
  final ValueChanged<Project> onNewChatInProject;
  final VoidCallback onOpenSettings;

  const ChatDrawer({
    super.key,
    required this.conversations,
    required this.projects,
    required this.projectConversations,
    required this.currentConversationId,
    required this.searchQuery,
    required this.engineStatus,
    required this.onSearchChanged,
    required this.onNewChat,
    required this.onSelectConversation,
    required this.onRenameConversation,
    required this.onArchiveConversation,
    required this.onLockConversation,
    required this.onDeleteConversation,
    required this.onCreateProject,
    required this.onRenameProject,
    required this.onDeleteProject,
    required this.onNewChatInProject,
    required this.onOpenSettings,
  });

  @override
  State<ChatDrawer> createState() => _ChatDrawerState();
}

class _ChatDrawerState extends State<ChatDrawer> {
  bool _showProjectsTab = false;
  final Set<int> _expandedProjects = {};

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final grouped = _groupConversations(widget.conversations);

    return Drawer(
      width: 306,
      backgroundColor: const Color(0xEC070911),
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Column(
            children: [
              // New Chat / New Project button
              InkWell(
                onTap: () {
                  if (_showProjectsTab) {
                    _showCreateProjectDialog(context);
                  } else {
                    widget.onNewChat();
                  }
                },
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  decoration: BoxDecoration(
                    gradient: AppGradients.primaryGradient,
                    borderRadius: BorderRadius.circular(14),
                    boxShadow: [
                      BoxShadow(
                        color: AppGradients.cyan.withValues(alpha: 0.25),
                        blurRadius: 14,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Row(
                    children: [
                      Icon(
                        _showProjectsTab ? Icons.create_new_folder_outlined : Icons.add_rounded,
                        color: Colors.white,
                      ),
                      const SizedBox(width: 10),
                      Text(
                        _showProjectsTab ? 'New Project' : 'New Chat',
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                          color: Colors.white,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 10),

              // Chats | Projects segmented glass tabs
              GlassCard(
                borderRadius: 12,
                padding: const EdgeInsets.all(3),
                child: Row(
                  children: [
                    _tabPill(
                      label: 'Chats',
                      icon: Icons.chat_bubble_outline_rounded,
                      selected: !_showProjectsTab,
                      onTap: () => setState(() => _showProjectsTab = false),
                    ),
                    _tabPill(
                      label: 'Projects',
                      icon: Icons.folder_copy_outlined,
                      selected: _showProjectsTab,
                      onTap: () => setState(() => _showProjectsTab = true),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),

              if (!_showProjectsTab) ...[
                // Search bar
                TextField(
                  onChanged: widget.onSearchChanged,
                  decoration: InputDecoration(
                    hintText: 'Search history...',
                    prefixIcon: const Icon(Icons.search_rounded, size: 20),
                    isDense: true,
                    filled: true,
                    fillColor: Colors.white.withValues(alpha: 0.05),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: BorderSide(color: Colors.white.withValues(alpha: 0.12)),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: BorderSide(color: Colors.white.withValues(alpha: 0.12)),
                    ),
                  ),
                ),
                const SizedBox(height: 8),
              ],

              // Content list
              Expanded(
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 220),
                  switchInCurve: Curves.easeOutCubic,
                  switchOutCurve: Curves.easeInCubic,
                  child: _showProjectsTab
                      ? KeyedSubtree(
                          key: const ValueKey('projects_tab'),
                          child: _buildProjectsList(theme),
                        )
                      : KeyedSubtree(
                          key: const ValueKey('chats_tab'),
                          child: widget.conversations.isEmpty
                              ? Center(
                                  child: Text(
                                    widget.searchQuery.trim().isNotEmpty
                                        ? 'No matching chats'
                                        : 'No chat history yet',
                                    style: theme.textTheme.bodyMedium?.copyWith(
                                      color: theme.colorScheme.onSurfaceVariant,
                                    ),
                                  ),
                                )
                              : ListView.builder(
                                  itemCount: grouped.length,
                                  itemBuilder: (context, sectionIndex) {
                                    final section = grouped[sectionIndex];
                                    return Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Padding(
                                          padding: const EdgeInsets.fromLTRB(8, 10, 8, 4),
                                          child: Text(
                                            section.key,
                                            style: theme.textTheme.labelSmall?.copyWith(
                                              color: theme.colorScheme.onSurfaceVariant,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ),
                                        ...section.value.map(
                                          (conv) => _ConversationTile(
                                            conversation: conv,
                                            isSelected: conv.id == widget.currentConversationId,
                                            onTap: () => widget.onSelectConversation(conv),
                                            onOpenActions: () => _showChatActionsSheet(context, conv),
                                          ),
                                        ),
                                      ],
                                    );
                                  },
                                ),
                        ),
                ),
              ),

              const Divider(height: 16),

              // Footer: Model & Settings
              InkWell(
                onTap: widget.onOpenSettings,
                borderRadius: BorderRadius.circular(12),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                  child: Row(
                    children: [
                      Container(
                        width: 10,
                        height: 10,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: _statusColor(theme, widget.engineStatus.type),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Model & Settings',
                              style: theme.textTheme.bodyMedium?.copyWith(
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                            Text(
                              _statusLabel(widget.engineStatus),
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: theme.colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Icon(
                        Icons.settings_outlined,
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildProjectsList(ThemeData theme) {
    if (widget.projects.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Text(
            'Create a Project to group related chats — all chats inside a project share full conversation memory!',
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ),
      );
    }

    return ListView.builder(
      itemCount: widget.projects.length,
      itemBuilder: (context, idx) {
        final project = widget.projects[idx];
        final chats = widget.projectConversations[project.id] ?? const [];
        final isExpanded = _expandedProjects.contains(project.id);

        return Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: GlassCard(
            borderRadius: 14,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            child: Column(
              children: [
                InkWell(
                  onTap: () {
                    setState(() {
                      if (isExpanded) {
                        _expandedProjects.remove(project.id);
                      } else {
                        _expandedProjects.add(project.id);
                      }
                    });
                  },
                  child: Row(
                    children: [
                      const Icon(
                        Icons.folder_rounded,
                        color: AppGradients.cyan,
                        size: 20,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              project.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontWeight: FontWeight.w600,
                                fontSize: 14,
                              ),
                            ),
                            Text(
                              '${chats.length} chat(s) • Shared memory',
                              style: const TextStyle(
                                fontSize: 11,
                                color: Colors.white54,
                              ),
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        tooltip: 'New chat in project',
                        icon: const Icon(Icons.add_circle_outline_rounded, size: 19),
                        color: AppGradients.cyan,
                        constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
                        padding: EdgeInsets.zero,
                        onPressed: () => widget.onNewChatInProject(project),
                      ),
                      PopupMenuButton<String>(
                        icon: const Icon(Icons.more_vert_rounded, size: 18, color: Colors.white54),
                        onSelected: (val) {
                          if (val == 'rename') _showRenameProjectDialog(context, project);
                          if (val == 'delete') _confirmDeleteProjectDialog(context, project);
                        },
                        itemBuilder: (_) => [
                          const PopupMenuItem(value: 'rename', child: Text('Rename Project')),
                          PopupMenuItem(
                            value: 'delete',
                            child: Text(
                              'Delete Project',
                              style: TextStyle(color: theme.colorScheme.error),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                AnimatedSize(
                  duration: const Duration(milliseconds: 220),
                  curve: Curves.easeOutCubic,
                  child: isExpanded
                      ? Column(
                          children: [
                            const Divider(height: 10, color: Colors.white12),
                            if (chats.isEmpty)
                              Padding(
                                padding: const EdgeInsets.symmetric(vertical: 8),
                                child: TextButton.icon(
                                  onPressed: () => widget.onNewChatInProject(project),
                                  icon: const Icon(Icons.add_rounded, size: 16),
                                  label: const Text('Start first chat'),
                                ),
                              )
                            else
                              ...chats.map(
                                (conv) => _ConversationTile(
                                  conversation: conv,
                                  isSelected: conv.id == widget.currentConversationId,
                                  onTap: () => widget.onSelectConversation(conv),
                                  onOpenActions: () => _showChatActionsSheet(context, conv),
                                ),
                              ),
                          ],
                        )
                      : const SizedBox.shrink(),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _tabPill({
    required String label,
    required IconData icon,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(9),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(vertical: 7),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(9),
            gradient: selected ? AppGradients.primaryGradient : null,
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                icon,
                size: 14,
                color: selected ? Colors.white : Colors.white60,
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: selected ? Colors.white : Colors.white60,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _showCreateProjectDialog(BuildContext context) async {
    final controller = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Project'),
        content: TextField(
          controller: controller,
          autofocus: true,
          decoration: const InputDecoration(
            labelText: 'Project Name',
            hintText: 'e.g., College Notes, Startup App...',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, controller.text),
            child: const Text('Create'),
          ),
        ],
      ),
    );
    if (name != null && name.trim().isNotEmpty) {
      widget.onCreateProject(name.trim());
    }
  }

  Future<void> _showRenameProjectDialog(BuildContext context, Project project) async {
    final controller = TextEditingController(text: project.name);
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Rename Project'),
        content: TextField(
          controller: controller,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Project Name'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, controller.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (name != null && name.trim().isNotEmpty) {
      widget.onRenameProject(project.id, name.trim());
    }
  }

  Future<void> _confirmDeleteProjectDialog(BuildContext context, Project project) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Project?'),
        content: Text('Delete "${project.name}" and all chats inside it?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFFEF4444)),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed == true) {
      widget.onDeleteProject(project.id);
    }
  }

  void _showChatActionsSheet(BuildContext context, Conversation conv) {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF0C0F1A),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (sheetCtx) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(18, 12, 18, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 38,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: 14),
                  decoration: BoxDecoration(
                    color: Colors.white24,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
                Text(
                  conv.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 16),
                StaggeredSlideIn(
                  index: 0,
                  baseDelay: const Duration(milliseconds: 35),
                  child: _actionTile(
                    icon: Icons.edit_rounded,
                    iconColor: AppGradients.cyan,
                    title: 'Rename Chat',
                    subtitle: 'Give this conversation a custom name',
                    onTap: () {
                      Navigator.pop(sheetCtx);
                      _showRenameDialog(context, conv);
                    },
                  ),
                ),
                const SizedBox(height: 8),
                StaggeredSlideIn(
                  index: 1,
                  baseDelay: const Duration(milliseconds: 35),
                  child: _actionTile(
                    icon: conv.isArchived
                        ? Icons.unarchive_rounded
                        : Icons.archive_rounded,
                    iconColor: AppGradients.violet,
                    title: conv.isArchived ? 'Unarchive Chat' : 'Archive Chat',
                    subtitle: conv.isArchived
                        ? 'Move back to your main chat list'
                        : 'Hide from main list without deleting',
                    onTap: () {
                      Navigator.pop(sheetCtx);
                      widget.onArchiveConversation(conv.id, !conv.isArchived);
                    },
                  ),
                ),
                const SizedBox(height: 8),
                StaggeredSlideIn(
                  index: 2,
                  baseDelay: const Duration(milliseconds: 35),
                  child: _actionTile(
                    icon: conv.isLocked ? Icons.lock_open_rounded : Icons.lock_rounded,
                    iconColor: const Color(0xFFF59E0B),
                    title: conv.isLocked ? 'Unlock Chat' : 'Lock Chat',
                    subtitle: conv.isLocked
                        ? 'Remove fingerprint/PIN lock from this chat'
                        : 'Require fingerprint, face, or PIN to open',
                    onTap: () {
                      Navigator.pop(sheetCtx);
                      widget.onLockConversation(conv.id, !conv.isLocked);
                    },
                  ),
                ),
                const SizedBox(height: 8),
                StaggeredSlideIn(
                  index: 3,
                  baseDelay: const Duration(milliseconds: 35),
                  child: _actionTile(
                    icon: Icons.delete_rounded,
                    iconColor: const Color(0xFFEF4444),
                    title: 'Delete Chat',
                    subtitle: 'Permanently remove this conversation',
                    isDanger: true,
                    onTap: () {
                      Navigator.pop(sheetCtx);
                      _confirmDeleteDialog(context, conv);
                    },
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _actionTile({
    required IconData icon,
    required Color iconColor,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
    bool isDanger = false,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: GlassCard(
        borderRadius: 14,
        borderColor: isDanger
            ? const Color(0x55EF4444)
            : Colors.white.withValues(alpha: 0.12),
        gradient: isDanger
            ? LinearGradient(
                colors: [
                  const Color(0xFFEF4444).withValues(alpha: 0.16),
                  const Color(0xFFEF4444).withValues(alpha: 0.06),
                ],
              )
            : null,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        child: Row(
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: iconColor.withValues(alpha: 0.18),
              ),
              child: Icon(icon, color: iconColor, size: 18),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                      color: isDanger ? const Color(0xFFFCA5A5) : Colors.white,
                    ),
                  ),
                  Text(
                    subtitle,
                    style: const TextStyle(fontSize: 11.5, color: Colors.white60),
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right_rounded, color: Colors.white38, size: 20),
          ],
        ),
      ),
    );
  }

  Future<void> _confirmDeleteDialog(BuildContext context, Conversation conv) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Chat?'),
        content: Text('Delete "${conv.title}" permanently?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFFEF4444)),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed == true) {
      widget.onDeleteConversation(conv.id);
    }
  }

  Future<void> _showRenameDialog(BuildContext context, Conversation conv) async {
    final controller = TextEditingController(text: conv.title);
    final result = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Rename Chat'),
        content: TextField(
          controller: controller,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Title'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, controller.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (result != null && result.trim().isNotEmpty) {
      widget.onRenameConversation(conv.id, result.trim());
    }
  }

  Color _statusColor(ThemeData theme, EngineStatusType type) {
    switch (type) {
      case EngineStatusType.ready:
        return AppGradients.cyan;
      case EngineStatusType.loading:
        return const Color(0xFFF59E0B);
      case EngineStatusType.error:
      case EngineStatusType.missingModel:
        return theme.colorScheme.error;
      case EngineStatusType.notLoaded:
        return theme.colorScheme.onSurfaceVariant;
    }
  }

  String _statusLabel(EngineStatus status) {
    switch (status.type) {
      case EngineStatusType.ready:
        return 'Offline Ready • ${status.activeBackend ?? 'GPU'}';
      case EngineStatusType.loading:
        return 'Loading ${status.activeBackend ?? ''}...';
      case EngineStatusType.missingModel:
        return 'Model not installed';
      case EngineStatusType.error:
        return 'Engine error';
      case EngineStatusType.notLoaded:
        return 'Not loaded';
    }
  }

  List<MapEntry<String, List<Conversation>>> _groupConversations(
    List<Conversation> list,
  ) {
    final now = DateTime.now();
    final todayStart = DateTime(now.year, now.month, now.day).millisecondsSinceEpoch;
    final yesterdayStart = todayStart - const Duration(days: 1).inMilliseconds;
    final weekStart = todayStart - const Duration(days: 7).inMilliseconds;

    final today = <Conversation>[];
    final yesterday = <Conversation>[];
    final last7Days = <Conversation>[];
    final older = <Conversation>[];

    for (final c in list) {
      if (c.updatedAt >= todayStart) {
        today.add(c);
      } else if (c.updatedAt >= yesterdayStart) {
        yesterday.add(c);
      } else if (c.updatedAt >= weekStart) {
        last7Days.add(c);
      } else {
        older.add(c);
      }
    }

    return [
      if (today.isNotEmpty) MapEntry('Today', today),
      if (yesterday.isNotEmpty) MapEntry('Yesterday', yesterday),
      if (last7Days.isNotEmpty) MapEntry('Previous 7 Days', last7Days),
      if (older.isNotEmpty) MapEntry('Older', older),
    ];
  }
}

class _ConversationTile extends StatelessWidget {
  final Conversation conversation;
  final bool isSelected;
  final VoidCallback onTap;
  final VoidCallback onOpenActions;

  const _ConversationTile({
    required this.conversation,
    required this.isSelected,
    required this.onTap,
    required this.onOpenActions,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 2),
      decoration: BoxDecoration(
        color: isSelected
            ? Colors.white.withValues(alpha: 0.10)
            : Colors.transparent,
        borderRadius: BorderRadius.circular(12),
        border: isSelected
            ? Border.all(color: AppGradients.cyan.withValues(alpha: 0.35))
            : null,
      ),
      child: InkWell(
        onTap: onTap,
        onLongPress: onOpenActions,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(10, 7, 4, 7),
          child: Row(
            children: [
              Icon(
                conversation.isLocked
                    ? Icons.lock_outline_rounded
                    : Icons.chat_bubble_outline_rounded,
                size: 16,
                color: conversation.isLocked
                    ? const Color(0xFFF59E0B)
                    : theme.colorScheme.onSurfaceVariant,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  conversation.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyMedium,
                ),
              ),
              IconButton(
                onPressed: onOpenActions,
                icon: const Icon(Icons.more_horiz_rounded, size: 18),
                color: Colors.white54,
                constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                padding: EdgeInsets.zero,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
