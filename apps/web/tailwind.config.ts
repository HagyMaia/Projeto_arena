import type { Config } from "tailwindcss";

/**
 * Tokens ArenaGo V6 (docs/DESIGN_SYSTEM_V6.md).
 * `slate` é a escala grafite da marca e `emerald` é a cor primária.
 * Vermelho (rose) e âmbar são reservados a estados semânticos.
 */
export default {
  darkMode: "class",
  content: ["./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["var(--font-manrope)", "system-ui", "sans-serif"] },
      colors: {
        slate: {
          50: "#F5F7F6",
          100: "#EBEFED",
          200: "#DCE2DF",
          300: "#C2CBC7",
          400: "#94A19B",
          500: "#5F6D66",
          600: "#4A5751",
          700: "#36413C",
          800: "#26302C",
          850: "#1A2320",
          900: "#101714",
          950: "#0A0F0D",
        },
        emerald: {
          50: "#ECFDF5",
          100: "#D1FAE5",
          200: "#A7F3D0",
          300: "#6EE7B7",
          400: "#34D399",
          500: "#10B981",
          600: "#059669",
          700: "#047857",
          800: "#065F46",
          900: "#064E3B",
          950: "#022C22",
        },
      },
      boxShadow: {
        card: "0 1px 2px rgba(16, 23, 20, 0.04), 0 1px 3px rgba(16, 23, 20, 0.06)",
        overlay: "0 12px 40px rgba(16, 23, 20, 0.18)",
      },
    },
  },
  plugins: [],
} satisfies Config;
