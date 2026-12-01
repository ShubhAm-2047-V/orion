import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'code_canvas_sheet.dart';

class MarkdownView extends StatelessWidget {
  final String text;
  final void Function(String instruction, String code)? onAskGemmaFromCanvas;

  const MarkdownView({
    super.key,
    required this.text,
    this.onAskGemmaFromCanvas,
  });

  @override
  Widget build(BuildContext context) {
    final segments = _parseSegments(text);
    final theme = Theme.of(context);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (int i = 0; i < segments.length; i++) ...[
          if (i > 0) const SizedBox(height: 8),
          if (segments[i].isCode)
            _CodeBlock(
              language: segments[i].language,
              code: segments[i].content,
              onAskGemmaFromCanvas: onAskGemmaFromCanvas,
            )
          else
            SelectableText.rich(
              _buildInlineSpans(segments[i].content, theme),
              style: theme.textTheme.bodyLarge?.copyWith(height: 1.5),
            ),
        ],
      ],
    );
  }

  List<_Segment> _parseSegments(String input) {
    final segments = <_Segment>[];
    final regex = RegExp(r'```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```');
    int lastEnd = 0;

    for (final match in regex.allMatches(input)) {
      if (match.start > lastEnd) {
        final prose = input.substring(lastEnd, match.start).trim();
        if (prose.isNotEmpty) {
          segments.add(_Segment(isCode: false, content: prose));
        }
      }
      segments.add(_Segment(
        isCode: true,
        language: (match.group(1) ?? '').trim(),
        content: (match.group(2) ?? '').trimRight(),
      ));
      lastEnd = match.end;
    }

    if (lastEnd < input.length) {
      final tail = input.substring(lastEnd).trim();
      if (tail.isNotEmpty) {
        segments.add(_Segment(isCode: false, content: tail));
      }
    }

    if (segments.isEmpty) {
      segments.add(_Segment(isCode: false, content: input));
    }
    return segments;
  }

  TextSpan _buildInlineSpans(String input, ThemeData theme) {
    final spans = <InlineSpan>[];
    final codeBg = theme.colorScheme.surfaceContainerHighest;
    int i = 0;
    final buffer = StringBuffer();

    void flushBuffer() {
      if (buffer.isNotEmpty) {
        spans.add(TextSpan(text: buffer.toString()));
        buffer.clear();
      }
    }

    while (i < input.length) {
      if (input.startsWith('**', i)) {
        final end = input.indexOf('**', i + 2);
        if (end != -1) {
          flushBuffer();
          spans.add(TextSpan(
            text: input.substring(i + 2, end),
            style: const TextStyle(fontWeight: FontWeight.bold),
          ));
          i = end + 2;
          continue;
        }
      } else if (input[i] == '`') {
        final end = input.indexOf('`', i + 1);
        if (end != -1) {
          flushBuffer();
          spans.add(TextSpan(
            text: ' ${input.substring(i + 1, end)} ',
            style: TextStyle(
              fontFamily: 'monospace',
              backgroundColor: codeBg,
            ),
          ));
          i = end + 1;
          continue;
        }
      } else if (input[i] == '*' && i + 1 < input.length && input[i + 1] != ' ') {
        final end = input.indexOf('*', i + 1);
        if (end != -1 && end > i + 1) {
          flushBuffer();
          spans.add(TextSpan(
            text: input.substring(i + 1, end),
            style: const TextStyle(fontStyle: FontStyle.italic),
          ));
          i = end + 1;
          continue;
        }
      }
      buffer.write(input[i]);
      i++;
    }
    flushBuffer();

    return TextSpan(children: spans);
  }
}

class _Segment {
  final bool isCode;
  final String language;
  final String content;

  _Segment({
    required this.isCode,
    this.language = '',
    required this.content,
  });
}

class _CodeBlock extends StatelessWidget {
  final String language;
  final String code;
  final void Function(String instruction, String code)? onAskGemmaFromCanvas;

  const _CodeBlock({
    required this.language,
    required this.code,
    this.onAskGemmaFromCanvas,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: theme.colorScheme.outline.withValues(alpha: 0.18),
              borderRadius: const BorderRadius.vertical(top: Radius.circular(12)),
            ),
            child: Row(
              children: [
                Text(
                  language.isEmpty ? 'code' : language,
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const Spacer(),
                InkWell(
                  borderRadius: BorderRadius.circular(6),
                  onTap: () {
                    Navigator.of(context).push(
                      PageRouteBuilder(
                        fullscreenDialog: true,
                        transitionDuration: const Duration(milliseconds: 260),
                        reverseTransitionDuration: const Duration(milliseconds: 220),
                        pageBuilder: (_, _, _) => CodeCanvasSheet(
                          language: language,
                          initialCode: code,
                          onAskGemma: onAskGemmaFromCanvas,
                        ),
                        transitionsBuilder: (_, animation, _, child) {
                          final curved = CurvedAnimation(
                            parent: animation,
                            curve: Curves.easeOutCubic,
                          );
                          return FadeTransition(
                            opacity: curved,
                            child: SlideTransition(
                              position: Tween<Offset>(
                                begin: const Offset(0, 0.06),
                                end: Offset.zero,
                              ).animate(curved),
                              child: child,
                            ),
                          );
                        },
                      ),
                    );
                  },
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.open_in_full_rounded,
                          size: 14,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                        const SizedBox(width: 4),
                        Text(
                          'Canvas',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                InkWell(
                  borderRadius: BorderRadius.circular(6),
                  onTap: () {
                    Clipboard.setData(ClipboardData(text: code));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Code copied'),
                        duration: Duration(seconds: 1),
                      ),
                    );
                  },
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.copy_rounded,
                          size: 14,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                        const SizedBox(width: 4),
                        Text(
                          'Copy',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.all(12),
            child: SelectableText(
              code,
              style: theme.textTheme.bodyMedium?.copyWith(
                fontFamily: 'monospace',
                height: 1.45,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

