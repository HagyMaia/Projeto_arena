import { ImageResponse } from "next/og";

export const alt = "ArenaGo, reserva de quadras esportivas";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 96, background: "#064E3B", color: "#F5F7F6" }}>
        <div style={{ display: "flex", fontSize: 104, fontWeight: 700 }}>ArenaGo</div>
        <div style={{ display: "flex", fontSize: 44, marginTop: 24, color: "#A7F3D0" }}>Reserve sua quadra online</div>
      </div>
    ),
    size
  );
}
