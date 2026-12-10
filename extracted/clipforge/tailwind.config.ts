import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { 950: "#07080c", 900: "#0b0d13", 800: "#11141c", 700: "#181c27", 600: "#232838" },
        forge: { 400: "#ff8a3d", 500: "#ff6a1a", 600: "#e2540a" },
        ember: { 400: "#ffb84d" },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        display: ["Space Grotesk", "Inter", "system-ui", "sans-serif"],
      },
      boxShadow: { glow: "0 0 60px -12px rgba(255,106,26,0.45)" },
    },
  },
  plugins: [],
};
export default config;
