/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        // Cool mineral palette: limestone paper, graphite ink.
        background: "#ECEFEC",
        surface: "#F8FAF8",
        "surface-2": "#E3E8E5",
        "surface-3": "#D8DFDB",
        border: "#CBD2CE",
        muted: "#5C6864",
        ink: "#1B2321",
        "ink-dim": "#3D4744",
        accent: "#1B2321",
        link: "#22566E",
        // Price vs. its past year: verdigris = cheaper than usual, garnet = pricier.
        verdigris: { DEFAULT: "#2B7A67", deep: "#1F5C4E" },
        garnet: { DEFAULT: "#9A2A3C", deep: "#77202F" },
        "z-strong-cheap": "#B9D9CD",
        "z-cheap": "#D9EAE2",
        "z-neutral": "#F8FAF8",
        "z-expensive": "#F2DADE",
        "z-strong-expensive": "#E4B5BE",
      },
      fontFamily: {
        sans: ["Archivo Variable", "ui-sans-serif", "system-ui", "sans-serif"],
        // Figures are set in Archivo too (see .font-mono in index.css).
        mono: ["Archivo Variable", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      fontSize: {
        xxs: ["0.6875rem", "0.95rem"],
      },
    },
  },
  plugins: [],
};
