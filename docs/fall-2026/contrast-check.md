# Color contrast check (Fall 2026 theme)

Checked the Red Velvet palette in `src/theme.js` against WCAG 2.1 AA:

- Normal text: at least 4.5:1
- Large text (24px+, or 18.66px+ bold): at least 3:1
- UI components and graphics (1.4.11): at least 3:1

Ratios use the WCAG relative-luminance formula. Surfaces are
`background.default` `#141214` and `background.paper` `#1E1B1D`.

## Text on surfaces

| Foreground | Background | Ratio | Result |
|---|---|---|---|
| text.primary `#F5EDED` | default `#141214` | 16.18 | Pass |
| text.primary `#F5EDED` | paper `#1E1B1D` | 14.82 | Pass |
| text.secondary `#CDBDBD` | default `#141214` | 10.31 | Pass |
| text.secondary `#CDBDBD` | paper `#1E1B1D` | 9.44 | Pass |
| text.disabled `#8F8285` | paper `#1E1B1D` | 4.63 | Pass (disabled text is exempt anyway) |
| chip text `#F5EDED` | chip `#2A2528` | 13.07 | Pass |
| global link `#F28B8B` | default `#141214` | 7.85 | Pass |
| error `#EF5350` | paper `#1E1B1D` | 4.90 | Pass |
| warning `#F57C00` | paper `#1E1B1D` | 6.31 | Pass |
| info `#90CAF9` | paper `#1E1B1D` | 9.76 | Pass |
| success `#66BB6A` | paper `#1E1B1D` | 7.22 | Pass |

## Text on red fills

| Foreground | Background | Ratio | Result |
|---|---|---|---|
| contrastText `#FFF5F5` | primary.main `#A31621` | 7.29 | Pass |
| contrastText `#FFF5F5` | secondary.main `#B71C1C` | 6.14 | Pass |
| contrastText `#FFF5F5` | button hover `#8A121C` | 8.99 | Pass |
| text.primary `#F5EDED` | card placeholder `#6E0E16` | 10.49 | Pass |

## Failing pairs that were fixed

| Where | Before | Ratio | After | Ratio |
|---|---|---|---|---|
| Prices (`color="primary"`) on cards, detail, profile, recently viewed | primary.main `#A31621` on paper | 2.19 | primary.light `#F07178` | 5.97 |
| Outlined and text primary buttons ("Load More", "Message Seller", "Save search") | `#A31621` on default | 2.39 | `#F07178` | 6.52 |
| Outlined primary chips ("Negotiable") | `#A31621` on paper | 2.19 | `#F07178` | 5.97 |
| Login/sign-up links, header nav hover (`primary.light`) | `#C9303C` on paper | 3.23 | `#F07178` | 5.97 |
| Price range slider (UI component, needs 3:1) | `#A31621` on paper | 2.19 | `#F07178` | 5.97 |

The rule: `primary.main` is for fills that have `contrastText` on top.
When red is the text or outline color on a dark surface, use
`primary.light`.

Also fixed: the login/sign-up links in `Messages.js` set
`style={{ color: 'primary.main' }}`, which is not a valid CSS color, so they
fell back to the global link color. They now use `var(--srl-link)`.
