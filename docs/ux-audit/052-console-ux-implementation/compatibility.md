# Ant compatibility evidence

Issue #160 / spec 052 user story 1 is an admission probe, not a customer-surface migration. The production application entry remains independent of the candidate entry and policy is unchanged.

## Exact candidate

- `antd` 5.29.3 (exact direct dependency), whose published peer range is React and React DOM `>=16.9.0`.
- `@ant-design/static-style-extract` 1.0.3 (exact development dependency), whose published peer ranges are Ant `^5.3.0` and React/React DOM `>=16.9.0`.
- The locked application resolves React and React DOM 19.3.0. The candidate uses the extractor's linked-file cache manifest, `motion: false`, and `wave.disabled: true`.
- `npm run extract:ant-candidate` writes ignored `public/ant-candidate.css` and `public/ant-candidate.html`; the normal production build copies them as same-origin artifacts and emits the CSP-safe external module `/assets/ant-candidate.js`.

## Admission result

Admitted after the production-build gate: Button, Typography, Alert, and Tag. The mandatory subset therefore has no blocking no-go. The harness verifies named controls, native validation-error focus, initial heading focus, single-flight pending state, a labelled native-dialog alternative with keyboard containment and invoker restoration, static style loading, responsive reflow, reduced motion, and forced colors.

Rejected: Ant Form, Input, List, Descriptions, Select, Modal, and Drawer. Form generates an unextracted responsive style and a status Tag generates an unextracted preset style, so the harness retains native form controls and a plain admitted Tag. The open overlay probes also emit inline positioning/layout style attributes that the unchanged `style-src 'self'` policy refuses. They are not present in the application entry and no dependent migration starts. Native select remains required; the existing focus-contained application drawer remains in place; confirmation retains the native-dialog/tested-inline path owned by later stories. No `unsafe-inline`, remote asset, notification portal, Ant Table, or pagination exception is admitted.

## Commands and results

Final local verification on 2026-10-17:

```text
npm ci                                                                    PASS (11s)
npm run lint                                                              PASS (<1s)
npm run typecheck                                                         PASS (5s)
npm test -- --reporter=line                                               PASS (355 passed, 159 skipped; 2.6m)
SCREENSHOTS=1 npx playwright test tests/screenshots.spec.ts --grep ant-candidate --reporter=line
                                                                          PASS (2 passed; 12s)
```

The named acceptance fixtures are `ux052_us1_s1`, `ux052_us1_s2`, and `ux052_us1_s3` in `tests/ant-compatibility.spec.ts`. The inspected 1280×900 and 390×844 candidate captures were correctly styled, contained, and free of horizontal overflow. Generated proof images remain ignored; CI uploads the `screenshots-<head sha>` artifact.
