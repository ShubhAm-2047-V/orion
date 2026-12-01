import 'package:flutter_test/flutter_test.dart';
import 'package:gemma_chat/main.dart';

void main() {
  testWidgets('GemmaChatApp renders home screen', (WidgetTester tester) async {
    await tester.pumpWidget(const GemmaChatApp());
    expect(find.text('Gemma 4 E2B'), findsOneWidget);
  });
}
