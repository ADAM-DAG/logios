import 'dart:convert';
import 'dart:io';
import 'package:logios_dictation/service.dart';

Future<void> main(List<String> args) async {
  final folder =
      "${Platform.environment['HOME']}/Library/Application Support/Logios Dictation";
  final info = {
    'url': File('$folder/url').readAsStringSync().trim(),
    'token': File('$folder/token').readAsStringSync().trim(),
    'certificate': base64Encode(File('$folder/server.der').readAsBytesSync()),
  };
  final client = Pairing.parse(jsonEncode(info));
  final audio = wave(File(args.first).readAsBytesSync());
  final result = await client.transcribe(audio);
  if (result.isEmpty) throw StateError('Empty transcription');
  stdout.writeln('Non-empty transcript received');
  info['certificate'] = base64Encode(List.filled(500, 0));
  try {
    await Pairing.parse(jsonEncode(info)).transcribe(audio);
    throw StateError('Pin mismatch accepted');
  } on HandshakeException {
    stdout.writeln('Wrong certificate rejected');
  }
}
