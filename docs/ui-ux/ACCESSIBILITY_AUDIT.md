# Smart Clinic OS — Accessibility Audit Report (WCAG 2.2 AA)

**Document ID:** SCO-UI-AUDIT-001  
**Audit Method:** Automated Playwright DOM & landmark verification across 54 route/viewport checks + visual screenshot inspection + source verification.

---

## 1. Summary of Automated & Structural Checks

- **Semantic Landmarks (`<main>`, `<header>`, `<nav>`, `<aside>`):** Verified across all 54 tested views (0 missing `<main>` landmarks after fixing `/receptionist/waiting-room`).
- **Skip Navigation:** Global `<a href="#main-content" class="skipLink">` present in `web/src/app/layout.jsx`.
- **Heading Hierarchy:** Every audited page renders a clean `<h1>` title followed by structured `<h2>`/`<h3>` sections.
- **Form Labels & Error Announcements:** All form primitives (`InputField`, `PasswordField`, `SelectField`, `TextareaField`, `OtpInput`) render explicit `<label htmlFor>` associations, `aria-invalid`, and `role="alert"` error regions.
- **Non-Color Status Indicators:** `StatusBadge` pairs semantic color fills with Lucide status icons and explicit uppercase/title text labels.
- **Keyboard & Focus Management:** `:focus-visible` uses a `2px solid var(--color-primary)` ring; `ModalDialog` and `SideDrawer` close on `Escape` and render `role="dialog"` + `aria-modal="true"`.
- **Live Regions & Screen-Reader Text:** `SmartQueueTracker` includes `aria-live="polite"` and a dedicated `.srOnly` textual summary of token, active token, wait range, and departure status.
- **Reduced Motion:** `web/src/styles/globals.css` enforces `@media (prefers-reduced-motion: reduce)`.
- **Touch Targets:** Mobile buttons enforce `min-height: 44px` on viewports `< 768px`; Flutter `AppTheme` enforces `minimumSize: Size(48, 48)`.
