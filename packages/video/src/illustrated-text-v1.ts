// Fit words first. Only split a token if it cannot fit on a line.
export function fitIllustratedText(
  value: string,
  width: number,
  maximum: number,
  maxLines: number,
) {
  for (let size = Math.floor(maximum); size >= 1; size--) {
    const capacity = Math.max(1, Math.floor(width / (size * 1.05)));
    const lines: string[] = [];
    let line = "";
    for (const word of value.trim().split(/\s+/)) {
      const chars = Array.from(word);
      if (line && Array.from(line).length + 1 + chars.length <= capacity) {
        line += " " + word;
        continue;
      }
      if (line) lines.push(line);
      while (chars.length > capacity)
        lines.push(chars.splice(0, capacity).join(""));
      line = chars.join("");
    }
    if (line) lines.push(line);
    if (lines.length <= maxLines) return { size, lines };
  }
  throw new Error("Illustrated text does not fit.");
}
