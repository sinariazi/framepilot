import {
  CreateProjectRequestSchema,
  type CreativeBrief,
  type Theme,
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
export function buildProjectRequest(values: ProjectFormValues) {
  const theme = themes.find((item) => item.id === values.themeId);
  return CreateProjectRequestSchema.safeParse({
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
      ...(values.instructions.trim()
        ? { instructions: values.instructions.trim() }
        : {}),
    },
    theme,
  });
}
