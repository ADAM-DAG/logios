# Logios Dictation for Mac

Click in a text field, hold **Fn / Globe** while speaking, then release to transcribe. Paste with ⌘V. The app never presses Return. Escape cancels. Recordings stop after 4 minutes 55 seconds.

## First use

1. Open the waveform menu and choose **Start Dictation** to grant microphone access.
2. For optional insertion, turn on **Paste Automatically**, choose **Allow Auto-Paste…** if prompted and enable Logios Dictation in System Settings → Privacy & Security → Accessibility. Fn works without Input Monitoring or Accessibility.
3. Quit Wispr Flow to free Fn. If Flow already uses another shortcut, enable **Shortcuts → Use Fn While Flow Is Open**. If the Globe key opens emoji or switches input sources, use **Shortcuts → Keyboard Settings…** and set the Globe key action to **Do Nothing**.

**Control + Shift + Space** also works. Hold to dictate or tap once to start hands-free and again to finish. Fn is hold-only. A quick Fn tap or a keyboard shortcut like Fn–Arrow discards the recording. Logios checks modifier state and the total key-down count to detect combinations. It does not read or store the keys you type for Fn.

New installations copy to this Mac by default. An explicit earlier choice is preserved. With **Paste Automatically** on, Logios checks the original app and focused field and skips secure fields. Native fields can accept direct edits. Web editors and T3 Code use the app's normal ⌘V action. Logios uses a temporary local clipboard for paste and restores the previous items only if the clipboard is unchanged. **Inserted** and **Pasted** mean the editor confirmed the text at the caret. For **Check text**, look in the field first. If the text is missing, choose **Copy Last Transcript** before quitting.

## Input and accuracy

Choose a microphone in **Mic**. Automatic follows the system input except when a Bluetooth mic is selected and the laptop is open with a built-in microphone available. In that case it prefers the Mac mic. Choose **System Default** to follow macOS exactly. Switching inputs affects only Logios. Wait for the timer before speaking. If a microphone disconnects, check **Recent** for a partial transcription. The app avoids auto-pasting a known partial result.

The Mac app uses a bundled helper for the private HTTPS connection. It checks the exact certificate saved during pairing and rejects redirects. It reads audio from a pipe and passes the transcript back to the app. No system trust changes are needed.

The Mac client requests **Cohere Transcribe 2 (2B)** by default. Choose **Nano** for lower latency. **Language → English** sets an English hint for both the server and offline Whisper. Choose **Automatic** to switch languages. **Recent** lists the engine, input, captured duration and language setting for each result.

## English context

Select **Language → English** and **Formatted** or **Casual**. The waveform menu has an **English Context** submenu.

- **Contextual Editing** handles clear corrections, sequential lists, greetings, sign-offs and long paragraphs. For example, “Let's meet Friday, sorry, Thursday” becomes “Let's meet Thursday”. Spoken lists can use “number one”, “number two” and “number three” even without pauses. A clear first request followed by “number two” and “number three” can also form a list. Technical terms use the app and clues in the dictation. The original is available under **Recent → Original** and **Copy Before Formatting**. Clean and Verbatim bypass contextual editing.
- **Server Corrections · Qwen 3.5 2B** uses the optional SSH editor for short English self-corrections in server transcripts. Without an editor pairing, **On-Device Self-Corrections** uses the Mac's optional Foundation Models framework when available. Self-correction suggestions must match a single short deletion containing a correction cue. Logios checks for negations and qualifiers and reconstructs the result from the source. Ambiguous phrases can still be misread. If the server editor is unavailable or speech was recognized offline, a server-paired client uses local rules alone.
- **Punctuate Every Dictation** is on by default with server corrections. Logios removes common hesitations and repeated phrases, then asks Qwen to punctuate the message. If Qwen skips or rewrites a phrase, Logios can still use the punctuation in the parts that match. Logios checks each word against the transcript and allows a few contextual spelling corrections, such as “right an email” to “write an email”. Names, amounts and negations cannot be freely rewritten. Punctuation can still change meaning. Review important messages before sending. Disable this option to keep only the earlier self-correction pass. Clean, Verbatim, offline speech, snippets, spoken formatting commands and text with links or quotes skip this pass. Simple slash-separated names such as `release/next` can still be punctuated in context.
- **Rewrite Full Message** is off by default. With automatic punctuation on, it asks Qwen to edit the entire English message for clarity after release. It can reword sentences, correct misheard words, and remove repetition. Recent shows whether the rewrite was applied. Logios checks for changes to names, numbers, questions, negation, and speaker roles, but a rewrite can still change meaning. Review important messages. If a draft fails validation, is unavailable or exceeds the single-pass limit (550 words or 3,500 UTF-8 bytes), Logios falls back to punctuation. The rewrite request has a 15-second deadline. Live previews can help the fallback, but the rewrite still waits for the full recording.
- **Transcribe While Speaking** is optional and off by default. With server punctuation enabled, Logios starts sending audio to your paired speech server after eight seconds of English dictation. It sends snapshots of the recording so far at increasing intervals. Qwen can punctuate completed sentences while you keep talking. No partial text is pasted. On release the app transcribes the full recording and reuses only validated punctuation for matching sentences. Short recordings and revised sentences may see no speedup. This uses more network and GPU time. Escape cancels pending work and prevents insertion, but audio already sent may have been processed. Mac-only mode never starts previews.
- **Use Nearby Code Names** is off by default. When enabled, Logios can read up to 384 UTF-16 units before an empty selection in the original focused field to match spellings such as `getUserProfile`. It skips detected secure fields. The surrounding text is neither saved nor sent to the server or the language model. Matched identifiers can appear in the final transcript. Some editors do not expose this range.
- **Recent → Polish on Server…** sends the original English transcript through the server editor, even if automatic corrections are off. Local spelling preferences apply after the draft comes back. With no editor pairing, supported Macs offer **Polish on Mac…** instead. This separate draft can reword text. Review it before copying. It never auto-pastes.

## Personalize dictation

Open **Dictionary & Snippets…** in the waveform menu.

- **Dictionary** saves a preferred spelling and comma-separated alternatives. For example, enter “ASUS TUF” and add “Asus stuff, Asus tough”. Matching is case-insensitive, uses whole phrases and favors the longest match. An exact alias also changes a literal use of that phrase. Keep aliases specific.
- **Snippets** expands a spoken shortcut into text, including multiple lines. Say the shortcut by itself. An ordinary sentence mentioning the shortcut stays intact.
- **Recent** shows the speech model. For paired English server dictation it also shows whether Qwen checked punctuation, was skipped or was unavailable, or whether Logios rejected some or all of the draft. A check can reuse punctuation from a matching live preview. Choose **Teach a Spelling…**, select the misheard words, type the correct name and save. Copy the updated preview to use it immediately. This leaves previously pasted text alone. Optionally keep the last ten results in memory until quit.
- **Text → For [app]** sets a style for the frontmost application. **Default** removes the override. **Casual** formats text and drops the final period on short single-sentence messages. **Verbatim** skips the dictionary and snippets.

Dictionary matching happens on the Mac after recognition. The dictionary and snippets stay in a private, plain JSON file at `~/Library/Application Support/Logios Dictation/vocabulary.json`. Avoid storing secrets. New mishearings need their own aliases. No surrounding document is sent to the model.

## Local test samples

**Test Samples → Save Audio and Transcripts** starts a seven-day testing window on this Mac. It is off by default. Turn it off to stop saving immediately, including recordings in progress. **Delete Saved Samples…** removes the saved files after confirmation. Clearing Recent is separate.

Samples contain the full WAV, the raw transcript, the Qwen rewrite draft if available (even rejected drafts), the formatted result, model and timing information, and any transcription error. A failed request can still save audio. Logios skips cancellations, interrupted recordings and expanded snippet text. Samples may contain sensitive speech. They do not include clipboard contents or the surrounding document. Local dictionary spellings and matched names can appear in the formatted result.

The app keeps up to 512 MiB of samples in a private folder under `~/Library/Application Support/Logios Dictation/Test Samples.noindex`. Each `.logiossample` is a binary property list with embedded WAV data, readable by your Mac account and not separately encrypted. The folder is marked to exclude it from backups. Logios removes samples older than seven days at startup, hourly while running and when saving. It removes the oldest files first if storage fills. The samples stay on this Mac. There is no automatic training, sharing or additional network request. Normal server dictation and editing still use your paired server.

Run `Scripts/sample-stats` with Python 3 to check status counts and processing times without printing transcripts.

## Install from source

Use macOS 14 or newer and Xcode with Swift 6. The optional Apple model needs a supporting SDK, macOS 26 or newer and an available on-device model. The app uses system frameworks only. Bring your own [private server](../server). Connect to its tailnet, then use an SSH host you trust.

```sh
Scripts/pair YOUR_SSH_HOST
Scripts/install
```

Pairing copies the service URL, bearer token and public leaf certificate over authenticated SSH into a private directory under Application Support. Only the exact certificate is accepted. Repeat pairing after certificate or token rotation. The app does not change the system trust store. Keep that folder private.

For optional server editing, install [Qwen 3.5 2B](https://huggingface.co/Qwen/Qwen3.5-2B) (Apache 2.0) on the same host with `ollama pull qwen3.5:2b`. Use a trusted SSH alias with a known host key and noninteractive authentication. The server needs curl and local Ollama on port 11434. No additional port needs to be exposed.

```sh
Scripts/pair YOUR_SSH_HOST --editor
```

Pair again without `--editor` to return to the Mac editor. The server editor uses SSH standard input for text and a fixed loopback HTTP request. The client sends no dictionary, surrounding document or clipboard contents. Server-side logging depends on your configuration. Qwen may take a few seconds on first use and stays warm for five minutes after a request. With automatic punctuation on, Logios requests a model warm-up at the start of recording at most once every four minutes. That request contains no audio or text. Self-corrections have a five-second deadline. Punctuation runs in chunks of up to 105 words (160 for spoken lists) with a seven-second deadline per request. If the editor fails, Logios keeps the remaining transcript. Longer recordings can take several seconds to edit. Long or truncated drafts may be unavailable. With the app closed, `open -W "$HOME/Applications/Logios Dictation.app" --args --diagnostics --check-editor` tests a synthetic correction and writes the result in `diagnostics.txt` alongside the pairing files.

The build is ad hoc signed by default. Set SIGN_IDENTITY to a local Apple Development signing identity for more stable permissions after rebuilds. The app installs under ~/Applications and opens immediately. To start at login, add it to Login Items in System Settings.

## Modes

- **Formatted** and **Casual** request verbatim recognition when English is selected. They remove a few isolated hesitations locally while keeping qualifiers like “I mean”. Other languages and Automatic use server cleanup first. Formatted text also handles short repeated starts and spoken commands. Pause before “new paragraph”, “new line” or “bullet point” and follow it with the next phrase. Dutch and Greek equivalents work too. Recognition depends on punctuation. Try “Shopping list, bullet point milk, bullet point coffee”. Use **Copy Before Formatting** if a change was unwanted.
- **Clean** keeps the server cleanup without local formatting. **Verbatim** requests the recognizer’s original output. The app retries a busy server twice before using the configured fallback.
- Mac fallback uses an existing whisper.cpp installation at /opt/homebrew/bin/whisper-cli or /usr/local/bin/whisper-cli with the multilingual ggml-small.bin file in ~/.cache/whisper. It does not have the server's cleanup mode. Mac only keeps audio on the computer. Server only surfaces errors directly.
- A temporary WAV is removed after transcription or cancellation. On launch the app clears abandoned recordings over ten minutes old. Recent text stays in memory. Clipboard copies can be available to other apps and clipboard history. No third-party analytics.

## Checks

```sh
Scripts/check --render
.build/probe server /path/to/fixture.wav nl --format
.build/probe server /path/to/fixture.wav en --format --2b
.build/probe mac /path/to/fixture.wav
```

Use a 16 kHz mono PCM WAV for the probe. It prints results to the terminal, so use test audio. Tests cover shortcut timing, Fn chords, multilingual formatting, clipboard restoration, English corrections, context safeguards, multipart options, silent responses and Unicode. Check physical Fn behavior, microphone input, permissions and pasting interactively in your preferred editor.

## License

MIT for this repository's code. Apple frameworks, the optional [whisper.cpp](https://github.com/ggml-org/whisper.cpp) binary and [Whisper weights](https://github.com/openai/whisper) are external. No signing material, recordings, weights or service credentials belong in the repository.

## Optional editor benchmark

After running `Scripts/check`, run `.build/context-tests --live-editor` to send two sets of 16 synthetic English transcripts to your paired editor. The first set was used for prompt tuning. The second was held out for model comparison. Some local rules were improved after evaluating both sets. These are exact text matches, not a measure of microphone recognition accuracy.
