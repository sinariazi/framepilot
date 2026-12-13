import { Img, staticFile } from "remotion";
import type { ArchitectureArtworkBinding, DiagramObjectKind } from "@framepilot/schemas";

// Shared renderer for exact version-2 staged source artwork. No URL or
// alternative icon lookup: the canonical catalog must supply the bytes.
export function StandardArchitectureArtwork({assetId,kind,size}:{
  assetId: ArchitectureArtworkBinding["nodes"][number]["assetId"];
  kind: DiagramObjectKind;
  size: number;
}) {
  return (
    <g>
                      {assetId.startsWith("generic:") ? (
                        <rect
                          x={-size / 2}
                          y={-size / 2}
                          width={size}
                          height={size}
                          rx={size * 0.12}
                          fill={
                            kind === "api"
                              ? "#50428b"
                              : kind === "database"
                                ? "#305c72"
                                : "#274c65"
                          }
                        />
                      ) : null}
                      <foreignObject
                        x={-size / 2}
                        y={-size / 2}
                        width={size}
                        height={size}
                      >
                        <Img
                          src={staticFile(
                            "icons/" +
                              assetId.replace(":", "-") +
                              ".svg",
                          )}
                          alt=""
                          style={{
                            width: "100%",
                            height: "100%",
                            boxSizing: "border-box",
                            padding: assetId.startsWith("generic:")
                              ? "17%"
                              : 0,
                            objectFit: "contain",
                          }}
                        />
                      </foreignObject>
                    </g>
  );
}
