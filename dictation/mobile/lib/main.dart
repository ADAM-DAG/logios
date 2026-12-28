import 'dart:async';
import 'dart:typed_data';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:record/record.dart';
import 'service.dart';

void main() => runApp(const DictationApp());

class DictationApp extends StatelessWidget {
  const DictationApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      brightness: Brightness.dark,
      scaffoldBackgroundColor: Colors.black,
      colorScheme: const ColorScheme.dark(
        primary: Colors.white,
        onPrimary: Colors.black,
      ),
    ),
    home: const RecorderPage(),
  );
}

class RecorderPage extends StatefulWidget {
  const RecorderPage({super.key});
  @override
  State<RecorderPage> createState() => _RecorderPageState();
}

class _RecorderPageState extends State<RecorderPage>
    with WidgetsBindingObserver {
  static const store = FlutterSecureStorage(
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.unlocked_this_device,
    ),
  );
  static const clipboard = MethodChannel('app.logios/clipboard');
  static const key = 'logios.pairing';
  AudioRecorder? mic;
  Pairing? pair;
  StreamSubscription<Uint8List>? subscription;
  final audio = BytesBuilder(copy: false);
  Timer? timer;
  int duration = 0;
  bool busy = true, listening = false, clean = true;
  String language = 'auto', transcript = '', status = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    load();
  }

  Future<void> load() async {
    try {
      final raw = await store.read(key: key);
      if (raw != null) pair = Pairing.parse(raw);
    } catch (_) {
      status = 'Pair this device again.';
    }
    if (mounted) setState(() => busy = false);
  }

  Future<void> connect() async {
    setState(() => busy = true);
    try {
      final file = await openFile(
        acceptedTypeGroups: [
          const XTypeGroup(
            label: 'Pairing',
            extensions: ['json'],
            uniformTypeIdentifiers: ['public.json'],
            mimeTypes: ['application/json'],
          ),
        ],
      );
      if (file == null) return;
      if (await file.length() > 16384) throw const FormatException();
      final raw = await file.readAsString();
      final parsed = Pairing.parse(raw);
      await store.write(key: key, value: raw);
      pair = parsed;
      status = '';
    } catch (_) {
      status = 'Cannot import this file. Check your pairing settings.';
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> record() async {
    if (busy || listening || pair == null) return;
    setState(() {
      busy = true;
      status = '';
      duration = 0;
    });
    try {
      final device = mic ??= AudioRecorder();
      if (!await device.hasPermission()) {
        status = 'Allow microphone access in Settings.';
        return;
      }
      if (!mounted ||
          WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) {
        return;
      }
      audio.clear();
      final stream = await device.startStream(
        const RecordConfig(
          encoder: AudioEncoder.pcm16bits,
          sampleRate: 16000,
          numChannels: 1,
        ),
      );
      if (!mounted ||
          WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) {
        await device.cancel();
        return;
      }
      listening = true;
      subscription = stream.listen(
        (bytes) {
          if (audio.length + bytes.length <= 16000 * 2 * 298) {
            audio.add(bytes);
          } else {
            finish();
          }
        },
        onError: (Object error) {
          finish(discard: true);
        },
      );
      timer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (!mounted) return;
        setState(() => duration++);
        if (duration >= 295) finish();
      });
    } catch (_) {
      status = 'Unable to start the microphone.';
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> finish({bool discard = false}) async {
    if (!listening || busy) return;
    timer?.cancel();
    setState(() {
      listening = false;
      busy = true;
      status = discard ? 'Cancelled' : 'Transcribing…';
    });
    try {
      await mic!.stop();
      await subscription?.cancel();
      if (discard) return;
      if (audio.length < 6400) {
        status = 'Recording too short.';
        return;
      }
      final text = await pair!.transcribe(
        wave(audio.takeBytes()),
        language: language,
        clean: clean,
      );
      if (text.isEmpty) {
        status = 'No speech detected.';
        return;
      }
      transcript = text;
      status = '';
    } catch (_) {
      status = 'Check Tailscale and your server, then try again.';
    } finally {
      audio.clear();
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed && listening) finish(discard: true);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    timer?.cancel();
    subscription?.cancel();
    mic?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final idle = !busy && !listening;
    return Scaffold(
      appBar: AppBar(
        backgroundColor: Colors.black,
        title: const Text("Dictation"),
        centerTitle: false,
        actions: [
          if (pair != null)
            PopupMenuButton<String>(
              enabled: idle,
              onSelected: (s) async {
                if (s == 'forget') {
                  try {
                    await store.delete(key: key);
                  } catch (_) {
                    if (mounted) {
                      setState(() => status = 'Could not remove pairing.');
                    }
                    return;
                  }
                  if (mounted) {
                    setState(() {
                      pair = null;
                      transcript = '';
                      status = '';
                    });
                  }
                } else {
                  setState(() => clean = !clean);
                }
              },
              itemBuilder: (_) => [
                CheckedPopupMenuItem(
                  value: 'clean',
                  checked: clean,
                  child: const Text('Remove fillers'),
                ),
                const PopupMenuItem(
                  value: 'forget',
                  child: Text('Forget server'),
                ),
              ],
            ),
        ],
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 16, 24, 24),
          child: Column(
            children: [
              Expanded(
                child: pair == null
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.graphic_eq_rounded, size: 54),
                            const SizedBox(height: 20),
                            const Text(
                              'Connect your server',
                              style: TextStyle(
                                fontSize: 24,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 10),
                            const Text(
                              'Choose the private pairing file from your Mac.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: Colors.white70,
                                fontSize: 16,
                              ),
                            ),
                            const SizedBox(height: 24),
                            FilledButton(
                              onPressed: busy ? null : connect,
                              child: const Text('Choose file'),
                            ),
                          ],
                        ),
                      )
                    : SingleChildScrollView(
                        child: Align(
                          alignment: Alignment.topLeft,
                          child: transcript.isEmpty
                              ? const Text(
                                  'Tap the microphone to begin.',
                                  style: TextStyle(
                                    fontSize: 22,
                                    color: Colors.white54,
                                  ),
                                )
                              : SelectableText(
                                  transcript,
                                  style: const TextStyle(
                                    fontSize: 22,
                                    height: 1.45,
                                  ),
                                ),
                        ),
                      ),
              ),
              if (transcript.isNotEmpty && idle)
                TextButton.icon(
                  onPressed: () async {
                    try {
                      await clipboard.invokeMethod<void>('copy', transcript);
                      if (mounted) setState(() => status = 'Copied');
                    } on PlatformException {
                      if (mounted) {
                        setState(() => status = 'Could not copy text.');
                      }
                    }
                  },
                  icon: const Icon(Icons.copy_rounded, size: 18),
                  label: const Text('Copy text'),
                ),
              if (status.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(status, textAlign: TextAlign.center),
                ),
              if (pair != null) ...[
                if (listening)
                  Text(
                    '${duration ~/ 60}:${(duration % 60).toString().padLeft(2, '0')}',
                    style: const TextStyle(fontSize: 22),
                  ),
                if (idle)
                  DropdownButton<String>(
                    value: language,
                    onChanged: (s) => setState(() => language = s!),
                    items: [
                      for (final e in {
                        'auto': 'Automatic',
                        'en': 'English',
                        'nl': 'Nederlands',
                        'el': 'Ελληνικά',
                      }.entries)
                        DropdownMenuItem(value: e.key, child: Text(e.value)),
                    ],
                  ),
                const SizedBox(height: 16),
                SizedBox.square(
                  dimension: 80,
                  child: IconButton.filled(
                    tooltip: listening ? 'Stop and transcribe' : 'Record',
                    style: IconButton.styleFrom(
                      backgroundColor: listening
                          ? const Color(0xfff0524f)
                          : Colors.white,
                    ),
                    onPressed: busy
                        ? null
                        : listening
                        ? () => finish()
                        : record,
                    icon: Icon(
                      listening ? Icons.stop_rounded : Icons.mic_rounded,
                      size: 36,
                      color: Colors.black,
                    ),
                  ),
                ),
                if (listening)
                  TextButton(
                    onPressed: () => finish(discard: true),
                    child: const Text('Cancel'),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
