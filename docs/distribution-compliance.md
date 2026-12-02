# FP-055 — Public packaged-distribution compliance

Status: deferred by maintainer, 2026-12-02; public packaged distribution not cleared. Source baseline 6d768ed. Technical compliance planning, not legal certification or a license grant. Public packaging remains blocked pending artifact-specific permission and fulfillment of applicable obligations. Existing exact approved trusted-local deployment remains unchanged.

## Historical distribution plan — deferred

The maintainer explicitly confirmed on 2026-12-02: platforms recommended (macOS Apple Silicon installer and Linux ARM64 Studio/Worker OCI images), commercial model free (free application with optional donations), rendering strategy conditional (retain Remotion only if redistribution terms are acceptable). Local-first, single-user scope retained. This is approval of the release strategy, not permission to distribute or a commitment to buy a license.

| Artifact | Approved target scope | Status |
| --- | --- | --- |
| Source checkout | Existing original MIT code, operator obtains dependencies independently | Existing scoped workflow, not blanket clearance |
| Prebuilt OCI images | Studio and Worker, Linux ARM64 first; official PostgreSQL obtained separately by operator | Pending distribution clearance and canonical release build |
| Desktop installer | macOS Apple Silicon first, installer architecture undecided | Pending clearance, installer design and native regression |
| Linux AMD64, Windows, Intel Mac and other native installers | Later, only after platform-specific qualification | Deferred beyond first release |

Do not bundle Ollama runtime, LLM weights, Kokoro/voice or Whisper model files in the first proposed artifacts; use explicit independently obtained downloads with verified versions/hashes, notices and acquisition terms. No automatic implication that downloads are permitted. Do not redistribute Docker Desktop or a mirrored PostgreSQL image in this proposal. Current Dockerfile is a development/local deployment build, not a minimized distributable inventory.

The approved commercial model is free download with optional donations, with creator output subject to applicable rights. No paid installer, subscription, embedded license key or vendor fee commitment. Confirm that the proposed donation mechanism and operator eligibility are compatible with all relevant licenses; free distribution is not an exemption from copyright, patent or license obligations. Existing MIT rights in original code remain unchanged. The separate-download boundary above remains a technical recommendation, not an independently approved final package manifest.

## Remotion version-specific review

Inspected 2026-12-02:

- [Tagged v4.0.547 LICENSE.md](https://github.com/remotion-dev/remotion/blob/v4.0.547/LICENSE.md), Git blob b0ad889f2b3eaee020de507ca6e98f1f1b664c9d, retrieved through GitHub. Eligible individuals and small organizations may create media commercially or noncommercially; restriction on selling, renting or relicensing derivatives remains. No express packaged FramePilot redistribution grant identified in this text. Previously recorded installed native license notices share SHA-256 53e92b6560f26f9d913a8ac97e4861e013c99ee9164fa0b11c25d8a02672fc09; exact tagged file byte comparison with installed notices still pending.
- [Published v4 terms](https://www.remotion.dev/docs/terms-4-0): software license controls the scope of distribution rights; service resale restrictions also apply where relevant. Do not infer a packaged redistribution right from general use permission.
- [Current FAQ](https://www.remotion.dev/docs/license/faq), last updated 2026-12-01, and [pricing](https://www.remotion.dev/pricing): free eligibility for qualifying individuals/small teams; prompt-to-video tools classified under Automators where paid licensing is required. Advertised Automators pricing USD 0.01/render, USD 100/month minimum; not a quote or confirmed requirement for this project.
- [Upcoming v5 terms](https://www.remotion.dev/docs/terms), explicitly applicable upon v5 release: native application distribution provision subject to an abstraction layer, licensing/reporting requirements and specified post-maintenance Company License obligations. Direct access to Remotion code implicates end-user licensing. The FAQ describes upcoming mandatory telemetry for Automators with a reporting alternative requiring clarification. These terms are not the installed v4 license and do not establish permission for accessible Docker images. No upgrade or telemetry change proposed as an automatic solution.

Repository manifests use remotion, @remotion/player and @remotion/cli 4.0.547; CLI operationally required for rendering, despite devDependency declaration. Studio and Worker images contain workspace dependencies; actual shipped inventory must include the installed Remotion packages, compositor/native encoder and bundled browser dependencies. FramePilot exposes typed storyboard data and trusted React/SVG components, not arbitrary Remotion code upload; publicly available original source and container filesystem accessibility are distinct from an editor abstraction layer.

## Vendor questions — prepared, not yet sent

Request a written response covering v4.0.547 and any recommended future license separately:

1. May FramePilot distribute original MIT-licensed source and prebuilt local Studio/Worker OCI images and native desktop installers that bundle unmodified Remotion, Player, CLI, renderer and compositor components?
2. Does free distribution, optional donations or paid distribution alter the permission? Which party must hold which license: maintainer, end user, or both? How does end-user team size and access to source/container files affect eligibility?
3. Is the typed storyboard/manifest interface sufficient for the required abstraction, including when source is public and container filesystem files can be inspected? Are additional contractual terms or notices required?
4. Can a fully local application avoid mandatory network telemetry and central metering, using an approved offline alternative if needed? What costs, usage counting and maintenance/end-of-distribution obligations apply under v4 versus v5?
5. Does an operator-side installation directly from the official package registry (not repackaged by FramePilot) change the requirements? What attribution and third-party binary distribution restrictions must be retained?

No vendor contact, purchase or written permission has yet been obtained. If permission is not available on acceptable terms, assess a compliant independently installed renderer or replacement architecture; do not strip license notices, disable required reporting, or evade licensing. Verify preview/render/caption/audio/cancellation and historical persistence regressions for any replacement.

## Remaining release gates

| Area | Required evidence |
| --- | --- |
| Actual artifact inventory | Canonical exact platform builds, filesystem manifest, package inventory and artifact-specific SBOM including all bundled native binaries and notices |
| FFmpeg/codecs | Exact build flags/license and separate compositor inventory; corresponding-source delivery and patent analysis by jurisdiction and distribution model |
| Speech runtime | Kokoro wrapper and phonemizer integration review, eSpeak loader 0.2.4 wheel provenance, embedded libraries/data and corresponding source/notices |
| Models and voices | Exact acquisition and redistribution conditions, converted assets, attribution, checksums and user-facing instructions |
| Fonts and visuals | Actual shipped font packages and exceptions; existing maintainer-confirmed original icon/fixture rights evidence |
| Other dependencies | Debian, Node, Chromium, Python, JS, native libraries and copyleft/notice obligations; no reliance solely on scanner metadata |
| Release integrity | Canonical build, artifact verification/signing, renewed security review and FP-035 release acceptance |

Current Scout SBOMs and installed native inventories are reference evidence, not final release artifact inventories. No new builds required for this initial documentation slice. No release authorization until blocking issues are resolved or affected artifacts excluded, and maintainer review with qualified advice where needed is complete.

## Slice 2 — Evidence and decision workstream (2026-12-02)

### Remotion vendor clarification

Official [contact page](https://www.remotion.dev/contact) invites licensing-specific questions by email; the [license FAQ](https://www.remotion.dev/docs/license/faq) publishes hi@remotion.dev for license enquiries involving custom arrangements. The FAQ dated 2026-12-01 permits eligible free-license operators to automate rendering and identifies prompt-to-video applications as Automators where paid licensing is required. It distinguishes v4 server-side telemetry from planned v5 accountability requirements. The [v4 terms](https://www.remotion.dev/docs/terms-4-0) explicitly identify the v5 launch as a future replacement of those terms. The [upcoming v5 terms](https://www.remotion.dev/docs/terms) address desktop abstraction, end-user code access and continuing licensing requirements. Neither the free-license FAQ nor the later desktop clause settles the approved public OCI-image scope on its own. Obtain a written answer to the questions above for the approved free/donation model and both artifact types. No email sent, purchase authorized or permission received. Continue the independent component inventory while the vendor decision is pending; if terms are unsuitable, present a compliant alternative and cost/quality trade-offs before changing renderer.

### FFmpeg and compositor evidence

The [FFmpeg legal guidance](https://ffmpeg.org/legal.html) distinguishes LGPL builds from GPL-enabled builds and emphasizes exact corresponding source. Its LGPL checklist is not sufficient by itself for the observed GPL-enabled runtime. Remotion's [acknowledgements](https://www.remotion.dev/docs/acknowledgements) also identify its bundled FFmpeg as GPLv2+ and link source/build information; [binary-directory documentation](https://www.remotion.dev/docs/options/binaries-directory) describes platform compositor packages. Collect actual installed system FFmpeg/ffprobe versions, build configuration, license output and file fingerprints separately from the compositor's package version, file inventory and any bundled FFmpeg/native library evidence. The current published acknowledgements do not establish which exact source revision built the installed 4.0.547 binaries. Record exact Debian binary/source versions and copyright notices; map corresponding source including packaging patches/build inputs to each distributed binary. For final release, provide a compliant source delivery mechanism and accessible license/attribution notices beside downloadable binaries; review obligations of GPL/LGPL/MPL components and any combined works with qualified advice. Do not rely solely on upstream links or the Dockerfile. H.264/AAC patent permissions are separate from software licensing, including for no-charge distribution; territory and use-case assessment remains unresolved. No codec change or legal clearance claimed.

### Speech and model evidence

The [exact eSpeak loader 0.2.4 PyPI release](https://pypi.org/project/espeakng-loader/0.2.4/) describes native platform wheels and provides file hashes without published provenance attestations. GitHub matching tag refs inspected on 2026-12-02 returned v0.1.0, v1.51 and v1.52, but no v0.2.4 tag; this is a provenance gap, not proof the corresponding source is unavailable. The loader's repository-level MIT notice does not by itself cover the embedded eSpeak NG library or voice data; [eSpeak NG upstream](https://github.com/espeak-ng/espeak-ng#license-information) declares GPL-3.0-or-later with additional notices. Collect actual Python dist-info files, wheel inventory, loader-selected library/data paths, native binary hashes and installed notices in both qualified Linux ARM64 images and the native environment. Determine exact upstream source revision, modifications, data licenses and source availability. Compare against exact platform wheel hashes from PyPI, without installing or upgrading. If correspondence remains unestablished, obtain upstream clarification or assess a verifiable source-built/system speech dependency and requalify audio, captions and both target platforms. A separate process boundary alone does not resolve every copyleft question.

Keep the three media model files as explicit upstream downloads for this proposed package design. Existing checksums in model-checksums.sha256 and acquisition instructions in local-speech.md/caption-alignment.md are the starting point; verify exact converted model and voice release terms, upstream attributions and acquisition rights before shipping instructions as part of a release. Ollama and its models remain independent installations; no automatic download, mirror or model bytes added to the package in this slice.

### Evidence collection boundary

Use read-only, network-disabled disposable containers of the exact approved Studio and Worker indexes from FP-054/FP-053, and native read-only package inspection. No production mounts, credentials, private media or model/font file bytes copied or published. Compare actual installed Remotion notices against the exact upstream tagged license bytes (retain hashes), inspect system and compositor FFmpeg, Debian source-package/version identifiers and copyright notices, Python metadata and loader-selected native library/data, and fonts. Private evidence belongs under ignored tmp/licensing. Record failures or unavailable fields instead of treating metadata gaps as permission. This is reference evidence only; final release artifacts still need their own complete inventories, notices and corresponding source, security reassessment and qualified review.

## Scope decision — personal local use only (2026-12-02)

The maintainer stated that the application will not be shared with anyone for now and will be used personally only; continued use of Remotion is accepted for this limited purpose. The installed v4.0.547 Free License provides eligible individuals permission to create videos and images, including commercial creation subject to its terms. This is not a vendor redistribution authorization, an unrestricted output-rights assurance or a determination for employer/client use. Retain the current renderer and installed notices. Do not contact the vendor, purchase a license, change renderer or publish installers/images as part of this deferred task. Preserve the earlier macOS ARM64/Linux ARM64 free/donation distribution plan and vendor questions as historical planning for future review; no active distribution authorized. Existing original source repository visibility and MIT license unchanged; no third-party package redistribution added.

Maintainer native evidence: upstream tagged license SHA-256 53e92b6560f26f9d913a8ac97e4861e013c99ee9164fa0b11c25d8a02672fc09; 24 installed Remotion namespace package records at 4.0.547, eleven LICENSE.md exact matches and thirteen REVIEW. This resolves byte correspondence for the eleven matching notices only, not the other packages or entire artifact. Private evidence tmp/licensing/fp055-remotion-o488vdlk. Container license collection did not print its completion marker or evidence summary; no success or cause established. Preserve any partial logs. Local formatting change prevented fast-forward pull; formatting passed on earlier checkout, synchronization pending.

FP-055 remains unchecked and deferred in the tracker. Artifact redistribution, corresponding-source delivery, codec/patent assessment, wheel provenance, converted models/voices, actual shipped-file inventory and complete notices remain outstanding for future distribution. Do not equate personal use with clearance of those issues. FP-035 may proceed with private local setup and qualification; FP-055 remains mandatory for public packaged distribution, and no release publication is authorized. Reopen this task before sharing an application package or image, or otherwise expanding the distribution scope; reassess licenses upon material changes.
