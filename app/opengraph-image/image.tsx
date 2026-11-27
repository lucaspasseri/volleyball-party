import { ImageResponse } from "next/og";
import { formatEvent, formatLocation, type Event } from "@/lib/event";

export function invitationImage(event: Event) {
  const { compactDate, startHour } = formatEvent(event);
  const { region } = formatLocation(event);
  const [first, ...rest] = event.name.toUpperCase().split(" ");
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        background: "#fcf7e9",
        color: "#173e52",
        padding: "70px 80px",
        position: "relative",
        flexDirection: "column",
        justifyContent: "center",
      }}
    >
      <div style={{ fontSize: 23, letterSpacing: 5, marginBottom: 25 }}>
        UM ANIVERSÁRIO COM O PÉ NA AREIA
      </div>
      <div
        style={{
          display: "flex",
          fontSize: event.name.length > 30 ? 65 : 104,
          maxWidth: 745,
          flexDirection: "column",
          fontWeight: 900,
          lineHeight: 1,
        }}
      >
        <span>{first}</span>
        <span>{rest.join(" ")}!</span>
      </div>
      <div style={{ display: "flex", marginTop: 35, fontSize: 28 }}>
        {compactDate} · {startHour.toUpperCase()} · {region.toUpperCase()}
      </div>
      <div
        style={{
          position: "absolute",
          right: 75,
          top: 170,
          display: "flex",
          width: 260,
          height: 260,
          borderRadius: "50%",
          background: "#f8c74b",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          transform: "rotate(12deg)",
        }}
      >
        <span style={{ fontSize: 100, fontWeight: 900 }}>{event.age}</span>
        <span style={{ fontSize: 23 }}>BEM VIVIDOS!</span>
      </div>
      <div
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          height: 25,
          background: "#3ba7ae",
          display: "flex",
        }}
      />
    </div>,
    { width: 1200, height: 630, headers: { "Cache-Control": "no-store" } },
  );
}
