import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

class RemoteControlScreen extends StatefulWidget {
  const RemoteControlScreen({super.key});

  @override
  State<RemoteControlScreen> createState() => _RemoteControlScreenState();
}

class _RemoteControlScreenState extends State<RemoteControlScreen> {
  final _ipController = TextEditingController();
  final _appController = TextEditingController();
  bool _busy = false;
  String _output = 'Enter Mummy\'s phone IP from Orion Remote (Wi-Fi or Tailscale) and tap any control.';

  @override
  void initState() {
    super.initState();
    _loadSavedIp();
  }

  @override
  void dispose() {
    _ipController.dispose();
    _appController.dispose();
    super.dispose();
  }

  Future<void> _loadSavedIp() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString('orion_remote_mummy_ip') ?? '';
    if (mounted && saved.isNotEmpty) {
      _ipController.text = saved;
    }
  }

  Future<void> _saveIp(String ip) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('orion_remote_mummy_ip', ip);
  }

  Future<void> _sendRemoteCommand(String action, [Map<String, dynamic>? extra]) async {
    final ip = _ipController.text.trim();
    if (ip.isEmpty) {
      setState(() => _output = 'Please enter Mummy\'s phone IP first.');
      return;
    }
    await _saveIp(ip);
    setState(() {
      _busy = true;
      _output = 'Sending "$action" to $ip:8888...';
    });

    Socket? sock;
    try {
      sock = await Socket.connect(ip, 8888, timeout: const Duration(seconds: 4));
      final payload = jsonEncode({
        'id': 'mob_${DateTime.now().millisecondsSinceEpoch}',
        'action': action,
        'target': '',
        ...?extra,
      });
      sock.write('$payload\n');
      await sock.flush();

      final completer = StringBuffer();
      await for (final chunk in sock.timeout(const Duration(seconds: 10))) {
        completer.write(utf8.decode(chunk, allowMalformed: true));
        if (completer.toString().contains('\n')) break;
      }
      final raw = completer.toString().trim();
      if (raw.isNotEmpty) {
        final map = jsonDecode(raw) as Map<String, dynamic>;
        setState(() => _output = map['message']?.toString() ?? raw);
      } else {
        setState(() => _output = 'Command sent, no response received.');
      }
    } catch (e) {
      setState(() => _output = 'Connection failed: $e');
    } finally {
      try {
        await sock?.close();
      } catch (_) {}
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF080A14),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0E1322),
        title: const Text('Control Mummy\'s Phone'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            controller: _ipController,
            style: const TextStyle(color: Colors.white),
            keyboardType: TextInputType.url,
            decoration: InputDecoration(
              labelText: 'Mummy\'s Phone IP (Wi-Fi or Tailscale)',
              hintText: 'e.g. 10.222.177.205 or 100.x.x.x',
              hintStyle: const TextStyle(color: Color(0xFF64748B)),
              labelStyle: const TextStyle(color: Color(0xFF00D2FF)),
              filled: true,
              fillColor: const Color(0xFF151824),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: BorderSide.none,
              ),
            ),
          ),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFF111626),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFF6366F1).withValues(alpha: 0.45)),
            ),
            child: Text(
              _output,
              style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 13.5),
            ),
          ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              _actionChip('Status / Battery', Icons.battery_std_rounded, () => _sendRemoteCommand('get_status')),
              _actionChip('Ring (Police)', Icons.notifications_active_rounded, () => _sendRemoteCommand('ring_phone')),
              _actionChip('Location', Icons.location_on_rounded, () => _sendRemoteCommand('get_location')),
              _actionChip('Lock Phone', Icons.lock_rounded, () => _sendRemoteCommand('lock_phone')),
              _actionChip('Unlock Phone', Icons.lock_open_rounded, () => _sendRemoteCommand('unlock_phone')),
              _actionChip('Take Selfie', Icons.camera_front_rounded, () => _sendRemoteCommand('take_selfie')),
              _actionChip('Read Screen', Icons.screen_search_desktop_rounded, () => _sendRemoteCommand('read_screen')),
              _actionChip('Get OTP', Icons.sms_rounded, () => _sendRemoteCommand('get_otp')),
              _actionChip('Flashlight Police', Icons.flashlight_on_rounded, () => _sendRemoteCommand('flashlight', {'mode': 'police'})),
              _actionChip('Flashlight Off', Icons.flashlight_off_rounded, () => _sendRemoteCommand('flashlight', {'mode': 'off'})),
              _actionChip('Volume 80%', Icons.volume_up_rounded, () => _sendRemoteCommand('set_volume', {'level': '80'})),
              _actionChip('Notifications', Icons.notifications_rounded, () => _sendRemoteCommand('get_notifications')),
            ],
          ),
          const SizedBox(height: 18),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _appController,
                  style: const TextStyle(color: Colors.white),
                  decoration: InputDecoration(
                    hintText: 'App name (e.g. WhatsApp, YouTube)',
                    hintStyle: const TextStyle(color: Color(0xFF64748B)),
                    filled: true,
                    fillColor: const Color(0xFF151824),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(14),
                      borderSide: BorderSide.none,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              ElevatedButton(
                onPressed: _busy
                    ? null
                    : () => _sendRemoteCommand('open_app', {'app_name': _appController.text.trim()}),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF6366F1),
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
                ),
                child: const Text('Open'),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _actionChip(String label, IconData icon, VoidCallback onTap) {
    return ActionChip(
      avatar: Icon(icon, size: 18, color: const Color(0xFF00D2FF)),
      label: Text(label, style: const TextStyle(color: Color(0xFFF1F5F9))),
      backgroundColor: const Color(0xFF151824),
      side: BorderSide(color: const Color(0xFF6366F1).withValues(alpha: 0.45)),
      onPressed: _busy ? null : onTap,
    );
  }
}

