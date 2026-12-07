# Smart Clinic OS — Responsive Design Guidelines

**Document ID:** SCO-UI-DOC-006  
**Version:** 1.0.0  

---

## 1. Required Test Breakpoints & Viewport Targets

Every page and component must render cleanly with zero unintended horizontal scroll, zero clipped text, and zero overlapping controls across:
- **Small Mobile:** `320px`, `375px`, `390px`, `430px`
- **Tablet:** `768px`
- **Small Laptop:** `1024px`
- **Desktop:** `1280px`, `1440px`, `1920px`
- **Large / Ultrawide:** `>= 2200px` (max container constraint `1440px` for marketing, fluid bounded workspace `1680px` for operational portals)

---

## 2. Adaptive Layout Rules (Not Shrunk Desktops)

1. **Public Website:**
   - `< 768px`: Single-column hero, hamburger slide-over nav drawer, stacked feature cards, 1-column pricing cards, sticky mobile CTA bar.
   - `768px–1023px`: 2-column feature/directory grids.
   - `>= 1024px`: Split hero with live product preview, 3–4 column grids, full horizontal navbar.
2. **Enterprise & Clinical Portals (Admin, Owner, Receptionist, Doctor, Provider):**
   - `< 768px`: Off-canvas navigation drawer; compact sticky header; data tables convert to stacked cards or horizontally scrollable wrapped containers with sticky first column; forms stack 1-column; minimum `44px × 44px` buttons.
   - `768px–1023px`: Icon-only collapsed sidebar (`76px`) or slide-over drawer; 2-column KPI grid.
   - `>= 1024px`: Full collapsible sidebar (`260px`), 4-column KPI grid, multi-column consultation cockpit (`Doctor Consultation Workspace`: 3-column at `>= 1280px`, 2-column + drawer at `1024px`, tabbed single-column at `< 1024px`).
3. **Patient Web & Mobile Experience:**
   - `< 768px`: Fixed 5-tab bottom navigation bar (`64px + env(safe-area-inset-bottom)`), bottom-sheet modals for filters/rescheduling/confirmations, full-width touch buttons (`>= 48px` height).
   - `>= 1024px`: Left patient rail + structured 2-column dashboard (Live Queue & Smart Departure on left; Upcoming Appointments & Quick Health Vault on right).
4. **Typography & Overflow Guards:**
   - Root `html, body { overflow-x: clip; }` (avoiding `hidden` where sticky positioning is needed).
   - All flex/grid children use `min-width: 0` and `overflow-wrap: anywhere` for long emails, UUIDs, drug names, and Hindi translations.
   - Tables live inside `.tableScrollContainer { width: 100%; overflow-x: auto; }` so page-level horizontal scroll never occurs even at `320px`.
