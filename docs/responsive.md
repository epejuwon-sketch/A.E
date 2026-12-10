# Responsive foundation

The iPhone XR at **414 × 896 CSS pixels** is the primary design and test baseline. Layouts for
other phones, tablets and desktops derive from the same tokens rather than being desktop designs
squeezed smaller.

## Breakpoints

| Range        | Layout                                              | Navigation                                      |
| ------------ | --------------------------------------------------- | ----------------------------------------------- |
| `< 768px`    | Single column: top bar, scrolling content, composer | Five-item bottom tab bar with safe-area padding |
| `768–1023px` | Compact 76px rail, full-height content              | Icon rail with accessible labels                |
| `≥ 1024px`   | 248px rail with wordmark, labels and status footer  | Full labelled rail                              |

Breakpoints respond to available width, never to a user-agent model name.

## Device handling

- **Safe areas.** `viewport-fit=cover` plus `env(safe-area-inset-*)` padding on the top bar, tab bar,
  page gutters and composer.
- **Keyboard awareness.** `ViewportSync` reads `window.visualViewport`, publishes
  `--ae-viewport-height` and `--ae-keyboard-inset`, and the shell sizes itself from those values. The
  composer rises above the iOS/Android keyboard instead of hiding behind it.
- **Touch targets.** Navigation items are at least 44 × 44 px; primary actions use 44 px minimum
  height. Hover effects are decorative and never the only affordance.
- **Typography.** A 15px base with fluid display sizing (`clamp`) and generous line height; text wraps
  with `overflow-wrap: anywhere` inside chat and cards.
- **No horizontal overflow.** Grid children use `minmax(0, 1fr)` and `min-width: 0`; the Playwright
  suite asserts `scrollWidth <= clientWidth` on the document and every scroll container. The plan
  panel uses the same content column and collapses its header at 600px so long task titles wrap.
- **Landscape.** Phones in landscape collapse tab labels and reduce empty-state padding so the
  composer remains visible.
- **Motion.** `prefers-reduced-motion` is honoured globally; Settings also offers an explicit
  "Reduce motion" preference persisted on the device.
- **Cost.** No animation loops, no polling, no heavy imagery. Ambient light is a static CSS gradient.
  The only client-side timers are viewport resize handlers, which are frame-throttled.

## Design tokens

`src/design/tokens.css` defines colour, typography, spacing, radii, elevation, motion and layout
variables. `src/design/components.css` consumes only those tokens. Tailwind v4 maps a subset into
utilities through `@theme inline` in `src/app/globals.css`, so utility and component code cannot
drift apart.

## Verification

Playwright projects: `iphone-xr` (414 × 896, mobile + touch), `android-phone` (360 × 800), `ipad`
(768 × 1024), `desktop` (1440 × 900). Every project runs the route, overflow, navigation and
security suites; phone-only checks cover tap targets and landscape.

```bash
npm run build
npm run test:e2e
```

Results are recorded in the Prompt 01 completion report and extended by each later feature gate. Coverage includes: all five routes render
with a single `h1`; no horizontal overflow at any tested viewport; the rail/tab bar swap at 768px;
labels appear at 1024px; tap targets ≥ 44px on phones; composer visible in portrait and landscape;
`--ae-viewport-height` populated by the visual-viewport hook. Prompt 24 adds `/media` to the route
overflow matrix and checks that the media library and the chat image studio fit every project
viewport.

## Known limitation

Playwright emulates the viewports; it is not a physical iPhone XR. Safe-area insets resolve to `0px`
in emulation, so notch/home-indicator spacing must be confirmed once on hardware during the next
prompt.
