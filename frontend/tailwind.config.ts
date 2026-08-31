import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        sky: {
          50: "#f0f7ff", 100: "#e0eefe", 200: "#bae0fd",
          300: "#7cc8fc", 400: "#39aaf8", 500: "#0d8ee9",
          600: "#0071c7", 700: "#005ba1", 800: "#064c85", 900: "#0a3f6d",
        },
        navy: {
          50: "#f4f6fb", 100: "#e3e9f2", 200: "#cbd7ea",
          400: "#5b7fb3", 500: "#3f608e", 600: "#31507a",
          700: "#28405f", 800: "#20334c", 900: "#101c30",
        },
        accent: { DEFAULT: "#F17423", dark: "#c25a17", light: "#fdb47a" },
        surface: { DEFAULT: "#ffffff", muted: "#f5f8fc", edge: "#dfe7f2" },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};
export default config;
