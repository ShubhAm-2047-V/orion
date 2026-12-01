import 'package:flutter/material.dart';
import '../models/chat_models.dart';
import '../screens/app_lock_screen.dart';
import '../screens/remote_control_screen.dart';
import '../services/gemma_service.dart';
import 'glass_widgets.dart';

class ModelSetupSheet extends StatefulWidget {
  final AppSettings settings;
  final EngineStatus engineStatus;
  final int? modelFileSizeBytes;
  final bool isDownloading;
  final DownloadProgress? downloadProgress;
  final String? downloadError;
  final VoidCallback onPickModelFile;
  final VoidCallback onStartDownload;
  final VoidCallback onCancelDownload;
  final VoidCallback onDeleteModel;
  final ValueChanged<AppSettings> onUpdateSettings;
  final VoidCallback onClearAllHistory;
  final List<Conversation> archivedConversations;
  final ValueChanged<Conversation> onOpenArchivedChat;
  final ValueChanged<int> onUnarchiveChat;
  final ValueChanged<int> onDeleteArchivedChat;
  final int userMemoryCount;
  final VoidCallback onOpenMemory;

  const ModelSetupSheet({
    super.key,
    required this.settings,
    required this.engineStatus,
    required this.modelFileSizeBytes,
    required this.isDownloading,
    required this.downloadProgress,
    required this.downloadError,
    required this.onPickModelFile,
    required this.onStartDownload,
    required this.onCancelDownload,
    required this.onDeleteModel,
    required this.onUpdateSettings,
    required this.onClearAllHistory,
    required this.archivedConversations,
    required this.onOpenArchivedChat,
    required this.onUnarchiveChat,
    required this.onDeleteArchivedChat,
    required this.userMemoryCount,
    required this.onOpenMemory,
  });

  @override
  State<ModelSetupSheet> createState() => _ModelSetupSheetState();
}

class _ModelSetupSheetState extends State<ModelSetupSheet> {
  late double _temperature;
  late int _topK;
  late int _maxTokens;
  late TextEditingController _systemPromptCtrl;
  late TextEditingController _hfTokenCtrl;
  bool _confirmClear = false;
  bool _showAdvancedToken = false;

  @override
  void initState() {
    super.initState();
    _temperature = widget.settings.temperature;
    _topK = widget.settings.topK;
    _maxTokens = widget.settings.maxTokens;
    _systemPromptCtrl = TextEditingController(text: widget.settings.systemPrompt);
    _hfTokenCtrl = TextEditingController(text: widget.settings.hfToken);
  }

  @override
  void dispose() {
    _systemPromptCtrl.dispose();
    _hfTokenCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isReady = widget.engineStatus.type == EngineStatusType.ready;

    return GlassBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          surfaceTintColor: Colors.transparent,
          elevation: 0,
          leading: IconButton(
            icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20),
            onPressed: () => Navigator.pop(context),
          ),
          title: Row(
            children: [
              Container(
                width: 32,
                height: 32,
                decoration: const BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: AppGradients.primaryGradient,
                ),
                child: const Icon(Icons.tune_rounded, color: Colors.white, size: 16),
              ),
              const SizedBox(width: 10),
              Text(
                'Settings',
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.bold,
                ),
              ),
            ],
          ),
        ),
        body: ListView(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 36),
          children: [

              // SECTION 1: MODEL & STORAGE
              StaggeredSlideIn(
                index: 0,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _sectionHeader('OFFLINE AI MODEL', Icons.memory_rounded),
                    const SizedBox(height: 8),
                    GlassCard(
                borderRadius: 18,
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 10,
                          height: 10,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: isReady ? AppGradients.cyan : const Color(0xFFEF4444),
                            boxShadow: [
                              BoxShadow(
                                color: (isReady ? AppGradients.cyan : const Color(0xFFEF4444))
                                    .withValues(alpha: 0.7),
                                blurRadius: 8,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            _statusTitle(widget.engineStatus),
                            style: theme.textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      widget.modelFileSizeBytes != null
                          ? '${GemmaService.modelFilename} (${formatBytes(widget.modelFileSizeBytes!)})'
                          : 'Requires ${GemmaService.modelFilename} (~2.58 GB) stored locally.',
                      style: theme.textTheme.bodySmall?.copyWith(color: Colors.white60),
                    ),
                    if (widget.engineStatus.errorMessage != null) ...[
                      const SizedBox(height: 6),
                      Text(
                        widget.engineStatus.errorMessage!,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.error,
                        ),
                      ),
                    ],
                    if (widget.isDownloading && widget.downloadProgress != null) ...[
                      const SizedBox(height: 12),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(6),
                        child: LinearProgressIndicator(
                          value: widget.downloadProgress!.fraction,
                          minHeight: 6,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            '${formatBytes(widget.downloadProgress!.bytesRead)}'
                            '${widget.downloadProgress!.totalBytes > 0 ? ' / ${formatBytes(widget.downloadProgress!.totalBytes)}' : ''}',
                            style: theme.textTheme.labelSmall,
                          ),
                          TextButton(
                            onPressed: widget.onCancelDownload,
                            child: const Text('Cancel'),
                          ),
                        ],
                      ),
                    ],
                    if (widget.downloadError != null) ...[
                      const SizedBox(height: 8),
                      Text(
                        widget.downloadError!,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.error,
                        ),
                      ),
                    ],
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(
                          child: Container(
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(12),
                              gradient: widget.isDownloading
                                  ? null
                                  : AppGradients.primaryGradient,
                            ),
                            child: FilledButton.icon(
                              onPressed:
                                  widget.isDownloading ? null : widget.onStartDownload,
                              style: FilledButton.styleFrom(
                                backgroundColor: Colors.transparent,
                                shadowColor: Colors.transparent,
                              ),
                              icon: const Icon(Icons.cloud_download_outlined, size: 18, color: Colors.white),
                              label: const Text('Download', style: TextStyle(color: Colors.white)),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: widget.onPickModelFile,
                            style: OutlinedButton.styleFrom(
                              side: BorderSide(color: Colors.white.withValues(alpha: 0.2)),
                            ),
                            icon: const Icon(Icons.folder_open_outlined, size: 18),
                            label: const Text('Import'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        TextButton(
                          onPressed: () =>
                              setState(() => _showAdvancedToken = !_showAdvancedToken),
                          child: Text(
                            _showAdvancedToken ? 'Hide HF Token' : 'Hugging Face Token',
                            style: const TextStyle(fontSize: 12),
                          ),
                        ),
                        if (widget.modelFileSizeBytes != null)
                          TextButton(
                            onPressed: widget.onDeleteModel,
                            child: Text(
                              'Remove Model',
                              style: TextStyle(
                                fontSize: 12,
                                color: theme.colorScheme.error,
                              ),
                            ),
                          ),
                      ],
                    ),
                    AnimatedSize(
                      duration: const Duration(milliseconds: 220),
                      curve: Curves.easeOutCubic,
                      child: _showAdvancedToken
                          ? Padding(
                              padding: const EdgeInsets.only(top: 6),
                              child: TextField(
                                controller: _hfTokenCtrl,
                                decoration: InputDecoration(
                                  labelText: 'Hugging Face Token (optional)',
                                  isDense: true,
                                  border: const OutlineInputBorder(),
                                  suffixIcon: TextButton(
                                    onPressed: () {
                                      widget.onUpdateSettings(
                                        widget.settings.copyWith(hfToken: _hfTokenCtrl.text.trim()),
                                      );
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        const SnackBar(content: Text('Token saved')),
                                      );
                                    },
                                    child: const Text('Save'),
                                  ),
                                ),
                              ),
                            )
                          : const SizedBox.shrink(),
                    ),
                  ],
                ),
              ),
                  ],
                ),
              ),

              const SizedBox(height: 20),

              // SECTION 2: HARDWARE & GENERATION
              StaggeredSlideIn(
                index: 1,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _sectionHeader('PERFORMANCE & GENERATION', Icons.speed_rounded),
                    const SizedBox(height: 8),
                    GlassCard(
                borderRadius: 18,
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Hardware Backend',
                      style: theme.textTheme.labelLarge?.copyWith(color: Colors.white70),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: ['GPU', 'CPU'].map((backend) {
                        final selected = widget.settings.backend == backend;
                        return Expanded(
                          child: Padding(
                            padding: EdgeInsets.only(right: backend == 'GPU' ? 8 : 0),
                            child: InkWell(
                              onTap: () => widget.onUpdateSettings(
                                widget.settings.copyWith(backend: backend),
                              ),
                              borderRadius: BorderRadius.circular(12),
                              child: AnimatedContainer(
                                duration: const Duration(milliseconds: 180),
                                padding: const EdgeInsets.symmetric(vertical: 10),
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(12),
                                  gradient: selected ? AppGradients.primaryGradient : null,
                                  color: selected
                                      ? null
                                      : Colors.white.withValues(alpha: 0.05),
                                  border: Border.all(
                                    color: selected
                                        ? Colors.transparent
                                        : Colors.white.withValues(alpha: 0.12),
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: Text(
                                  backend == 'GPU' ? 'GPU (Fast)' : 'CPU',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w600,
                                    color: selected ? Colors.white : Colors.white70,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 16),
                    _sliderLabel('Temperature', _temperature.toStringAsFixed(2)),
                    Slider(
                      value: _temperature,
                      min: 0.0,
                      max: 1.5,
                      onChanged: (v) => setState(() => _temperature = v),
                      onChangeEnd: (v) => widget.onUpdateSettings(
                        widget.settings.copyWith(temperature: v),
                      ),
                    ),
                    _sliderLabel('Top-K', '$_topK'),
                    Slider(
                      value: _topK.toDouble(),
                      min: 1,
                      max: 100,
                      onChanged: (v) => setState(() => _topK = v.toInt()),
                      onChangeEnd: (v) => widget.onUpdateSettings(
                        widget.settings.copyWith(topK: v.toInt()),
                      ),
                    ),
                    _sliderLabel('Context Window', '$_maxTokens tokens'),
                    Slider(
                      value: _maxTokens.toDouble(),
                      min: 512,
                      max: 4096,
                      divisions: 14,
                      onChanged: (v) => setState(() => _maxTokens = (v ~/ 256) * 256),
                      onChangeEnd: (v) => widget.onUpdateSettings(
                        widget.settings.copyWith(maxTokens: (v ~/ 256) * 256),
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _systemPromptCtrl,
                      minLines: 2,
                      maxLines: 3,
                      decoration: const InputDecoration(
                        labelText: 'System Prompt',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Align(
                      alignment: Alignment.centerRight,
                      child: FilledButton.tonal(
                        onPressed: () {
                          final val = _systemPromptCtrl.text.trim();
                          widget.onUpdateSettings(
                            widget.settings.copyWith(
                              systemPrompt:
                                  val.isEmpty ? AppSettings.defaultSystemPrompt : val,
                            ),
                          );
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('System prompt updated')),
                          );
                        },
                        child: const Text('Apply'),
                      ),
                    ),
                  ],
                ),
              ),
                  ],
                ),
              ),

              const SizedBox(height: 20),

              // SECTION 3: PRIVACY & CHATS
              StaggeredSlideIn(
                index: 2,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _sectionHeader('PRIVACY & CHATS', Icons.shield_outlined),
                    const SizedBox(height: 8),
                    GlassCard(
                borderRadius: 18,
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                child: Column(
                  children: [
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      secondary: const Icon(Icons.fingerprint_rounded),
                      title: const Text('App Lock'),
                      subtitle: const Text('Fingerprint, Face, or Mobile PIN'),
                      value: widget.settings.appLockEnabled,
                      onChanged: (val) => widget.onUpdateSettings(
                        widget.settings.copyWith(appLockEnabled: val),
                      ),
                    ),
                    Divider(height: 1, color: Colors.white.withValues(alpha: 0.08)),
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.apps_rounded, color: Color(0xFF00D2FF)),
                      title: const Text('Protected Apps (App Lock)'),
                      subtitle: const Text('Select mobile apps to lock with Orion AI'),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () {
                        Navigator.of(context).push(
                          MaterialPageRoute(builder: (_) => const AppLockScreen()),
                        );
                      },
                    ),
                    Divider(height: 1, color: Colors.white.withValues(alpha: 0.08)),
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.phonelink_setup_rounded, color: Color(0xFFA855F7)),
                      title: const Text('Control Mummy\'s Phone'),
                      subtitle: const Text('Remote control Orion Remote node'),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () {
                        Navigator.of(context).push(
                          MaterialPageRoute(builder: (_) => const RemoteControlScreen()),
                        );
                      },
                    ),
                    Divider(height: 1, color: Colors.white.withValues(alpha: 0.08)),
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.psychology_outlined),
                      title: const Text('Orion AI Memory'),
                      subtitle: Text(
                        widget.userMemoryCount == 0
                            ? 'Per-chat & learned preferences'
                            : '${widget.userMemoryCount} saved memory fact(s)',
                      ),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: widget.onOpenMemory,
                    ),
                    Divider(height: 1, color: Colors.white.withValues(alpha: 0.08)),
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.archive_outlined),
                      title: const Text('Archived Chats'),
                      subtitle: Text(
                        widget.archivedConversations.isEmpty
                            ? 'No archived chats'
                            : '${widget.archivedConversations.length} archived chat(s)',
                      ),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () => _showArchivedChatsDialog(context),
                    ),
                    Divider(height: 1, color: Colors.white.withValues(alpha: 0.08)),
                    if (!_confirmClear)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: Icon(
                          Icons.delete_sweep_outlined,
                          color: theme.colorScheme.error,
                        ),
                        title: Text(
                          'Clear All Chat History',
                          style: TextStyle(color: theme.colorScheme.error),
                        ),
                        onTap: () => setState(() => _confirmClear = true),
                      )
                    else
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        child: Row(
                          children: [
                            Expanded(
                              child: FilledButton(
                                onPressed: () {
                                  widget.onClearAllHistory();
                                  setState(() => _confirmClear = false);
                                },
                                style: FilledButton.styleFrom(
                                  backgroundColor: theme.colorScheme.error,
                                ),
                                child: const Text('Confirm Delete All'),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: OutlinedButton(
                                onPressed: () => setState(() => _confirmClear = false),
                                child: const Text('Cancel'),
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
                  ],
                ),
              ),
            ],
          ),
      ),
    );
  }

  Widget _sectionHeader(String title, IconData icon) {
    return Row(
      children: [
        Icon(icon, size: 15, color: AppGradients.cyan),
        const SizedBox(width: 6),
        Text(
          title,
          style: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w700,
            letterSpacing: 1.0,
            color: Colors.white60,
          ),
        ),
      ],
    );
  }

  Widget _sliderLabel(String name, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(name, style: const TextStyle(fontSize: 13.5, color: Colors.white70)),
        Text(
          value,
          style: const TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w600,
            color: AppGradients.cyan,
          ),
        ),
      ],
    );
  }

  void _showArchivedChatsDialog(BuildContext context) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Archived Chats'),
        content: SizedBox(
          width: double.maxFinite,
          child: widget.archivedConversations.isEmpty
              ? const Padding(
                  padding: EdgeInsets.symmetric(vertical: 16),
                  child: Text('No archived chats yet.'),
                )
              : ListView.separated(
                  shrinkWrap: true,
                  itemCount: widget.archivedConversations.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (_, idx) {
                    final conv = widget.archivedConversations[idx];
                    return ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        conv.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      onTap: () {
                        Navigator.pop(ctx);
                        Navigator.pop(context);
                        widget.onOpenArchivedChat(conv);
                      },
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          IconButton(
                            tooltip: 'Unarchive',
                            icon: const Icon(Icons.unarchive_outlined, size: 20),
                            onPressed: () {
                              widget.onUnarchiveChat(conv.id);
                              Navigator.pop(ctx);
                            },
                          ),
                          IconButton(
                            tooltip: 'Delete',
                            icon: Icon(
                              Icons.delete_outline,
                              size: 20,
                              color: Theme.of(context).colorScheme.error,
                            ),
                            onPressed: () {
                              widget.onDeleteArchivedChat(conv.id);
                              Navigator.pop(ctx);
                            },
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  String _statusTitle(EngineStatus status) {
    switch (status.type) {
      case EngineStatusType.ready:
        return 'Gemma 4 E2B • ${status.activeBackend ?? 'GPU'} Ready';
      case EngineStatusType.loading:
        return 'Loading ${status.activeBackend ?? ''}...';
      case EngineStatusType.missingModel:
        return 'Model Not Found on Device';
      case EngineStatusType.error:
        return 'Initialization Error';
      case EngineStatusType.notLoaded:
        return 'Not Loaded';
    }
  }
}
