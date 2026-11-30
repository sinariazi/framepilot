# Creator workspace (FP-050)

Slice 1 separates Script, Media, Preview and Export within the existing project route. The stage buttons show revision-scoped summaries; project history remains available independently of a prepared revision. Initial selection derives from durable revision state. The creator can choose another stage without remounting the draft editor, media preparation or render controller. Revision selection and project refresh retain the existing discard confirmation. Approval advances to Media. Script-edit links navigate to Script.

The preview player intentionally unmounts on leaving Preview, so playback stops and its playhead resets. Existing native audio elements require a separate playback review; hidden controls remain mounted. The project brief and revision list are collapsible. No API, schema, database or worker changes. This is stage consolidation, not a new timeline editor. Shared scene selection and richer timeline remain later slices.

Acceptance pending: five selector tests plus workspace checks, and real browser navigation with unsaved edits, active generation/media/render jobs, caption edits, approved revision forks, history and narrow viewports.
