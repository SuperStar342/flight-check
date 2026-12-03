// 由 scripts/generate-design.mjs 生成，勿手改。来源：app-design 与 design-system。

export const colors = {
  "light": {
    "surface-100": "#f6f8fb",
    "surface-200": "#ffffff",
    "surface-300": "#eef2f7",
    "border-subtle": "#e3e8ef",
    "border-strong": "#c7d0dc",
    "ink-900": "#0f172a",
    "ink-700": "#334155",
    "ink-500": "#566479",
    "ink-inverse": "#ffffff",
    "brand-primary": "#1f4fd8",
    "brand-primary-hover": "#1a43bd",
    "brand-tint": "#e6edff",
    "accent-sunset": "#f6823c",
    "signal-down": "#0f7044",
    "signal-down-tint": "#e3f5eb",
    "signal-up": "#b93224",
    "signal-up-tint": "#fbe7e4",
    "signal-flat": "#566479",
    "signal-flat-tint": "#eef2f7",
    "warn": "#9a4708",
    "warn-tint": "#fdf3df",
    "focus-ring": "#1f4fd8",
    "border-control": "#76849a",
    "danger": "#b3261e",
    "scrim": "rgba(15, 23, 42, 0.48)"
  },
  "dark": {
    "surface-100": "#0b1220",
    "surface-200": "#121a2b",
    "surface-300": "#1a2338",
    "border-subtle": "#243049",
    "border-strong": "#38466a",
    "ink-900": "#f4f6fb",
    "ink-700": "#cdd5e4",
    "ink-500": "#9aa5bd",
    "ink-inverse": "#0b1220",
    "brand-primary": "#5b86ff",
    "brand-primary-hover": "#7a9cff",
    "brand-tint": "#172146",
    "accent-sunset": "#ff9a5a",
    "signal-down": "#3fc47a",
    "signal-down-tint": "#163a2a",
    "signal-up": "#ff8374",
    "signal-up-tint": "#3b1d1a",
    "signal-flat": "#9aa5bd",
    "signal-flat-tint": "#232c40",
    "warn": "#f4b343",
    "warn-tint": "#3a2c12",
    "focus-ring": "#7a9cff",
    "border-control": "#6b7a9c",
    "danger": "#ff8a7d",
    "scrim": "rgba(0, 0, 0, 0.60)"
  }
} as const;

export type ThemeName = keyof typeof colors;
export type ColorToken = keyof (typeof colors)['light'];

export const space = {
  "0": 0,
  "1": 2,
  "2": 4,
  "3": 8,
  "4": 12,
  "5": 16,
  "6": 20,
  "7": 24,
  "8": 32,
  "9": 48
} as const;

export const radius = {
  "sm": 6,
  "md": 10,
  "lg": 16,
  "full": 999
} as const;

export const shadows = {
  "sm": "0 1px 2px rgba(15, 23, 42, 0.06)",
  "md": "0 4px 12px rgba(15, 23, 42, 0.08)",
  "lg": "0 12px 32px rgba(15, 23, 42, 0.14)"
} as const;

export const typeStyles = {
  "display-xl": {
    "family": "sans",
    "fontSize": 40,
    "lineHeight": 48,
    "fontWeight": "700",
    "letterSpacing": -0.8
  },
  "display-lg": {
    "family": "sans",
    "fontSize": 32,
    "lineHeight": 40,
    "fontWeight": "700",
    "letterSpacing": -0.48
  },
  "display-md": {
    "family": "sans",
    "fontSize": 24,
    "lineHeight": 32,
    "fontWeight": "600",
    "letterSpacing": -0.24
  },
  "heading": {
    "family": "sans",
    "fontSize": 18,
    "lineHeight": 26,
    "fontWeight": "600",
    "letterSpacing": 0
  },
  "body": {
    "family": "sans",
    "fontSize": 14,
    "lineHeight": 22,
    "fontWeight": "400",
    "letterSpacing": 0
  },
  "body-strong": {
    "family": "sans",
    "fontSize": 14,
    "lineHeight": 22,
    "fontWeight": "600",
    "letterSpacing": 0
  },
  "caption": {
    "family": "sans",
    "fontSize": 12,
    "lineHeight": 18,
    "fontWeight": "500",
    "letterSpacing": 0.12
  },
  "overline": {
    "family": "sans",
    "fontSize": 11,
    "lineHeight": 16,
    "fontWeight": "600",
    "letterSpacing": 0.88
  },
  "price-xl": {
    "family": "mono",
    "fontSize": 32,
    "lineHeight": 36,
    "fontWeight": "600",
    "letterSpacing": -0.32
  },
  "price-lg": {
    "family": "mono",
    "fontSize": 20,
    "lineHeight": 24,
    "fontWeight": "600",
    "letterSpacing": 0
  },
  "price-md": {
    "family": "mono",
    "fontSize": 14,
    "lineHeight": 20,
    "fontWeight": "500",
    "letterSpacing": 0
  },
  "price-sm": {
    "family": "mono",
    "fontSize": 12,
    "lineHeight": 16,
    "fontWeight": "500",
    "letterSpacing": 0
  }
} as const;

export type TypeStyle = keyof typeof typeStyles;

export const sizes = {
  "touchMin": 44,
  "buttonLg": 48,
  "buttonMd": 44,
  "field": 52,
  "listRow": 56,
  "chip": 36,
  "toggleWidth": 52,
  "toggleHeight": 32,
  "navRoot": 60,
  "navSub": 52,
  "tabItem": 52,
  "otpCell": 56,
  "calendarCell": 48,
  "gutter": 16
} as const;
