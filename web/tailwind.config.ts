import type { Config } from "tailwindcss";

/**
 * Токены дизайн-системы (docs/specs/ui-system.md, 2.1–2.4).
 * Значения живут в CSS-переменных (src/app/styles/tokens.css),
 * здесь они только пробрасываются в Tailwind.
 */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        page: "var(--color-page)",
        surface: {
          DEFAULT: "var(--color-surface)",
          soft: "var(--color-surface-soft)",
          muted: "var(--color-surface-muted)",
        },
        line: {
          DEFAULT: "var(--color-line)",
          soft: "var(--color-divider)",
          muted: "var(--color-line-muted)",
        },
        ink: {
          DEFAULT: "var(--color-ink)",
          soft: "var(--color-ink-soft)",
        },
        muted: "var(--color-muted)",
        faint: "var(--color-faint)",
        disabled: "var(--color-disabled)",
        accent: {
          DEFAULT: "var(--color-accent)",
          soft: "var(--color-accent-soft)",
          border: "var(--color-accent-border)",
          deep: "var(--color-accent-deep)",
          ink: "var(--color-accent-ink)",
          hover: "var(--color-accent-hover)",
          pressed: "var(--color-accent-pressed)",
        },
        dark: {
          elevated: "var(--color-dark-elevated)",
          pill: "var(--color-dark-pill)",
        },
        onDark: {
          DEFAULT: "var(--color-on-dark)",
          muted: "var(--color-on-dark-muted)",
        },
        danger: {
          DEFAULT: "var(--color-danger)",
          soft: "var(--color-danger-soft)",
          border: "var(--color-danger-border)",
        },
        "avatar-1": "var(--color-avatar-1)",
        "avatar-2": "var(--color-avatar-2)",
        "avatar-3": "var(--color-avatar-3)",
        "avatar-4": "var(--color-avatar-4)",
      },
      borderRadius: {
        control: "var(--radius-control)",
        button: "var(--radius-button)",
        card: "var(--radius-card)",
        chip: "var(--radius-chip)",
        badge: "var(--radius-badge)",
        dot: "var(--radius-dot)",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
      },
      fontSize: {
        h1: ["30px", { lineHeight: "36px", letterSpacing: "-0.01em" }],
        h2: ["18px", { lineHeight: "22px" }],
        h3: ["15px", { lineHeight: "19px" }],
        kpi: ["22px", { lineHeight: "27px" }],
        brand: ["21px", { lineHeight: "25px", letterSpacing: "-0.01em" }],
        body: ["13.5px", { lineHeight: "16px" }],
        "body-strong": ["13.5px", { lineHeight: "16px" }],
        caption: ["11.5px", { lineHeight: "14px" }],
        "table-name": ["12.5px", { lineHeight: "15px" }],
        cell: ["11.5px", { lineHeight: "14px" }],
        micro: ["10.5px", { lineHeight: "13px" }],
        overline: ["10.5px", { lineHeight: "13px", letterSpacing: "0.08em" }],
        "table-head": ["9.5px", { lineHeight: "11px", letterSpacing: "0.06em" }],
        chip: ["9.5px", { lineHeight: "11px" }],
        button: ["13px", { lineHeight: "16px" }],
        "login-cta": ["14px", { lineHeight: "18px" }],
      },
      maxWidth: {
        content: "1536px",
      },
      opacity: {
        overlay: "0.4",
      },
    },
  },
  plugins: [],
} satisfies Config;
