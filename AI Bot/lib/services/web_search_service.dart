import 'dart:convert';
import 'dart:io';

class WebSearchService {
  static Future<String> search(String query) async {
    final q = query.trim();
    if (q.isEmpty) return '';

    final results = <String>[];
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 8);

    try {
      // 1. Google News RSS (great for "today", sports, news, live events)
      try {
        final rssUri = Uri.https('news.google.com', '/rss/search', {
          'q': q,
          'hl': 'en-IN',
          'gl': 'IN',
          'ceid': 'IN:en',
        });
        final req = await client.getUrl(rssUri);
        req.headers.set('User-Agent', 'Mozilla/5.0');
        final resp = await req.close();
        if (resp.statusCode == 200) {
          final xml = await resp.transform(utf8.decoder).join();
          final itemRegex = RegExp(
            r'<item>[\s\S]*?<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>[\s\S]*?<pubDate>(.*?)<\/pubDate>',
          );
          for (final match in itemRegex.allMatches(xml).take(5)) {
            final title = _cleanHtml(match.group(1) ?? '');
            final pubDate = (match.group(2) ?? '').trim();
            if (title.isNotEmpty) {
              results.add('- $title ($pubDate)');
            }
          }
        }
      } catch (_) {}

      // 2. DuckDuckGo HTML search fallback for general live web snippets
      if (results.length < 3) {
        try {
          final ddgHtmlUri = Uri.https('html.duckduckgo.com', '/html/', {'q': q});
          final req = await client.getUrl(ddgHtmlUri);
          req.headers.set(
            'User-Agent',
            'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
          );
          final resp = await req.close();
          if (resp.statusCode == 200) {
            final html = await resp.transform(utf8.decoder).join();
            final snippetRegex = RegExp(
              r'class="result__snippet"[^>]*>([\s\S]*?)<\/a>',
            );
            for (final match in snippetRegex.allMatches(html).take(4)) {
              final snippet = _cleanHtml(match.group(1) ?? '');
              if (snippet.isNotEmpty) {
                results.add('- $snippet');
              }
            }
          }
        } catch (_) {}
      }

      // 3. Wikipedia fallback for factual queries
      if (results.isEmpty) {
        try {
          final wikiUri = Uri.https('en.wikipedia.org', '/w/api.php', {
            'action': 'query',
            'list': 'search',
            'srsearch': q,
            'format': 'json',
            'srlimit': '3',
          });
          final req = await client.getUrl(wikiUri);
          req.headers.set('User-Agent', 'GemmaChat/1.0');
          final resp = await req.close();
          if (resp.statusCode == 200) {
            final body = await resp.transform(utf8.decoder).join();
            final data = jsonDecode(body) as Map<String, dynamic>;
            final hits = (data['query'] as Map<String, dynamic>?)?['search']
                    as List<dynamic>? ??
                [];
            for (final hit in hits) {
              if (hit is Map<String, dynamic>) {
                final title = (hit['title'] as String?) ?? '';
                final snippet = _cleanHtml((hit['snippet'] as String?) ?? '');
                if (snippet.isNotEmpty) {
                  results.add('- $title: $snippet');
                }
              }
            }
          }
        } catch (_) {}
      }
    } finally {
      client.close(force: true);
    }

    return results.join('\n');
  }

  static String _cleanHtml(String input) {
    return input
        .replaceAll(RegExp(r'<[^>]*>'), '')
        .replaceAll('&quot;', '"')
        .replaceAll('&amp;', '&')
        .replaceAll('&apos;', "'")
        .replaceAll('&#39;', "'")
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
  }
}
