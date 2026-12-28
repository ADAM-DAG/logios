import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

/// No cloud CA fallback. The trust anchor is the exact TLS leaf
/// obtained from the operator over authenticated SSH.
class Pairing {
  final Uri url;
  final String _token;
  final String _certificate;
  Pairing._(this.url, this._token, this._certificate);

  factory Pairing.parse(String input) {
    final config = jsonDecode(input) as Map<String, dynamic>;
    final url = Uri.parse(config['url'] as String);
    final token = config['token'] as String;
    final certificate = config['certificate'] as String;
    if (url.scheme != 'https' ||
        !url.hasAuthority ||
        url.port < 1 ||
        url.port > 65535 ||
        url.host.isEmpty ||
        url.userInfo.isNotEmpty ||
        url.path != '/v1/audio/transcriptions' ||
        url.hasQuery ||
        url.hasFragment ||
        !RegExp(r'^[0-9a-f]{64}$').hasMatch(token) ||
        certificate.length > 12288 ||
        base64Decode(certificate).length < 100 ||
        base64Encode(base64Decode(certificate)) != certificate) {
      throw const FormatException('Unknown pairing file');
    }
    return Pairing._(url, token, certificate);
  }

  Future<String> transcribe(
    Uint8List audio, {
    String language = 'auto',
    bool clean = true,
  }) async {
    if (!RegExp(r'^(auto|[a-z]{2,3})$').hasMatch(language) ||
        audio.length > 16000 * 2 * 300 + 44) {
      throw const FormatException('Invalid speech request');
    }
    final client = HttpClient(context: SecurityContext(withTrustedRoots: false))
      ..findProxy = ((_) => 'DIRECT')
      ..connectionTimeout = const Duration(seconds: 8)
      ..badCertificateCallback = (cert, host, port) {
        final now = DateTime.now();
        return host == url.host &&
            port == url.port &&
            now.isAfter(cert.startValidity) &&
            now.isBefore(cert.endValidity) &&
            base64Encode(cert.der) == _certificate;
      };
    try {
      final request = await client
          .postUrl(url)
          .timeout(const Duration(seconds: 12));
      const boundary = 'LogiosPrivateWAV2F6683';
      request.followRedirects = false;
      request.headers.set('Authorization', 'Bearer $_token');
      request.headers.set(
        'Content-Type',
        'multipart/form-data; boundary=$boundary',
      );
      final form = <List<int>>[];
      void line(String s) => form.add(utf8.encode('$s\r\n'));
      for (final field in {
        'model': 'whisper-1',
        'language': language,
        'transcript_mode': clean ? 'clean' : 'verbatim',
      }.entries) {
        line('--$boundary');
        line('Content-Disposition: form-data; name="${field.key}"');
        line('');
        line(field.value);
      }
      line('--$boundary');
      line(
        'Content-Disposition: form-data; name="file"; filename="speech.wav"',
      );
      line('Content-Type: audio/wav');
      line('');
      form.add(audio);
      line('');
      line('--$boundary--');
      request.contentLength = form.fold<int>(
        0,
        (total, part) => total + part.length,
      );
      for (final part in form) {
        request.add(part);
      }
      final response = await request.close().timeout(
        const Duration(seconds: 55),
      );
      if (response.statusCode != 200) {
        throw HttpException('HTTP ${response.statusCode}');
      }
      return await readTranscript(
        response,
      ).timeout(const Duration(seconds: 10));
    } finally {
      client.close(force: true);
    }
  }
}

/// Bound the bytes after HTTP decompression, including chunked replies.
Future<String> readTranscript(Stream<List<int>> response) async {
  final data = BytesBuilder(copy: false);
  await for (final chunk in response) {
    if (data.length + chunk.length > 256 * 1024) {
      throw const FormatException('Speech response too large');
    }
    data.add(chunk);
  }
  final decoded = jsonDecode(utf8.decode(data.takeBytes()));
  if (decoded is! Map || decoded['text'] is! String) {
    throw const FormatException('Invalid speech response');
  }
  return (decoded['text'] as String).trim();
}

Uint8List wave(Uint8List samples) {
  final data = ByteData(44);
  data.setUint32(0, 0x52494646);
  data.setUint32(4, 36 + samples.length, Endian.little);
  data.setUint32(8, 0x57415645);
  data.setUint32(12, 0x666d7420);
  data.setUint32(16, 16, Endian.little);
  data.setUint16(20, 1, Endian.little);
  data.setUint16(22, 1, Endian.little);
  data.setUint32(24, 16000, Endian.little);
  data.setUint32(28, 32000, Endian.little);
  data.setUint16(32, 2, Endian.little);
  data.setUint16(34, 16, Endian.little);
  data.setUint32(36, 0x64617461);
  data.setUint32(40, samples.length, Endian.little);
  return (BytesBuilder(copy: false)
        ..add(data.buffer.asUint8List())
        ..add(samples))
      .takeBytes();
}
