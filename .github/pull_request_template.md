## What and why

<!-- One paragraph. What changes for the person using it? -->

## Checklist

- [ ] `npm run verify` passes (typecheck, unit, build, budget)
- [ ] `npm run test:e2e` passes (Chromium + Firefox)
- [ ] `npm run perf` passes if anything on the boot or interaction path changed
- [ ] New behaviour has a test that names the behaviour
- [ ] Negative case covered (refusal, denial, malformed input)
- [ ] No new runtime dependency
- [ ] Colours and spacing come from `design/tokens.css`
- [ ] Anything new that can be lazy is lazy (chunk, not entry)
