/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        background: "#0a0a0a",
        surface: "#141414",
        "surface-2": "#1c1c1c",
        "surface-3": "#242424",
        border: "#2a2a2a",
        muted: "#6b7280",
        ink: "#f5f5f5",
        "ink-dim": "#a3a3a3",
        // Z-score color buckets
        "z-strong-cheap": "#0e3b1d",
        "z-cheap": "#142d1f",
        "z-neutral": "#1a1a1a",
        "z-expensive": "#2d1414",
        "z-strong-expensive": "#4a1414",
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
        mono: [
          "JetBrains Mono",
          "ui-monospace",
          "SF Mono",
          "Menlo",
          "monospace",
        ],
      },
      fontSize: {
        "xxs": ["0.65rem", "0.85rem"],
      },
    },
  },
  plugins: [],
};
