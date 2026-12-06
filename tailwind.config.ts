import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./src/components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#f8fafc",
        card: "#ffffff",
        subtle: "#f1f5f9",
        line: "#e2e8f0",
        "line-strong": "#cbd5e1",
        ink: {
          primary: "#0f172a",
          secondary: "#334155",
          muted: "#64748b",
        },
        brand: {
          DEFAULT: "#15803d",
          dark: "#166534",
          light: "#dcfce7",
        },
        cash: {
          DEFAULT: "#059669",
          light: "#ecfdf5",
        },
        tng: {
          DEFAULT: "#2563eb",
          light: "#eff6ff",
        },
        cost: {
          DEFAULT: "#d97706",
          light: "#fffbeb",
        },
        profit: {
          DEFAULT: "#16a34a",
          light: "#f0fdf4",
          border: "#bbf7d0",
        },
        loss: {
          DEFAULT: "#dc2626",
          light: "#fef2f2",
          border: "#fecaca",
        },
      },
    },
  },
  plugins: [],
};

export default config;
