# FP-060 — cinematic quality first

Decision (2026-12-11): the owner prioritizes sophisticated character animation and cinematic documentary quality over autonomous production, throughput, Studio/Worker integration and channel expansion. Preserve the verified 70-second authored psychology film as the comparison baseline. This plan supersedes the autonomous-authoring priority in earlier records; do not erase those records.

## Target

Create one genuinely polished private reference film, using professional tools and manual/assistant-directed craft as necessary. Keep additional software, asset and inference spending at zero unless the owner explicitly approves a change. Existing electricity, hardware time and included agent usage are not unlimited or free in an absolute sense. No publication or deployment.

## Tool selection

- Primary character and cinematic production: [Blender](https://www.blender.org/features/animation/), native Apple Silicon, preferably a compatible supported LTS release; verify installed version and rig compatibility first. EEVEE for blocking/preview and either EEVEE or Cycles/Metal for final look after representative image and render-cost comparison. Do not force Docker CPU rendering for trusted authored Blender work. Use a separate job workspace; do not run untrusted scripts or enable auto-execution globally.
- Character: [Snow v4](https://studio.blender.org/characters/snow/v4/) first candidate, [Rain v4](https://studio.blender.org/characters/rain/v4/) alternative. Both are published CC-BY rigs; preserve the required Blender Foundation credit and exact downloaded version/license. Inspect actual rig controls and any embedded scripts before executing them. Use the existing rig rather than building a new skeleton from scratch; if compatibility or artistic fit fails, choose another reviewed production rig.
- Performance: rig controls, IK/FK, facial expressions, gaze, blink, hand contact, anticipation, weight transfer and polish; [Mixamo](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) optional body-motion reference/library, not an automatic facial or acting solution. No need for cloud mocap in the first shot; use hand-keyed acting and reference. Local mocap can be evaluated only if it improves the actual performance.
- Environment: [Poly Haven](https://polyhaven.com/license) CC0 models, materials and HDRIs where compatible with art direction; original props where needed. Asset files remain outside git unless reviewed and deliberately adopted; retain source, exact hashes and attribution. Avoid random paid/free-tier asset acquisition or synthetic photorealism that clashes with the selected character.
- 2D and abstraction: Blender Grease Pencil / layered compositing, Remotion or Manim where the subject calls for it. No persistent presentation header or slide counter in cinematic scenes. OpenMontage Atelier remains a creative planning reference, not a mandatory renderer.
- Finishing: Blender compositor and existing measured FFmpeg narration/assembly/mastering; [DaVinci Resolve Free](https://www.blackmagicdesign.com/products/davinciresolve) is an optional manual editorial, grading and Fairlight/Fusion tool. Use existing Kokoro narration at first. Original recorded Foley or individually reviewed CC0/CC-BY [Freesound](https://freesound.org/help/faq/) assets for phone vibration, paper, chair, room tone; no unreviewed music or copyrighted samples.
- Reference process: [Blender Studio animation workflow](https://studio.blender.org/tools/artist-guide/shot-production/animation), [lighting workflow](https://studio.blender.org/tools/pipeline-overview/shot-production/lighting). These demonstrate professional workflows, not automatic quality guarantees.

## First production: The Unfinished Report

Use the existing psychology subject and exact retained 239-frame opening narration for a matched creative comparison; later rebuild the full 70-second film, not just a collection of unrelated clips. Preserve the baseline files and source. The first sequence is an actual intended film opening, not a generic rig walk-cycle benchmark.

Art direction: stylized cinematic 3D with a warm late-afternoon workspace, a quiet human performance, motivated window light, restrained cool phone light, wood/paper/fabric material contrast, depth, and a consistent palette. No visible title or numbered slide header. Keep captions as readable optional/burned review layer, not a permanent opaque presentation bar. The acting, not text, should convey distraction.

Shot design, provisional 30 fps total 239 frames (refine to the retained measured speech boundaries, do not claim word-level alignment):
- Frames 0–54: medium-wide establishing shot, character settles at desk, attends to report, deliberate posture and weight.
- Frames 55–119: motivated notification; eyes lead head, hand anticipates reach, expression changes. Screen lights without the phone sliding.
- Frames 120–180: closer over-shoulder/insert; fingers contact the device, controlled pickup or interaction, visible scroll with screen content responding to gesture.
- Frames 181–238: cut to unfinished report and distracted expression; composition establishes the passage of time without relying on title cards.

These are draft cut ranges, not yet rendered or approved; fit the exact narration cue clock after checking retained timing. Keep character/prop identity, screen direction, eyelines, hand contacts and light consistent across cuts. Design camera focal length, distance, focus and movement per shot, not universal zoom. Use intentional quiet holds where appropriate. Sound design should enhance the action while preserving spoken intelligibility and original speech timing.

## Quality gates (no speed or autonomy pressure)

1. Acquire official Blender and exact rig files; inspect compatibility, controls, materials, license, local RAM/GPU/storage. Retain source files and version/asset receipt. Do not make a new custom engine.
2. Approve an actual lit hero frame with believable character, environment, material depth, composition and color. Select final render engine based on look and measured representative performance.
3. Block the actual opening with distinct poses and timing; refine hand contact, gaze, body weight, facial acting and screen response. Review a motion preview, then render the finished opening, not a standalone generic test animation.
4. Edit, grade and add subtle grounded sound design. Compare against the old 239-frame opening with unchanged narration; review moving video as well as stills. Fix visible animation or continuity failures rather than optimizing motion statistics.
5. Produce and review the complete cinematic 60–90 s film. Require shot-specific acting, coherent lighting and camera geography, narrative clarity, intentional transitions, no visible clipping/foot sliding/hand penetration, readable captions, verified media and dialogue-forward sound. Owner's subjective visual acceptance is necessary; no arbitrary percentage or promise of studio quality.

Keep approved scene files, rig/asset receipts, animation curves, reference images, rendered frames, editable timeline and final master. For expensive renders use independently retained frame sequences so interruption does not discard completed work. 1080p30 initially; do not sacrifice craft to 4K. The present Mac's sustained render speed and memory capacity are unknown until a representative shot is rendered.

## Deferred

Autonomous direction, model selection/benchmarking, generated-code orchestration, multi-channel expansion, additional renderer integration and production deployment are paused until the owner accepts the reference film. The existing private reference films and qualified runtime remain unchanged. No paid providers or native execution of unreviewed generated code. No rights or publication approval implied by tool availability. Native Blender and rig acquisition/compatibility, actual film performance and final quality are pending; this is a production plan, not a completed cinematic implementation.

## First native look-development implementation

Snow v4.2 acquired with the full texture archive; source SHA-256 `80fd0a81bca90f0efdcdcb98422df0e198ae57f4a1c239e13fb795922779b1fc`. Local Blender 5.3.1 build `6dba84d904e6` opens the file with autoexec disabled; META-Snow 396 bones, RIG-Snow 1494 bones, 51 meshes including helper/widget objects, 18 materials, 25 listed image datablocks including four UDIM sets, embedded cloudrig.py (3225 lines), ReadMe.txt (17), snow_post_generation.py (74). Apple M4 8-core GPU detected as Metal, 16 GB unified memory, last available disk 21 GiB. Successful file load is not rig/render qualification. `49d25d0`/`5d5a632` add `experiments/cinematic/snow_lookdev.py`: verify pinned rig/texture roster, export inert embedded source and exact control inventory, build an editable original workspace with desk/chair, report/phone, window, shelving, motivated lighting and a cinematic portrait camera; render one native Cycles Metal 1080p look-development still with 64 samples and denoising. Preserve original pose and source bytes, no autoexec, no TTS/AI, no publication. Original-pose portrait deliberately does not establish seated performance, hand contact or final composition; inspect hero image and rig inventory before posing. Native rendering and quality pending local execution.

The Snow credit is Snow Rig (CC) Blender Foundation | studio.blender.org. The selected installed version is 5.3.1; do not reinstall unless an actual incompatibility is found.

## Native look-development render result

Native Snow look-development at `a65f0a4` completed locally: `~/.local/share/framepilot/cinematic/jobs/fp060-lookdev-AJIPqCYM`. Blender 5.3.1, Apple M4 8-core Metal GPU, Cycles 64 samples/denoising, 1920x1080, render 115.332 s. Reported scene SHA-256 `feb38bf46dd6b389d53e3c40145fb57364570492f728cf1215673801c408b42e`, image `b0c12203c27e5ed6a9e2be9d22b64f51b6c0c7481ac5bb101995d83efea26718`. Zero reported invalid drivers; embedded scripts disabled; original source SHA verified unchanged. Disk 19 GiB before render. Material/World use_nodes deprecation warnings only, no failure. Native render PASS per operator log; original-pose hero image and full rig/stage inventories not supplied for independent review. Seated performance, physical contact and creative approval remain pending. A single-frame linear extrapolation for 2100 frames is about 67.3 hours; not an animation benchmark. Review actual image before modifying art direction, inspect exact controls before posing, then evaluate EEVEE preview and final Cycles quality without lowering creative target. Do not rerun this still or regenerate speech.
