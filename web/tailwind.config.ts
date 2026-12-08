import type { Config } from "tailwindcss";
import forms from "@tailwindcss/forms";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "rgb(var(--rgb-ink) / <alpha-value>)",
        muted: "rgb(var(--rgb-muted) / <alpha-value>)",
        line: "rgb(var(--rgb-line) / <alpha-value>)",
        canvas: "rgb(var(--rgb-mist) / <alpha-value>)",
        panel: "rgb(var(--rgb-panel) / <alpha-value>)",
        brand: "rgb(var(--rgb-forest) / <alpha-value>)",
        accent: "rgb(var(--rgb-signal) / <alpha-value>)",
        danger: "rgb(var(--rgb-danger) / <alpha-value>)",
      },
      boxShadow: { panel: "0 1px 2px rgba(16,24,40,.06)" },
    },
  },
  plugins: [forms],
} satisfies Config;
