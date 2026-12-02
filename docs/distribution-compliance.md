# FP-055 — Public packaged-distribution compliance

Status: in progress, 2026-12-02. Source baseline 6d768ed. Technical compliance planning, not legal certification or a license grant. Public packaging remains blocked pending artifact-specific permission and fulfillment of applicable obligations. Existing exact approved trusted-local deployment remains unchanged.

## Distribution scope and proposed first release

The maintainer selected prebuilt installers and Docker images on 2026-12-02, with local-first single-user operation. The following narrower release sequence is a proposal, not yet a maintainer decision:

| Artifact | Proposed scope | Status |
| --- | --- | --- |
| Source checkout | Existing original MIT code, operator obtains dependencies independently | Existing scoped workflow, not blanket clearance |
| Prebuilt OCI images | Studio and Worker, Linux ARM64 first; official PostgreSQL obtained separately by operator | Pending distribution clearance and canonical release build |
| Desktop installer | macOS Apple Silicon first, installer architecture undecided | Pending clearance, installer design and native regression |
| Linux AMD64, Windows, Intel Mac and other native installers | Later, only after platform-specific qualification | Not in proposed first release |

Do not bundle Ollama runtime, LLM weights, Kokoro/voice or Whisper model files in the first proposed artifacts; use explicit independently obtained downloads with verified versions/hashes, notices and acquisition terms. No automatic implication that downloads are permitted. Do not redistribute Docker Desktop or a mirrored PostgreSQL image in this proposal. Current Dockerfile is a development/local deployment build, not a minimized distributable inventory.

Commercial model remains undecided. Recommend free downloadable application initially (optional donations considered separately), with commercial creator output subject to applicable terms; no paid installer, subscription, embedded license key or vendor fee commitment until maintainer decision and written rights clarification. Paid distribution, optional donations, operator licensing obligations and future monetization must be addressed explicitly rather than assumed. Existing MIT rights in original code remain unchanged.

## Remotion version-specific review

Inspected 2026-12-02:

- [Tagged v4.0.547 LICENSE.md](https://github.com/remotion-dev/remotion/blob/v4.0.547/LICENSE.md), Git blob b0ad889f2b3eaee020de507ca6e98f1f1b664c9d, retrieved through GitHub. Eligible individuals and small organizations may create media commercially or noncommercially; restriction on selling, renting or relicensing derivatives remains. No express packaged FramePilot redistribution grant identified in this text. Previously recorded installed native license notices share SHA-256 53e92b6560f26f9d913a8ac97e4861e013c99ee9164fa0b11c25d8a02672fc09; exact tagged file byte comparison with installed notices still pending.
- [Published v4 terms](https://www.remotion.dev/docs/terms-4-0): software license controls the scope of distribution rights; service resale restrictions also apply where relevant. Do not infer a packaged redistribution right from general use permission.
- [Current FAQ](https://www.remotion.dev/docs/license/faq), last updated 2026-12-01, and [pricing](https://www.remotion.dev/pricing): free eligibility for qualifying individuals/small teams; prompt-to-video tools classified under Automators where paid licensing is required. Advertised Automators pricing USD 0.01/render, USD 100/month minimum; not a quote or confirmed requirement for this project.
- [Upcoming v5 terms](https://www.remotion.dev/docs/terms), explicitly applicable upon v5 release: native application distribution provision subject to an abstraction layer, licensing/reporting requirements and specified post-maintenance Company License obligations. Direct access to Remotion code implicates end-user licensing. The FAQ describes upcoming mandatory telemetry for Automators with a reporting alternative requiring clarification. These terms are not the installed v4 license and do not establish permission for accessible Docker images. No upgrade or telemetry change proposed as an automatic solution.

Repository manifests use remotion, @remotion/player and @remotion/cli 4.0.547; CLI operationally required for rendering, despite devDependency declaration. Studio and Worker images contain workspace dependencies; actual shipped inventory must include the installed Remotion packages, compositor/native encoder and bundled browser dependencies. FramePilot exposes typed storyboard data and trusted React/SVG components, not arbitrary Remotion code upload; publicly available original source and container filesystem accessibility are distinct from an editor abstraction layer.

## Vendor questions — not yet sent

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
