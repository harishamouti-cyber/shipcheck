import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon: the overprint tick on ink. */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#15171a" }}>
        <svg width="112" height="112" viewBox="0 0 64 64" fill="none">
          <path d="M11.5 33.5 25.5 48.5" stroke="#e6007e" strokeWidth="21" strokeLinecap="round" />
          <path d="M25.5 48.5 52.5 15.5" stroke="#ffd400" strokeWidth="21" strokeLinecap="round" />
          <path d="M33.18 41.34L24.98 32.55L17.37 41.85A10.5 10.5 0 1 0 33.18 41.34Z" fill="#fff" />
        </svg>
      </div>
    ),
    size,
  );
}
