# Smart Clinic OS — Reusable Component Library Specification

**Document ID:** SCO-UI-DOC-005  
**Version:** 1.0.0  
**Location in Codebase:** `web/src/components/ui/` & `web/src/components/domain/` & `web/src/components/shell/`

---

## 1. Foundation Primitives (`web/src/components/ui/`)

| Component | Variants & Features | Required States | Accessibility |
| :--- | :--- | :--- | :--- |
| `Button` / `IconButton` | `primary` (Dark Teal), `secondary` (Mint), `outline`, `ghost`, `danger`; `sm/md/lg`; icon slots; loading spinner | Default, Hover, Focus, Active, Disabled, Loading | `aria-busy`, `aria-label` required on `IconButton`, min `44px` touch target on mobile |
| `InputField` | Label, helper text, prefix/suffix icon, inline error, required marker | Default, Focus, Error, Disabled, Readonly | `<label htmlFor>`, `aria-invalid`, `aria-describedby` |
| `PasswordField` | Show/hide toggle, live strength meter (weak/fair/strong/very strong) | Masked, Visible, Error | Toggle button `aria-label` + `aria-pressed` |
| `OtpInput` | 6-digit (or 4-digit arrival OTP) split cells, paste split, backspace nav, `autocomplete="one-time-code"` | Empty, Active, Filled, Error | `aria-label="Digit N of 6"`, numeric keypad `inputMode="numeric"` |
| `Select` / `DropdownMenu` | Searchable select, keyboard arrow navigation, action menu | Closed, Open, Keyboard Active, Disabled | `role="listbox"` / `role="menu"`, `Escape` closes |
| `SearchBar` | Debounced input (`250ms`), clear button, `Ctrl+K` shortcut hint | Idle, Typing, Loading, Results | `role="search"`, `aria-label` |
| `DateTimePicker` & `CalendarView` | Accessible date input, slot grid, day/week calendar view | Available, Break (disabled), Selected, Past | `aria-disabled` for break/booked slots |
| `DataTable` | Sortable columns, search/filter bar, horizontal mobile wrapper or responsive card view, `Pagination` | Loading (Skeleton), Empty, Populated, Error | `<table>`, `<thead>`, `<th scope="col">`, `aria-sort` |
| `StatusBadge` | Semantic dot/icon + text pill (`success`, `warning`, `error`, `info`, `mint`, `neutral`) | All 14 queue states, Rx states, verification states | Non-color icon + text label |
| `Tabs` & `Accordion` | Horizontal/pill tabs with keyboard arrow support; expandable FAQ/detail accordions | Active, Inactive, Disabled | `role="tablist"`, `role="tab"`, `aria-selected`, `aria-expanded` |
| `Breadcrumbs` | Hierarchical trail with current page marker | Desktop full trail, mobile compact | `<nav aria-label="Breadcrumb">`, `aria-current="page"` |
| `Tooltip` & `Popover` | Hover/focus tooltip; click-triggered popover | Open, Closed | `role="tooltip"`, `Escape` closes |
| `ModalDialog` & `SideDrawer` | Focus-trapped modal (`sm/md/lg`) and slide-over drawer (`left/right/bottom` sheet) | Open, Closing, Confirming | `role="dialog"`, `aria-modal="true"`, restores trigger focus |
| `NotificationPanel` | Slide-over unread filter, mark-all-read, deep links | Empty, Unread, Read | `aria-live="polite"` |
| `FileUpload` | Drag-drop + file picker, MIME/size validation (10 MB / 15 MB), preview & remove | Idle, DragOver, Uploading, Uploaded, Error | Keyboard-activatable dropzone |
| `ChartWidget` | SVG responsive line, bar, donut, and hourly heatmap charts with tabular tooltips & text table fallback | Loading, Empty, Rendered | `role="img"`, `aria-label`, accessible data summary |
| `ProgressIndicator` & `StepperForm` | Linear progress bar, journey timeline, multi-step wizard stepper | Completed, Current, Upcoming, Error | `aria-current="step"` |
| `StateViews` | `SkeletonLoader`, `EmptyState`, `ErrorState`, `ConfirmationScreen`, `OfflineBanner` | Loading, Empty, Error, Retry, Offline, Success | `role="status"` / `role="alert"` |

---

## 2. Healthcare Domain Components (`web/src/components/domain/`)

- **`PatientCard`**: Name, SCHID/Phone, age/gender, allergies alert pill, quick action slot (Check-in / Open Consultation / View Profile). Masks clinical fields when rendered for `RECEPTIONIST`.
- **`DoctorCard`**: Verified NMC badge, specialty, qualifications, experience, consultation fee (`₹`), live queue wait estimate, next fixed slot, "Book / Join Queue" CTA.
- **`AppointmentCard`**: Booking reference, doctor/patient, branch, type (`FIXED_SLOT`, `LIVE_QUEUE`, `WALK_IN`, `TELECONSULT`), status badge, reschedule/cancel/join actions.
- **`PrescriptionCard`**: `RX-YYYYMM-XXXX`, doctor & MCRN, status (`DRAFT`, `FINALIZED`, `PUBLISHED`, `VOIDED`), SHA-256 short digest, QR verify link, PDF download button.
- **`PaymentCard` & `PriceBreakdown`**: Transparent itemized fee, travel fee, 18% GST (`CGST 9% + SGST 9%` or `IGST 18%`), receipt/invoice number, payment method badge.
- **`SmartQueueTracker`**: Signature Phase 7 widget displaying token, active token, patients ahead, EWT range, confidence pill (`HIGH`/`MEDIUM`/`LOW`), live vs fallback traffic indicator, recommended departure time, 15m arrival buffer, 14-state journey timeline, and textual screen-reader summary.
- **`ProviderMarketplaceCard`**: Verified qualification pill, service radius, transparent pricing, genuine rating count (only from completed visits), "Book Visit" CTA.
- **`AiSafetyBanner`**: Mandatory assistive-only disclaimer banner, doctor approval checkbox/button, and 112/108 emergency triage red banner.
