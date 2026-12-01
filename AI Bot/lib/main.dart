import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'screens/chat_screen.dart';
import 'widgets/glass_widgets.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
      systemNavigationBarColor: AppGradients.bgBlack,
      systemNavigationBarIconBrightness: Brightness.light,
    ),
  );
  runApp(const GemmaChatApp());
}

class GemmaChatApp extends StatelessWidget {
  const GemmaChatApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Orion AI',
      debugShowCheckedModeBanner: false,
      themeMode: ThemeMode.dark,
      darkTheme: ThemeData(
        useMaterial3: true,
        brightness: Brightness.dark,
        scaffoldBackgroundColor: AppGradients.bgBlack,
        colorScheme: ColorScheme.fromSeed(
          seedColor: AppGradients.cyan,
          brightness: Brightness.dark,
          surface: const Color(0xFF0B0D14),
          surfaceContainerHighest: const Color(0xFF151824),
        ),
        dialogTheme: const DialogThemeData(
          backgroundColor: Color(0xFF0E101A),
        ),
        bottomSheetTheme: const BottomSheetThemeData(
          backgroundColor: Color(0xFF0E101A),
        ),
      ),
      home: const ChatScreen(),
    );
  }
}
