import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const OrionMobileAgentApp());
}

class OrionMobileAgentApp extends StatelessWidget {
  const OrionMobileAgentApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Orion Mobile Agent',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        scaffoldBackgroundColor: const Color(0xFF090D16),
        primaryColor: const Color(0xFF00E5FF),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFF00E5FF),
          secondary: Color(0xFF7C4DFF),
          surface: Color(0xFF131A29),
        ),
        fontFamily: 'sans-serif',
      ),
      home: const AgentDashboardScreen(),
    );
  }
}

class AgentDashboardScreen extends StatefulWidget {
  const AgentDashboardScreen({super.key});

  @override
  State<AgentDashboardScreen> createState() => _AgentDashboardScreenState();
}

class _AgentDashboardScreenState extends State<AgentDashboardScreen> {
  static const _channel = MethodChannel('com.orion.mobileagent/channel');
  static const _eventChannel = EventChannel('com.orion.mobileagent/events');

  bool _serviceRunning = false;
  bool _accessibilityActive = false;
  bool _hasCallPermission = false;
  bool _hasContactsPermission = false;
  String _ipAddress = '127.0.0.1';
  final List<String> _logs = [];
  final ScrollController _logScrollController = ScrollController();
  StreamSubscription? _logSubscription;
  Timer? _statusTimer;

  @override
  void initState() {
    super.initState();
    _fetchStatus();
    _subscribeLogs();
    _requestInitialPermissions();
    _statusTimer = Timer.periodic(const Duration(seconds: 3), (_) => _fetchStatus());
  }

  @override
  void dispose() {
    _logSubscription?.cancel();
    _statusTimer?.cancel();
    _logScrollController.dispose();
    super.dispose();
  }

  void _subscribeLogs() {
    _logSubscription = _eventChannel.receiveBroadcastStream().listen((dynamic event) {
      if (event is String && mounted) {
        setState(() {
          _logs.add(event);
          if (_logs.length > 150) _logs.removeAt(0);
        });
        _scrollToBottom();
      }
    }, onError: (err) {
      // ignore
    });
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_logScrollController.hasClients) {
        _logScrollController.animateTo(
          _logScrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _fetchStatus() async {
    try {
      final res = await _channel.invokeMethod<Map<dynamic, dynamic>>('getStatus');
      if (res != null && mounted) {
        setState(() {
          _serviceRunning = res['serviceRunning'] as bool? ?? false;
          _accessibilityActive = res['accessibilityActive'] as bool? ?? false;
          _hasCallPermission = res['hasCallPermission'] as bool? ?? false;
          _hasContactsPermission = res['hasContactsPermission'] as bool? ?? false;
          _ipAddress = res['ipAddress'] as String? ?? '127.0.0.1';
        });
      }
    } catch (_) {}
  }

  Future<void> _requestInitialPermissions() async {
    try {
      await _channel.invokeMethod('requestPermissions');
    } catch (_) {}
  }

  Future<void> _openAccessibilitySettings() async {
    try {
      await _channel.invokeMethod('openAccessibilitySettings');
    } catch (_) {}
  }

  Future<void> _testSimCall() async {
    try {
      final resp = await _channel.invokeMethod<String>('testSimCall', {'target': 'Mummy'});
      _appendLocalLog('[Manual Test] SIM Call: $resp');
    } catch (e) {
      _appendLocalLog('[Error] SIM Call failed: $e');
    }
  }

  Future<void> _testWhatsAppCall() async {
    try {
      final resp = await _channel.invokeMethod<String>('testWhatsAppCall', {'target': 'Deepa'});
      _appendLocalLog('[Manual Test] WhatsApp Call: $resp');
    } catch (e) {
      _appendLocalLog('[Error] WhatsApp Call failed: $e');
    }
  }

  void _appendLocalLog(String msg) {
    if (mounted) {
      setState(() {
        _logs.add(msg);
      });
      _scrollToBottom();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F172A),
        elevation: 0,
        title: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: const Color(0xFF00E5FF).withOpacity(0.15),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFF00E5FF).withOpacity(0.3)),
              ),
              child: const Icon(Icons.rocket_launch, color: Color(0xFF00E5FF), size: 20),
            ),
            const SizedBox(width: 12),
            const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('ORION MOBILE AGENT', style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, letterSpacing: 1.1)),
                Text('Connected PC Bridge', style: TextStyle(fontSize: 11, color: Colors.white54)),
              ],
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh, color: Color(0xFF00E5FF)),
            onPressed: () {
              _fetchStatus();
              _appendLocalLog('[System] Refreshed status.');
            },
          )
        ],
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Hero Status Banner
              _buildHeroBanner(),
              const SizedBox(height: 16),

              // Network & Connection Info
              _buildSectionTitle('Active Listeners'),
              const SizedBox(height: 8),
              _buildListenersCard(),
              const SizedBox(height: 16),

              // Permissions & Setup Card
              _buildSectionTitle('Required Permissions'),
              const SizedBox(height: 8),
              _buildPermissionsCard(),
              const SizedBox(height: 16),

              // Quick Test Buttons
              _buildSectionTitle('Direct Test Actions'),
              const SizedBox(height: 8),
              _buildActionButtons(),
              const SizedBox(height: 16),

              // Real-Time Activity Log
              _buildSectionTitle('Live Execution Console'),
              const SizedBox(height: 8),
              _buildConsoleCard(),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildSectionTitle(String title) {
    return Text(
      title.toUpperCase(),
      style: const TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w700,
        letterSpacing: 1.2,
        color: Colors.white60,
      ),
    );
  }

  Widget _buildHeroBanner() {
    final bool allGood = _serviceRunning && _accessibilityActive && _hasCallPermission;
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          colors: allGood
              ? [const Color(0xFF004D40), const Color(0xFF002420)]
              : [const Color(0xFF1E293B), const Color(0xFF0F172A)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: allGood ? const Color(0xFF00E5FF).withOpacity(0.5) : const Color(0xFF334155),
        ),
      ),
      child: Row(
        children: [
          Container(
            width: 14,
            height: 14,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: allGood ? const Color(0xFF00E5FF) : Colors.amber,
              boxShadow: [
                BoxShadow(
                  color: (allGood ? const Color(0xFF00E5FF) : Colors.amber).withOpacity(0.6),
                  blurRadius: 10,
                  spreadRadius: 2,
                )
              ],
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  allGood ? 'SYSTEM ONLINE & READY' : 'SETUP REQUIRED',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.bold,
                    color: allGood ? const Color(0xFF00E5FF) : Colors.amberAccent,
                    letterSpacing: 1.0,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  allGood
                      ? 'Ready to receive WhatsApp & phone call commands from PC.'
                      : 'Grant missing permissions below to enable all voice commands.',
                  style: const TextStyle(fontSize: 12, color: Colors.white70),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildListenersCard() {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFF131A29),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFF1F2E47)),
      ),
      child: Column(
        children: [
          _buildInfoRow(
            Icons.bluetooth,
            const Color(0xFF2979FF),
            'Bluetooth RFCOMM (Primary)',
            'Listening on SPP UUID (Paired to PC)',
            true,
          ),
          const Divider(color: Color(0xFF1F2E47), height: 24),
          _buildInfoRow(
            Icons.wifi,
            const Color(0xFF00E5FF),
            'Wi-Fi Socket (Fallback)',
            'Port 8888  •  IP: $_ipAddress',
            true,
          ),
          const Divider(color: Color(0xFF1F2E47), height: 24),
          _buildInfoRow(
            Icons.accessibility_new,
            const Color(0xFF7C4DFF),
            'WhatsApp Automation Service',
            _accessibilityActive ? 'Active and Running' : 'Disabled (Tap to Enable)',
            _accessibilityActive,
            actionButton: !_accessibilityActive
                ? OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFF00E5FF),
                      side: const BorderSide(color: Color(0xFF00E5FF)),
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 0),
                      visualDensity: VisualDensity.compact,
                    ),
                    onPressed: _openAccessibilitySettings,
                    child: const Text('ENABLE', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold)),
                  )
                : null,
          ),
        ],
      ),
    );
  }

  Widget _buildInfoRow(IconData icon, Color color, String title, String subtitle, bool active, {Widget? actionButton}) {
    return Row(
      children: [
        Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: color.withOpacity(0.12),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(icon, color: color, size: 20),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
              const SizedBox(height: 2),
              Text(subtitle, style: TextStyle(fontSize: 11, color: active ? Colors.white60 : Colors.amberAccent)),
            ],
          ),
        ),
        if (actionButton != null) actionButton,
      ],
    );
  }

  Widget _buildPermissionsCard() {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFF131A29),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFF1F2E47)),
      ),
      child: Column(
        children: [
          _buildPermRow('Phone Calling (SIM Call)', _hasCallPermission),
          const SizedBox(height: 10),
          _buildPermRow('Contacts Resolution', _hasContactsPermission),
          if (!_hasCallPermission || !_hasContactsPermission) ...[
            const SizedBox(height: 14),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: const Color(0xFF00E5FF),
                foregroundColor: Colors.black,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                minimumSize: const Size.fromHeight(38),
              ),
              onPressed: _requestInitialPermissions,
              child: const Text('GRANT PERMISSIONS NOW', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildPermRow(String label, bool granted) {
    return Row(
      children: [
        Icon(
          granted ? Icons.check_circle : Icons.warning_amber_rounded,
          color: granted ? const Color(0xFF00E5FF) : Colors.amber,
          size: 18,
        ),
        const SizedBox(width: 10),
        Text(label, style: const TextStyle(fontSize: 13)),
        const Spacer(),
        Text(
          granted ? 'GRANTED' : 'MISSING',
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.bold,
            color: granted ? const Color(0xFF00E5FF) : Colors.amber,
          ),
        ),
      ],
    );
  }

  Widget _buildActionButtons() {
    return Row(
      children: [
        Expanded(
          child: ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF1E293B),
              foregroundColor: const Color(0xFF00E5FF),
              side: const BorderSide(color: Color(0xFF00E5FF)),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              padding: const EdgeInsets.symmetric(vertical: 12),
            ),
            icon: const Icon(Icons.phone, size: 18),
            label: const Text('Call Mummy (SIM)', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
            onPressed: _testSimCall,
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF25D366).withOpacity(0.15),
              foregroundColor: const Color(0xFF25D366),
              side: const BorderSide(color: Color(0xFF25D366)),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              padding: const EdgeInsets.symmetric(vertical: 12),
            ),
            icon: const Icon(Icons.chat, size: 18),
            label: const Text('WhatsApp Deepa', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
            onPressed: _testWhatsAppCall,
          ),
        ),
      ],
    );
  }

  Widget _buildConsoleCard() {
    return Container(
      height: 180,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFF070B12),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFF1E293B)),
      ),
      child: _logs.isEmpty
          ? const Center(
              child: Text(
                'Waiting for PC commands via Bluetooth or Wi-Fi...',
                style: TextStyle(color: Colors.white30, fontSize: 12),
              ),
            )
          : ListView.builder(
              controller: _logScrollController,
              itemCount: _logs.length,
              itemBuilder: (context, index) {
                final line = _logs[index];
                Color color = Colors.white70;
                if (line.contains('Error')) color = Colors.redAccent;
                if (line.contains('Connected') || line.contains('Success')) color = const Color(0xFF00E5FF);
                if (line.contains('WhatsApp')) color = const Color(0xFF25D366);

                return Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2.0),
                  child: Text(
                    line,
                    style: TextStyle(
                      color: color,
                      fontSize: 11,
                      fontFamily: 'monospace',
                    ),
                  ),
                );
              },
            ),
    );
  }
}
