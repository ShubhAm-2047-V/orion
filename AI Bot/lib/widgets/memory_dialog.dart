import 'package:flutter/material.dart';
import '../models/chat_models.dart';

class MemoryDialog extends StatefulWidget {
  final Conversation? currentConversation;
  final List<UserMemory> userMemories;
  final ValueChanged<String> onSaveChatMemory;
  final ValueChanged<String> onAddUserMemory;
  final ValueChanged<int> onDeleteUserMemory;

  const MemoryDialog({
    super.key,
    required this.currentConversation,
    required this.userMemories,
    required this.onSaveChatMemory,
    required this.onAddUserMemory,
    required this.onDeleteUserMemory,
  });

  @override
  State<MemoryDialog> createState() => _MemoryDialogState();
}

class _MemoryDialogState extends State<MemoryDialog> {
  late TextEditingController _chatMemoryCtrl;
  final TextEditingController _newFactCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _chatMemoryCtrl = TextEditingController(
      text: widget.currentConversation?.chatMemory ?? '',
    );
  }

  @override
  void dispose() {
    _chatMemoryCtrl.dispose();
    _newFactCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Dialog(
      insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxHeight: 560),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 12, 8),
              child: Row(
                children: [
                  Icon(Icons.psychology_outlined, color: theme.colorScheme.primary),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Orion AI Memory',
                      style: theme.textTheme.titleLarge?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Flexible(
              child: ListView(
                padding: const EdgeInsets.all(18),
                shrinkWrap: true,
                children: [
                  if (widget.currentConversation != null) ...[
                    Text(
                      'This Chat\'s Memory',
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Notes & context Gemma remembers only for "${widget.currentConversation!.title}".',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _chatMemoryCtrl,
                      minLines: 2,
                      maxLines: 4,
                      decoration: const InputDecoration(
                        hintText: 'e.g., We are building a Flutter fitness app...',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 6),
                    Align(
                      alignment: Alignment.centerRight,
                      child: FilledButton.tonal(
                        onPressed: () {
                          widget.onSaveChatMemory(_chatMemoryCtrl.text.trim());
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Chat memory saved')),
                          );
                        },
                        child: const Text('Save Chat Memory'),
                      ),
                    ),
                    const Divider(height: 24),
                  ],

                  Text(
                    'Learned About You (All Chats)',
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Gemma automatically learns preferences & facts you share (e.g. "My name is...", "Remember that..."), or you can add them here.',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _newFactCtrl,
                          decoration: const InputDecoration(
                            hintText: 'Add a fact or preference...',
                            isDense: true,
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton(
                        onPressed: () {
                          final text = _newFactCtrl.text.trim();
                          if (text.isNotEmpty) {
                            widget.onAddUserMemory(text);
                            _newFactCtrl.clear();
                          }
                        },
                        child: const Text('Add'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (widget.userMemories.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: Text(
                        'No global memories saved yet.',
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    )
                  else
                    ...widget.userMemories.map(
                      (mem) => Card(
                        margin: const EdgeInsets.only(bottom: 6),
                        child: ListTile(
                          dense: true,
                          title: Text(mem.fact),
                          trailing: IconButton(
                            icon: Icon(
                              Icons.delete_outline,
                              size: 18,
                              color: theme.colorScheme.error,
                            ),
                            onPressed: () => widget.onDeleteUserMemory(mem.id),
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
    );
  }
}

