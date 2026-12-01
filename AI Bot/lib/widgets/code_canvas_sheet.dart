import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class CodeCanvasSheet extends StatefulWidget {
  final String language;
  final String initialCode;
  final void Function(String instruction, String code)? onAskGemma;

  const CodeCanvasSheet({
    super.key,
    required this.language,
    required this.initialCode,
    this.onAskGemma,
  });

  @override
  State<CodeCanvasSheet> createState() => _CodeCanvasSheetState();
}

class _CodeCanvasSheetState extends State<CodeCanvasSheet> {
  late TextEditingController _codeController;
  bool _isEditing = false;

  @override
  void initState() {
    super.initState();
    _codeController = TextEditingController(text: widget.initialCode);
  }

  @override
  void dispose() {
    _codeController.dispose();
    super.dispose();
  }

  void _copyAll() {
    Clipboard.setData(ClipboardData(text: _codeController.text));
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Code copied to clipboard'),
        duration: Duration(seconds: 1),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lines = _codeController.text.split('\n');
    const emerald = Color(0xFF10A37F);

    return Scaffold(
      backgroundColor: theme.colorScheme.surface,
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.close_rounded),
          onPressed: () => Navigator.pop(context),
        ),
        title: Row(
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: emerald.withValues(alpha: 0.15),
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(
                widget.language.isEmpty ? 'code' : widget.language,
                style: theme.textTheme.labelMedium?.copyWith(
                  color: emerald,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            const SizedBox(width: 8),
            Text(
              'Canvas • ${lines.length} lines',
              style: theme.textTheme.titleSmall,
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: () => setState(() => _isEditing = !_isEditing),
            icon: Icon(_isEditing ? Icons.visibility_outlined : Icons.edit_outlined),
            tooltip: _isEditing ? 'View mode' : 'Edit code',
          ),
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: FilledButton.icon(
              onPressed: _copyAll,
              icon: const Icon(Icons.copy_rounded, size: 16),
              label: const Text('Copy'),
              style: FilledButton.styleFrom(
                backgroundColor: emerald,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 12),
              ),
            ),
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: _isEditing
                ? Padding(
                    padding: const EdgeInsets.all(14),
                    child: TextField(
                      controller: _codeController,
                      maxLines: null,
                      expands: true,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        fontFamily: 'monospace',
                        height: 1.5,
                      ),
                      decoration: InputDecoration(
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                        filled: true,
                        fillColor: theme.colorScheme.surfaceContainerHighest,
                      ),
                    ),
                  )
                : SingleChildScrollView(
                    padding: const EdgeInsets.all(14),
                    child: Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: theme.colorScheme.surfaceContainerHighest,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // Line numbers
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                for (int i = 1; i <= lines.length; i++)
                                  Text(
                                    '$i',
                                    style: theme.textTheme.bodyMedium?.copyWith(
                                      fontFamily: 'monospace',
                                      height: 1.5,
                                      color: theme.colorScheme.onSurfaceVariant
                                          .withValues(alpha: 0.5),
                                    ),
                                  ),
                              ],
                            ),
                            const SizedBox(width: 14),
                            // Selectable code
                            SelectableText(
                              _codeController.text,
                              style: theme.textTheme.bodyMedium?.copyWith(
                                fontFamily: 'monospace',
                                height: 1.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
          ),
          if (widget.onAskGemma != null)
            SafeArea(
              top: false,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: theme.colorScheme.surfaceContainerLow,
                  border: Border(
                    top: BorderSide(
                      color: theme.colorScheme.outline.withValues(alpha: 0.2),
                    ),
                  ),
                ),
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [
                      _quickAction('Explain code', Icons.help_outline_rounded),
                      const SizedBox(width: 8),
                      _quickAction('Fix bugs', Icons.bug_report_outlined),
                      const SizedBox(width: 8),
                      _quickAction('Add comments', Icons.comment_outlined),
                      const SizedBox(width: 8),
                      _quickAction('Optimize', Icons.speed_rounded),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _quickAction(String label, IconData icon) {
    return ActionChip(
      avatar: Icon(icon, size: 16),
      label: Text(label),
      onPressed: () {
        final code = _codeController.text;
        Navigator.pop(context);
        widget.onAskGemma?.call(label, code);
      },
    );
  }
}

