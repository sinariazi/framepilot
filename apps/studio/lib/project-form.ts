import {
  CreateProjectRequestSchema,
  productionVisualBrief,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  type CreativeBrief,
  type Theme,
  type VisualSource,
} from "@framepilot/schemas";

export const defaultTheme: Theme = {
  schemaVersion: 1,
  id: "minimal-ink",
  name: "Minimal Ink",
  background: "#F5F2EA",
  foreground: "#202020",
  accent: "#285C75",
  font: "sans",
};
export const themes: readonly Theme[] = [
  defaultTheme,
  {
    schemaVersion: 1,
    id: "midnight",
    name: "Midnight",
    background: "#172033",
    foreground: "#F4F6FA",
    accent: "#A99BF8",
    font: "sans",
  },
  {
    schemaVersion: 1,
    id: "paper",
    name: "Warm Paper",
    background: "#FFF4DD",
    foreground: "#3D3027",
    accent: "#9A4B24",
    font: "serif",
  },
];
export const visualSourceOptions = [
  {
    id: "technical-artwork",
    label: "Standard technical artwork",
    description: "Supported official and generic architecture icons.",
  },
  {
    id: "characters",
    label: "Characters and everyday objects",
    description:
      "Existing stick-figure poses, emotions and supported actions with props.",
  },
  {
    id: "illustrated-storytelling",
    label: "Illustrated storytelling",
    description:
      "Reusable expressive person, brain, clock, browser and server compositions. Scene-level appearance, not custom image generation.",
  },
  {
    id: "diagrams",
    label: "Programmatic diagrams",
    description:
      "Conceptual relationships, processes and mechanisms without standard artwork.",
  },
  {
    id: "charts",
    label: "Charts and graphs",
    description: "Illustrative data; values require human review.",
  },
  {
    id: "whiteboard",
    label: "Whiteboard and comparisons",
    description: "Processes and qualitative comparisons.",
  },
  {
    id: "typography",
    label: "Typography and takeaways",
    description: "Animated titles, statements and original takeaways.",
  },
] as const satisfies readonly {
  id: VisualSource;
  label: string;
  description: string;
}[];

export type ProjectFormValues = {
  title: string;
  topic: string;
  audience: string;
  tone: CreativeBrief["tone"];
  duration: string;
  orientation: "landscape" | "portrait";
  instructions: string;
  themeId: string;
  language: "en" | "en-US";
  visualSources?: VisualSource[];
  technicalDocumentary?: boolean;
};
export const initialProjectForm: ProjectFormValues = {
  title: "",
  topic: "",
  audience: "",
  tone: "educational",
  duration: "30",
  orientation: "landscape",
  instructions: "",
  themeId: defaultTheme.id,
  language: "en",
};
export function buildProjectRequest(
  values: ProjectFormValues,
  savedTheme?: Theme,
) {
  const theme = savedTheme ?? themes.find((item) => item.id === values.themeId);
  const result = CreateProjectRequestSchema.safeParse({
    title: values.title.trim(),
    brief: {
      schemaVersion: 1,
      topic: values.topic.trim(),
      audience: values.audience.trim(),
      tone: values.tone,
      language: values.language,
      targetDurationSec: Number(values.duration),
      format:
        values.orientation === "portrait"
          ? { width: 1080, height: 1920, fps: 30 }
          : { width: 1920, height: 1080, fps: 30 },
      themeId: values.themeId,
      ...(values.technicalDocumentary
        ? { documentaryVisualPolicy: TECHNICAL_DOCUMENTARY_VISUAL_POLICY }
        : {}),
      ...(theme?.visualStyle ? { visualStyle: theme.visualStyle } : {}),
      ...(theme?.visualStyle === "psychology-cartoon-v1"
        ? { visualSources: ["illustrated-storytelling"] }
        : values.visualSources === undefined
          ? {}
          : { visualSources: values.visualSources }),
      ...(values.instructions.trim()
        ? { instructions: values.instructions.trim() }
        : {}),
    },
    theme,
  });
  if (result.success)
    result.data.brief = productionVisualBrief(result.data.brief);
  return result;
}
