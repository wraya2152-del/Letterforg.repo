/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#1C1B1A",
        paper: "#FAFAF9",
        line: "#E7E5E2",
        accent: "#3B5BFD",
        accentSoft: "#EEF1FF",
        muted: "#8A8783",
      },
      fontFamily: {
        sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "monospace"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(28,27,26,0.04), 0 1px 12px rgba(28,27,26,0.03)",
      },
    },
  },
  plugins: [],
};
