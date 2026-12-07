# Smart Clinic OS — Accessibility Requirements (WCAG 2.2 AA)

**Document ID:** SCO-UI-DOC-007  
**Version:** 1.0.0  

---

## 1. Mandatory Standards & Targets

1. **Color Contrast:**
   - Normal text (`< 18px` or `< 14px bold`): minimum **4.5:1**.
   - Large text (`>= 18px` or `>= 14px bold`) and UI components / focus borders: minimum **3.0:1**.
   - Both Light Mode (`#0F172A` on `#F8FAFC`/`#FFFFFF`, `#115E59` on `#CCFBF1`/`#FFFFFF`) and Dark Mode (`#F8FAFC` on `#0F172A`/`#1E293B`) verified mathematically.
2. **Semantic Landmarks & Headings:**
   - Every page contains a single `<main>`, `<header>`, `<nav>`, and `<footer>` (where applicable), with a Skip to Content link (`<a href="#main-content" class="skipLink">`).
   - Strict heading hierarchy (`<h1>` once per page -> `<h2>` -> `<h3>`, never skipping levels).
3. **Keyboard Navigation & Focus Management:**
   - Visible focus indicator (`2px solid var(--color-primary)` with `2px` offset) on all interactive controls (`:focus-visible`).
   - Modals and drawers trap Tab focus while open, close on `Escape`, and restore focus to the triggering element.
   - Receptionist desk supports documented keyboard shortcuts (`Alt+W` Walk-in, `Alt+N` Call Next, `Ctrl+K` Search) without conflicting with screen readers.
4. **Forms & Error Identification:**
   - Every input has an explicit `<label htmlFor>` (never placeholder-only).
   - Errors render inline with icon + descriptive text linked via `aria-describedby` and `aria-invalid="true"`.
   - Auth errors never leak whether an email/phone exists in staff portals (generic safe messaging).
5. **Non-Color Status & Clinical Safety:**
   - Queue states, allergy alerts, verification badges, and vital abnormalities always pair color with icon + clear text label.
   - Live queue updates and departure alerts use `aria-live="polite"` (or `assertive` for `LEAVE_NOW` / `112/108` emergency triage).
6. **Touch Targets, Zoom & Motion:**
   - Minimum `44px × 44px` interactive targets on web mobile and `48dp × 48dp` in Flutter.
   - Supports 200% browser text zoom without overlapping text.
   - Honors `@media (prefers-reduced-motion: reduce)`.
7. **Multilingual Readability (EN + HI):**
   - `Noto Sans Devanagari` font fallback and flexible button/badge wrapping so Hindi labels never clip or overflow.
