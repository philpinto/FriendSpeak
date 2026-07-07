import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/renderer/index.html", "./src/renderer/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        garage: {
          50: "#edf7f8",
          100: "#d6e8eb",
          200: "#adcbd1",
          300: "#83aeb8",
          400: "#5f919d",
          500: "#477783",
          600: "#385f6a",
          700: "#2b4850",
          800: "#182932",
          850: "#121d25",
          900: "#0f1820",
          950: "#0b1117"
        },
        signal: {
          green: "#45d483",
          blue: "#66a6ff",
          amber: "#f0a94d",
          red: "#ff6f6f"
        }
      }
    }
  },
  plugins: []
};

export default config;
