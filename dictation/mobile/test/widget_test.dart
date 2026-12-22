import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:logios_dictation/service.dart';
import 'package:logios_dictation/main.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

void main() {
  test('PCM is wrapped as mono 16kHz signed 16-bit WAV', () {
    final data = wave(Uint8List(32000));
    expect(String.fromCharCodes(data.take(4)), 'RIFF');
    expect(data.length, 32044);
    final header = ByteData.sublistView(data);
    expect(header.getUint16(22, Endian.little), 1);
    expect(header.getUint32(24, Endian.little), 16000);
    expect(header.getUint16(34, Endian.little), 16);
    expect(header.getUint32(40, Endian.little), 32000);
  });
  test('no plaintext connections', () {
    expect(
      () => Pairing.parse(
        '{"url":"http://host/v1/audio/transcriptions","token":"","certificate":""}',
      ),
      throwsFormatException,
    );
  });
  testWidgets('pair before recording', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    await tester.pumpWidget(const DictationApp());
    await tester.pumpAndSettle();
    expect(find.text('Choose file'), findsOneWidget);
    expect(find.byTooltip('Record'), findsNothing);
  });
}
