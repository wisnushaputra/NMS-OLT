# DESIGN.md: Passnet NMS OLT Console

## Visual Direction
- **Identity:** Precision Telecom NOC Console matching the Passnet NMS visual world: deep slate-navy dark canvas, structured sidebar navigation, steel-blue primary actions, one row of filter tabs with counts, high-density ONU table, and a detail drawer with optical history chart.
- **Liveliness Dials:** `ENERGY 1` (calm operational clarity), `RHYTHM 2` (one filter row above a dense operational table), `MOTION 1` (subtle hover, focus, and sidebar transitions, disabled under `prefers-reduced-motion`).
- **Themes:** Dual working Dark (default slate-navy `#151D2B` for 24/7 NOC monitoring) and cohesive slate-blue Light companion (`#F1F4F8`), persisted in `localStorage`.

## Palette & Verified WCAG AA Contrast
- **Dark Mode (Default Passnet Slate-Navy):**
  - Sidebar `#111824`, Background `#151D2B`, Surface `#1B2434`, Subtle `#161F2E`, Hover `#212D40`, Selected `#20314A`
  - Border `#34445C` / subtle `#253145`
  - Primary Text `#E6EDF7` (13.22:1 on surface, 14.34:1 on bg)
  - Secondary Text `#8E9DB5` (5.67:1 on surface)
  - Primary Accent `#2864D8` (5.38:1 with `#FFFFFF` text) and `#73B0FA` accent text/focus (6.91:1 on surface)
- **Light Mode (Slate-Blue Matte Companion):**
  - Sidebar `#E9EEF5`, Background `#F1F4F8`, Surface `#FAFBFD`, Subtle `#EBF0F6`, Border `#9AA7B8` / subtle `#D4DCE6`
  - Primary Text `#1A2433` (15.09:1 on surface)
  - Secondary Text `#526175` (6.10:1 on surface)
  - Primary Accent `#255EC9` (5.96:1 with `#FFFFFF` text) and `#255EC9` link text (5.76:1 on surface)
- **Semantic Status & Optical Indicators (paired with icon/glyph + text, never color alone):**
  - `ONLINE` / `Normal`: Dark `#66CA93` (`7.74:1` on surface, `7.00:1` on `#173028`); Light `#264D3B` on `#EAF1ED` (`8.29:1`)
  - `DYING_GASP` / `Warning`: Dark `#E2B366` (`8.06:1` on surface, `7.72:1` on `#2E261A`); Light `#6E4C1E` on `#F4EFE4` (`6.74:1`)
  - `LOS` / `Critical`: Dark `#ED8288` (`6.04:1` on surface, `6.05:1` on `#341D24`); Light `#7A2E32` on `#F4E9E9` (`7.81:1`)
  - `OFFLINE`: Dark `#9BAAC0` (`6.60:1` on surface); Light `#44505C` on `#ECEFF2` (`7.14:1`)

## Typography
- **UI & Labels:** `IBM Plex Sans` (clean technical legibility for Indonesian & English NOC UI, with system sans fallback).
- **Telemetry & Identifiers:** `IBM Plex Mono` with `font-variant-numeric: tabular-nums` strictly for ID ONU, Serial Number, IP Remote, and dBm values so columns align vertically.

## Rationale Log (R-31)
- **Why deep slate-navy + steel-blue accents:** Matches the user's Passnet NMS reference while keeping contrast high (`>= 5.3:1`) without neon eye strain.
- **Why five menu entries:** Topology is a second view of Status PON, and sync history belongs to Daftar OLT. Badges appear only for things that need action (dead PON ports, unconfigured modems).
- **Why one filter row per page:** Each condition is filtered in exactly one place (the tab row, which also shows the counts). No KPI cards, status dropdown, or chips that repeat it.
- **Why rows open details:** Clicking a row opens the ONU drawer; copy buttons appear on hover or focus. Normal readings stay neutral so weak, critical, and down states are what stands out.
- **Why bottom navigation on phones:** Field technicians reach every page with one thumb tap.
- **Shared pieces:** `components/ui.tsx` (header, tabs, drawer, copy, empty/error states) and the component classes in `styles/index.css`.
