import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class AppLockScreen extends StatefulWidget {
  const AppLockScreen({super.key});

  @override
  State<AppLockScreen> createState() => _AppLockScreenState();
}

class _AppLockScreenState extends State<AppLockScreen> {
  static const _agentChannel = MethodChannel('com.localai.gemma_chat/agent');

  bool _loading = true;
  bool _a11yEnabled = false;
  String _search = '';
  List<Map<String, dynamic>> _apps = [];
  final Set<String> _locked = {};

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() => _loading = true);
    try {
      final status = await _agentChannel.invokeMapMethod<String, dynamic>('getAgentStatus');
      final rawApps = await _agentChannel.invokeListMethod<dynamic>('getInstalledApps');
      final parsed = <Map<String, dynamic>>[];
      final lockedSet = <String>{};
      if (rawApps != null) {
        for (final item in rawApps) {
          if (item is Map) {
            final pkg = item['packageName']?.toString() ?? '';
            final name = item['appName']?.toString() ?? pkg;
            final isLocked = item['isLocked'] == true;
            if (pkg.isNotEmpty) {
              parsed.add({'packageName': pkg, 'appName': name});
              if (isLocked) lockedSet.add(pkg);
            }
          }
        }
      }
      if (!mounted) return;
      setState(() {
        _a11yEnabled = status?['accessibilityActive'] == true;
        _apps = parsed;
        _locked
          ..clear()
          ..addAll(lockedSet);
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  Future<void> _saveLocked() async {
    try {
      await _agentChannel.invokeMethod('setLockedApps', {
        'packages': _locked.toList(),
      });
    } catch (_) {}
  }

  void _toggleApp(String pkg, bool lock) {
    setState(() {
      if (lock) {
        _locked.add(pkg);
      } else {
        _locked.remove(pkg);
      }
    });
    _saveLocked();
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _apps.where((a) {
      if (_search.trim().isEmpty) return true;
      final q = _search.toLowerCase();
      return (a['appName'] as String).toLowerCase().contains(q) ||
          (a['packageName'] as String).toLowerCase().contains(q);
    }).toList();

    return Scaffold(
      backgroundColor: const Color(0xFF080A14),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0E1322),
        title: const Text('Protected Apps (App Lock)'),
        actions: [
          if (!_loading && _apps.isNotEmpty)
            TextButton(
              onPressed: () {
                setState(() {
                  if (_locked.length == _apps.length) {
                    _locked.clear();
                  } else {
                    _locked.addAll(_apps.map((e) => e['packageName'] as String));
                  }
                });
                _saveLocked();
              },
              child: Text(
                _locked.length == _apps.length ? 'Clear All' : 'Lock All',
                style: const TextStyle(color: Color(0xFF00D2FF)),
              ),
            ),
        ],
      ),
      body: Column(
        children: [
          if (!_loading && !_a11yEnabled)
            Container(
              margin: const EdgeInsets.fromLTRB(16, 12, 16, 4),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF2B1722),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFFEF4444).withValues(alpha: 0.5)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.warning_amber_rounded, color: Color(0xFFFCA5A5)),
                  const SizedBox(width: 10),
                  const Expanded(
                    child: Text(
                      'Enable Orion Accessibility Service to lock other mobile apps.',
                      style: TextStyle(fontSize: 12.5, color: Color(0xFFFCA5A5)),
                    ),
                  ),
                  TextButton(
                    onPressed: () async {
                      await _agentChannel.invokeMethod('openAccessibilitySettings');
                    },
                    child: const Text('Enable'),
                  ),
                ],
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: TextField(
              onChanged: (v) => setState(() => _search = v),
              style: const TextStyle(color: Colors.white),
              decoration: InputDecoration(
                hintText: 'Search apps (${_locked.length} locked)...',
                hintStyle: const TextStyle(color: Color(0xFF94A3B8)),
                prefixIcon: const Icon(Icons.search_rounded, color: Color(0xFF00D2FF)),
                filled: true,
                fillColor: const Color(0xFF151824),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: BorderSide.none,
                ),
              ),
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : ListView.separated(
                    itemCount: filtered.length,
                    separatorBuilder: (_, __) => Divider(
                      height: 1,
                      color: Colors.white.withValues(alpha: 0.06),
                    ),
                    itemBuilder: (context, index) {
                      final app = filtered[index];
                      final pkg = app['packageName'] as String;
                      final name = app['appName'] as String;
                      final isLocked = _locked.contains(pkg);
                      return SwitchListTile(
                        secondary: CircleAvatar(
                          backgroundColor: isLocked
                              ? const Color(0xFF6366F1).withValues(alpha: 0.28)
                              : const Color(0xFF151824),
                          child: Text(
                            name.isNotEmpty ? name[0].toUpperCase() : '?',
                            style: TextStyle(
                              color: isLocked ? const Color(0xFF00D2FF) : const Color(0xFF94A3B8),
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                        title: Text(name, style: const TextStyle(color: Color(0xFFF1F5F9))),
                        subtitle: Text(
                          pkg,
                          style: const TextStyle(fontSize: 11, color: Color(0xFF64748B)),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        value: isLocked,
                        activeThumbColor: const Color(0xFF00D2FF),
                        onChanged: (val) => _toggleApp(pkg, val),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

