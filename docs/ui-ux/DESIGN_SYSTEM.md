# Smart Clinic OS — Design System Specification

**Document ID:** SCO-UI-DOC-004  
**Version:** 2.0.0 (Emerald Green & Mint Reference Alignment)  
**Styling Architecture:** Pure CSS Custom Properties (`tokens.css`) + CSS Modules (`*.module.css`). **Zero Tailwind CSS.**  
**Iconography:** Lucide Icons (`lucide-react`), 1.75px stroke, minimal outline style.

---

## 1. Color System (Light & Dark Modes)

All colors satisfy WCAG 2.2 AA contrast ratios ($\ge 4.5:1$ normal text, $\ge 3:1$ large text and UI boundaries). Dark mode uses layered slate surfaces rather than naive color inversion.

### 1.1 Light Mode Tokens (`:root`, `[data-theme="light"]`)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--color-primary` | `#00875F` | Primary Emerald Green — primary pill CTA fill, active slots, interactive accents, focus rings |
| `--color-primary-dark` | `#006B4E` | Dark Emerald Green — hover CTA, high-contrast headings & text on mint |
| `--color-primary-hover` | `#007351` | Deep hover state |
| `--color-mint-soft` | `#BCEEDB` | Soft Mint Green — active nav pills, badge washes |
| `--color-mint-tint` | `#E6F5ED` | Soft Green Tint — highlight cards, selected banners, bottom nav active pill |
| `--color-bg` | `#F5F9F7` | Primary Background — clean off-white canvas |
| `--color-surface` | `#FFFFFF` | Surface White — rounded cards, modals, drawers, tables |
| `--color-surface-elevated` | `#FFFFFF` | Popovers & floating panels |
| `--color-surface-subtle` | `#EDF5F1` | Input wells, disabled slot pills, table header background |
| `--color-text-primary` | `#101820` | Primary Text (`16+:1` contrast on `#FFFFFF`) |
| `--color-text-secondary` | `#64748B` | Secondary Text (`4.76:1` contrast on `#FFFFFF`) |
| `--color-text-muted` | `#475569` | Labels and table headers |
| `--color-border` | `#E4ECE8` | Minimal soft green-grey borders |
| `--color-success` | `#16A34A` | Confirmed, Completed, Verified, Available (`--color-success-bg: #E6F5ED`) |
| `--color-warning` | `#D97706` | Waiting, Leave Soon, Delay Alert, Grace Period (`--color-warning-bg: #FEF3C7`) |
| `--color-error` | `#DC2626` | Emergency, Allergy Alert, Leave Now/Late, Voided (`--color-error-bg: #FEE2E2`) |
| `--color-info` | `#00875F` | Unified Emerald status tone (avoids competing blue branding; `--color-info-bg: #E6F5ED`) |

### 1.2 Dark Mode Tokens (`[data-theme="dark"]`)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--color-bg` | `#0B1411` | Deep Emerald-Slate Dark Canvas |
| `--color-surface` | `#12201B` | Dark Card & Panel Surface |
| `--color-surface-elevated` | `#172822` | Modals, Drawers, Popovers |
| `--color-surface-subtle` | `#101B17` | Table headers & input fields |
| `--color-text-primary` | `#F5F9F7` | Crisp off-white text |
| `--color-text-secondary` | `#94A8A0` | Readable muted sage |
| `--color-border` | `#22382F` | Subtle structural borders |
| `--color-primary` | `#00A876` | Brightened emerald for dark contrast |
| `--color-primary-dark` | `#00875F` | Primary CTA fill in dark mode |
| `--color-mint-soft` | `rgba(0, 135, 95, 0.22)` | Translucent emerald badge surface |

---

## 2. Typography Scale

- **Primary Font:** `'Plus Jakarta Sans', 'Manrope', 'Noto Sans', 'Noto Sans Devanagari', sans-serif` (`next/font/google`)
- **Secondary / Display Font:** `'Manrope', 'Plus Jakarta Sans', 'Noto Sans Devanagari', sans-serif` (`next/font/google`)
- **Tabular Numerals:** `font-variant-numeric: tabular-nums` enforced on all KPI figures, timers, queue tokens, prices (`₹`), GST calculations, and vitals.

| Token | Size | Line Height | Weight | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `--text-xs` | `12px` (`0.75rem`) | `16px` | 500–600 | Badges, table headers, timestamps |
| `--text-sm` | `14px` (`0.875rem`) | `20px` | 400–600 | Secondary labels, table cells, form hints |
| `--text-base` | `16px` (`1rem`) | `24px` | 400–500 | Body text, form inputs (prevents iOS zoom) |
| `--text-lg` | `18px` (`1.125rem`) | `26px` | 600 | Card headers, section titles |
| `--text-xl` | `20px` (`1.25rem`) | `28px` | 600–700 | Page sub-headers |
| `--text-2xl` | `24px` (`1.5rem`) | `32px` | 700 | Portal page titles |
| `--text-3xl` | `30px` (`1.875rem`) | `36px` | 700 | Hero / Token display (restrained, never oversized) |

---

## 3. Spacing, Radius, Elevation & Motion

- **Spacing Scale (4px base):** `4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`, `40px`, `48px`, `64px`.
- **Border Radii:**
  - `--radius-sm: 6px` (badges, small inputs)
  - `--radius-md: 10px` (inputs, buttons, dropdowns)
  - `--radius-lg: 14px` (cards, drawers)
  - `--radius-xl: 18px` (modals, hero showcase containers)
  - `--radius-pill: 9999px` (status pills, chips, primary rounded actions)
- **Shadows:**
  - `--shadow-xs`: `0 1px 2px rgba(15, 23, 42, 0.05)`
  - `--shadow-sm`: `0 2px 6px rgba(15, 23, 42, 0.06)`
  - `--shadow-md`: `0 6px 16px rgba(15, 23, 42, 0.08)`
  - `--shadow-lg`: `0 14px 32px rgba(15, 23, 42, 0.12)`
- **Motion & Reduced Motion:**
  - `--duration-fast: 150ms`, `--duration-normal: 220ms`, `--duration-slow: 280ms`, `--ease-standard: cubic-bezier(0.2, 0.8, 0.2, 1)`.
  - `@media (prefers-reduced-motion: reduce)` collapses transitions to `0.01ms`.
