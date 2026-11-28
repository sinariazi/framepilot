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
export type ProjectFormValues = {
  title: string;
  topic: string;
  audience: string;
  tone: CreativeBrief["tone"];
  duration: string;
  orientation: "landscape" | "portrait";
  instructions: string;
};
export const initialProjectForm: ProjectFormValues = {
  title: "",
  topic: "",
  audience: "",
  tone: "educational",
  duration: "30",
  orientation: "landscape",
  instructions: "",
};
export function buildProjectRequest(values: ProjectFormValues) {
  return CreateProjectRequestSchema.safeParse({
    title: values.title.trim(),
    brief: {
      schemaVersion: 1,
      topic: values.topic.trim(),
      audience: values.audience.trim(),
      tone: values.tone,
      language: "en",
      targetDurationSec: Number(values.duration),
      format:
        values.orientation === "portrait"
          ? { width: 1080, height: 1920, fps: 30 }
          : { width: 1920, height: 1080, fps: 30 },
      themeId: defaultTheme.id,
      ...(values.instructions.trim()
        ? { instructions: values.instructions.trim() }
        : {}),
    },
    theme: defaultTheme,
  });
}
