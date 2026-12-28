# Logios licensing and distribution

Reviewed on 28 December 2026 for the source ZIP and the versions declared in this repository. This inventory covers the source package and direct integrations. Check the exact artifacts again before publishing built images, signed apps, weights or a hosted product.

## Source ZIP

- The original Logios platform code uses [Apache 2.0](LICENSE). Keep the [NOTICE](NOTICE) credit to ADAM DAG. Follow [section 4](https://www.apache.org/licenses/LICENSE-2.0#redistribution) when distributing copies or changes. The visible creator label is a design choice. Apache 2.0 allows other ways to carry attribution.
- The combined Mac app also includes [Typo Bouncer components](dictation/mac/Vendor/TypoBouncer/README.md) under [MIT](dictation/mac/Vendor/TypoBouncer/LICENSE). Its license travels with the app. The original [Mac](dictation/mac/LICENSE), [mobile](dictation/mobile/LICENSE) and [server](dictation/server/LICENSE) dictation code keeps its MIT licenses and copyright notices.
- [Third-party notices](THIRD_PARTY_NOTICES.md) include [Lobe Icons](https://github.com/lobehub/lobe-icons/blob/master/LICENSE) and the [Flutter templates](https://github.com/flutter/flutter/blob/master/LICENSE). Provider names and marks remain subject to their owners’ rights.
- The ZIP includes source, configuration templates and dependency manifests. It excludes populated volumes, runtime dependencies, Docker images and model weights. The optional FreeScout reader operates against a separate existing install. No FreeScout distribution is included.

## Publishing Logios with optional n8n support

The free Logios source package includes a Compose reference and integration code. It contains no copy of n8n. The owner chooses Automations, pulls the upstream image directly, sets up a separate n8n account and runs the editor on their own host. Logios reads workflow status when authorized. Backups stay on the owner’s host. Keep private data, backups, images and keys out of all releases.

Describe Logios as open source and n8n as an optional, separately licensed integration. The Apache license on Logios does not grant rights to n8n. Under [n8n’s licensing guidance](https://support.n8n.io/article/can-i-use-your-license-for-my-use-case), installing on the user’s own server is permitted. Hosting n8n for others, white-labeling it or giving external customers workflow authoring access on your instance, including through an agent or API, requires separate commercial terms. Check with n8n before offering such a service or distributing an appliance. Do not remove upstream notices.

## Packaged notices

The native iPhone app and the combined Mac app include `LICENSE`, `NOTICE` and `THIRD_PARTY_NOTICES.md`. These cover the platform and attribution for assets such as the provider icons. The Flutter recorder is a separate app.

On macOS, select Logios in Applications and choose **Show Package Contents → Contents → Resources**. The Mac app also carries the MIT terms in `Dictation license.txt` and `Typo Bouncer license.txt`. The dashboard notices are in `Rust licenses.txt`, `Frontend licenses.txt` and `Font license.txt`.

The Rust dashboard ZIP and Docker image include notices for the selected target’s Cargo dependencies, browser packages and DejaVu fonts. The Linux image stores these under `/usr/share/doc/logios`. Retain the notices with the corresponding copies. The web build checks for missing license text, including [react-remove-scroll-bar](https://github.com/theKashey/react-remove-scroll-bar/blob/v2.3.9/LICENSE), whose 2.3.9 npm package includes its MIT notice.

For crates that offer Apache 2.0 as an independent alternative, the Rust notice generator selects that license. It flags a missing license file if that choice is unavailable. The legacy Deno build points to the corresponding source for MPL components. [MPL distribution guidance](https://www.mozilla.org/en-US/MPL/2.0/FAQ/) applies to covered files, including any local changes. Keep a matching source archive or working source link with any binary distribution. Check the actual build, its architectures and the availability of those links each time.

## What the installer fetches

The optional app profiles refer to separate publisher images by tag and manifest digest. The user's Docker engine retrieves them directly. Logios does not mirror them or include them in the ZIP. These app code licenses do not cover every component of a container. Review the exact version, layers and notices before redistributing any image, including a preloaded appliance.

| Component | Terms and practical implications |
| --- | --- |
| Gitea 28.5.0 rootless and Uptime Kuma 2.5.13 | [Gitea](https://github.com/go-gitea/gitea/blob/main/LICENSE) and [Uptime Kuma](https://github.com/louislam/uptime-kuma) use MIT. Preserve their copyright and license notices when copying the software. |
| Home Assistant Container 2026.12.3 | [Home Assistant Core](https://github.com/home-assistant/core) uses Apache 2.0. Preserve applicable notices and check integration dependencies and branding separately. |
| Restic 0.18.1 | [BSD 2-Clause](https://github.com/restic/restic). Preserve the copyright, terms and disclaimer when redistributing. |
| Vikunja 2.7.0 | [GNU AGPL](https://github.com/go-vikunja/vikunja/blob/main/LICENSE). Logios calls a separate, unmodified server over its API. If distributing the server, meet applicable corresponding source obligations. Under section 13, modified versions must offer their corresponding source to users interacting remotely. A separate [Node container](https://github.com/nodejs/node/blob/main/LICENSE) initializes the data volume permissions. |
| n8n 3.6.8 | [Sustainable Use License and enterprise exceptions](https://github.com/n8n-io/n8n/blob/n8n%403.6.8/LICENSE.md). This optional service is source-available. Personal and internal use are covered by the community terms. Distribution under those terms must be free and noncommercial. Review separate permissions before selling access or bundling n8n commercially. Omit `automation` to skip it. |
| Hermes Agent and Ollama | [Hermes v1.0.8](https://github.com/NousResearch/hermes-agent/blob/v1.0.8/LICENSE) and [Ollama 0.13.5](https://github.com/ollama/ollama/blob/v0.13.5/LICENSE) publish their own code under MIT. Container layers and provider accounts have separate terms. |
| Starter models | [Qwen3 4B Instruct](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507) and [Qwen3-VL 2B](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct) have Apache 2.0 model cards. Check the model license before selecting any alternatives. |
| Speech | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) and [Whisper base](https://huggingface.co/Systran/faster-whisper-base/tree/ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66) use MIT. Check [PyAV](https://pypi.org/project/av/19.1.0/) and the [FFmpeg build](https://www.ffmpeg.org/legal.html) when packaging binaries. The separate [GPU installation](dictation/server/README.md#dependencies) downloads its own runtime, libraries and models. |
| Dashboard | The [npm lockfile](package-lock.json) records the package terms. The build emits browser notices under About Logios. Preserve server package notices as well. Distribution of [web-push](https://github.com/web-push-libs/web-push) or the resvg bindings requires attention to [MPL 2.0 source availability](https://www.mozilla.org/en-US/MPL/2.0/). Keep [DejaVu font notices](https://github.com/dejavu-fonts/dejavu-fonts/blob/master/LICENSE) with copies of the fonts. |
| Native clients | The [Flutter lockfile](dictation/mobile/pubspec.lock) pins plugin versions. Include the Flutter and plugin notices in shipped builds. Review platform SDK, signing and store terms for each distribution channel. |

For a public source release, verify ownership of original code and artwork, keep these notices with the archive and check the release for secrets. For a binary release, inventory the final runtime libraries and image layers, preserve notices, and provide corresponding source or source access where required. A source review alone cannot clear every future binary or hosted use.
