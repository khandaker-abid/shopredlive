"use client";
import { createTheme } from "@mui/material/styles";

// Dark "Red Velvet" palette: crimson accents on warm charcoal grays.
// Backgrounds carry a slight red undertone so the reds feel less harsh.
//
// Contrast (WCAG 2.1, see docs/fall-2026/contrast-check.md):
// primary.main is only ~2.2:1 on our dark surfaces, so it is used for fills
// (buttons, active states) with contrastText on top. Anywhere red is used as
// text or as a thin outline on a dark surface, use primary.light instead.
const redVelvet = {
  primary: {
    main: "#A31621", // crimson
    light: "#F07178", // red as text on dark surfaces (>= 5.9:1 on paper)
    dark: "#6E0E16",
    contrastText: "#FFF5F5",
  },
  secondary: {
    main: "#B71C1C", // brick red
    light: "#D84343",
    dark: "#7F1010",
    contrastText: "#FFF5F5",
  },
  error: { main: "#EF5350" },
  warning: { main: "#F57C00" },
  info: { main: "#90CAF9" },
  success: { main: "#66BB6A" },
  background: {
    default: "#141214", // warm charcoal
    paper: "#1E1B1D", // raised surfaces (cards, sidebar, dialogs)
  },
  divider: "#332D30",
  // Neutral-leaning text tones: the old pink-tinted secondary text blurred
  // against the red accents. Secondary stays well above 7:1 on paper.
  text: {
    primary: "#F5EDED",
    secondary: "#CDBDBD",
    disabled: "#8F8285",
  },
};

export const theme = createTheme({
  cssVariables: true,
  palette: { mode: "dark", ...redVelvet },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, Apple Color Emoji, Segoe UI Emoji",
    h1: { fontWeight: 800 },
    h2: { fontWeight: 800 },
    h3: { fontWeight: 700 },
    button: { textTransform: "none", fontWeight: 700 },
  },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiAppBar: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiButton: {
      defaultProps: { disableElevation: true, variant: "contained" },
      styleOverrides: {
        root: { borderRadius: 10 },
        containedPrimary: {
          background: "linear-gradient(135deg, #A31621, #B71C1C)",
          "&:hover": { background: "linear-gradient(135deg, #8A121C, #A31919)" },
        },
        // primary.main text on charcoal fails AA; use the light tint instead.
        outlinedPrimary: {
          color: redVelvet.primary.light,
          borderColor: "rgba(240, 113, 120, 0.5)",
          "&:hover": { borderColor: redVelvet.primary.light },
        },
        textPrimary: { color: redVelvet.primary.light },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
          border: "1px solid #332D30",
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        // Only restyle neutral chips so filled primary chips (e.g. the
        // selected options on the sell form) keep their red fill.
        root: {
          "&.MuiChip-colorDefault": {
            color: redVelvet.text.primary,
            borderColor: "#403739",
          },
          "&.MuiChip-filled.MuiChip-colorDefault": {
            backgroundColor: "#2A2528",
          },
        },
        outlinedPrimary: {
          color: redVelvet.primary.light,
          borderColor: redVelvet.primary.light,
        },
      },
    },
    MuiLink: {
      defaultProps: { color: "primary.light" },
    },
    MuiSlider: {
      styleOverrides: {
        colorPrimary: { color: redVelvet.primary.light },
      },
    },
  },
});

export default theme;



