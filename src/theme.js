"use client";
import { createTheme } from "@mui/material/styles";

// Dark "Red Velvet" palette: crimson accents on warm charcoal grays.
// Backgrounds carry a slight red undertone so the reds feel less harsh.
const redVelvet = {
  primary: {
    main: "#A31621", // crimson
    light: "#C9303C",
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
        root: {
          backgroundColor: "#2A2528",
          color: redVelvet.text.primary,
          borderColor: "#403739",
        },
      },
    },
  },
});

export default theme;



