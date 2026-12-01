import 'dart:convert';
import 'dart:io';

import '../models/chat_models.dart';

class ChatShareService {
  static Future<String> publishChatLink({
    required String title,
    required List<ChatMessage> messages,
  }) async {
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 6);
    try {
      final formatted = _buildStructuredPlainText(messages);

      // 1. Fast primary: paste.rs
      try {
        final pasteReq = await client.postUrl(Uri.parse('https://paste.rs/'));
        pasteReq.write(formatted);
        final pasteResp = await pasteReq.close().timeout(const Duration(seconds: 8));
        if (pasteResp.statusCode >= 200 && pasteResp.statusCode < 300) {
          final url = (await pasteResp.transform(utf8.decoder).join()).trim();
          if (url.startsWith('http')) return url;
        }
      } catch (_) {}

      // 2. Fallback: dpaste.org
      try {
        final dpasteReq = await client.postUrl(Uri.parse('https://dpaste.org/api/'));
        dpasteReq.headers.contentType = ContentType(
          'application',
          'x-www-form-urlencoded',
          charset: 'utf-8',
        );
        dpasteReq.write(
          'format=url&expires=2592000&content=${Uri.encodeQueryComponent(formatted)}',
        );
        final dpasteResp = await dpasteReq.close().timeout(const Duration(seconds: 8));
        if (dpasteResp.statusCode >= 200 && dpasteResp.statusCode < 300) {
          final url = (await dpasteResp.transform(utf8.decoder).join()).trim();
          if (url.startsWith('http')) return url;
        }
      } catch (_) {}

      // 3. Fallback: Telegraph
      try {
        final accReq = await client.getUrl(
          Uri.https('api.telegra.ph', '/createAccount', {
            'short_name': 'GemmaChat',
            'author_name': 'GemmaChat',
          }),
        );
        final accResp = await accReq.close().timeout(const Duration(seconds: 6));
        if (accResp.statusCode == 200) {
          final accBody = await accResp.transform(utf8.decoder).join();
          final accJson = jsonDecode(accBody) as Map<String, dynamic>;
          final token = (accJson['result'] as Map<String, dynamic>?)?['access_token']
              as String?;

          if (token != null && token.isNotEmpty) {
            final nodes = _buildTelegraphNodes(messages);
            final pageReq = await client.postUrl(
              Uri.https('api.telegra.ph', '/createPage'),
            );
            pageReq.headers.contentType = ContentType.json;
            pageReq.write(jsonEncode({
              'access_token': token,
              'title': 'GemmaChat Conversation',
              'author_name': 'GemmaChat',
              'content': nodes,
              'return_content': false,
            }));
            final pageResp = await pageReq.close().timeout(const Duration(seconds: 6));
            if (pageResp.statusCode == 200) {
              final pageBody = await pageResp.transform(utf8.decoder).join();
              final pageJson = jsonDecode(pageBody) as Map<String, dynamic>;
              final url = (pageJson['result'] as Map<String, dynamic>?)?['url']
                  as String?;
              if (url != null && url.isNotEmpty) {
                return url;
              }
            }
          }
        }
      } catch (_) {}

      throw Exception('Unable to create shareable link. Check your internet connection.');
    } finally {
      client.close(force: true);
    }
  }

  static String _buildStructuredPlainText(List<ChatMessage> messages) {
    final buf = StringBuffer();
    buf.writeln('========================================');
    buf.writeln('  Orion AI Conversation');
    buf.writeln('========================================\n');

    var turn = 1;
    for (final m in messages) {
      if (m.role == 'user') {
        if (turn > 1) {
          buf.writeln('----------------------------------------\n');
        }
        buf.writeln('[$turn] You:');
        buf.writeln(m.content.trim());
        buf.writeln();
        turn++;
      } else {
        buf.writeln('Orion AI:');
        buf.writeln(m.content.trim());
        buf.writeln();
      }
    }

    buf.writeln('========================================');
    return buf.toString();
  }

  static List<Map<String, dynamic>> _buildTelegraphNodes(List<ChatMessage> messages) {
    final nodes = <Map<String, dynamic>>[];
    for (final msg in messages) {
      if (msg.role == 'user') {
        nodes.add({
          'tag': 'blockquote',
          'children': [
            {'tag': 'strong', 'children': ['You: ']},
            msg.content,
          ],
        });
      } else {
        nodes.add({
          'tag': 'p',
          'children': [
            {'tag': 'strong', 'children': ['Gemma:']},
          ],
        });
        for (final para in msg.content.split('\n\n')) {
          final p = para.trim();
          if (p.isEmpty) continue;
          if (p.startsWith('```')) {
            final cleaned = p
                .replaceFirst(RegExp(r'^```[a-zA-Z0-9_+-]*\n?'), '')
                .replaceFirst(RegExp(r'```$'), '')
                .trim();
            nodes.add({
              'tag': 'pre',
              'children': [cleaned],
            });
          } else {
            nodes.add({
              'tag': 'p',
              'children': [p],
            });
          }
        }
        nodes.add({'tag': 'hr'});
      }
    }
    return nodes;
  }
}
