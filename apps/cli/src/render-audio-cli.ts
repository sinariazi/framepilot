import { renderNarrated, reportNarratedError } from "./narrated-render.ts";
renderNarrated(process.argv.slice(2)).catch(reportNarratedError);
