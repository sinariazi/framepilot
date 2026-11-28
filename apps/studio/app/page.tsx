import { HealthPanel } from "./health-panel";

export default function Home() {
  return (
    <main className="shell">
      <p className="eyebrow">FramePilot Studio</p>
      <h1>From idea to motion.</h1>
      <p>
        Check your local production environment before generating scripts,
        preparing media or rendering videos.
      </p>
      <HealthPanel />
    </main>
  );
}
