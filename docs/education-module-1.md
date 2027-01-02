# Horizon educational tools — Module 1
Scope: hypothetical long binary-contract calculator, no order placement, credentials, real account, market feed, paper ledger changes, or forecast fee/risk policy changes.

## Integration blueprint
- Existing TanStack Start / React / TypeScript / Tailwind application on Render.
- `src/components/desk/EducationCalculator.tsx` provides the interactive, responsive calculator on the existing `/desk/paper-trading-ev` route via `src/components/desk/ResearchDesk.tsx`.
- `src/lib/desk/education-calculator.ts` contains stand-alone exact arithmetic and validation. No network or production trading/fee import.
- Paired Vitest source tests exercise official rounding examples, crossing, grids, hypothetical loss-budget boundaries, invalid inputs and rendered interactions.
- The existing layout regression workflow has explicit changed-file triggers for the calculator.
- **Module 2 remains paused** pending owner confirmation: an independent public proxy widget in Prediction Engine (`/desk/prediction-engine`), with fail-closed data coverage and clearly distinct from actual licensed BRTI settlement. No new feed or live prediction changes.
- **Module 3 remains paused** pending owner confirmation: plain-language guide under `/methodology` and distinct simulated outcome log. No actual wager or automated exits.

## Sources and model
As reviewed 2027-01-02, [official general schedule](https://kalshi.com/docs/kalshi-fee-schedule.pdf), effective July 7, 2026, uses a standard model coefficient of 0.07 multiplied by quantity and P(1-P), and a designated maker coefficient of 0.0175 where applicable. The [current schedule](https://kalshi.com/fee-schedule) lists series-specific exceptions. These are example scenarios, not claims about the current contract.
[Fee rounding](https://docs.kalshi.com/getting_started/fee_rounding): the model fee is rounded upward to the microdollar; direct account balance changes align to $0.0001 and non-direct $0.01. Single illustrative buy rounds debit upward, sell proceeds downward; no split-fill rebates modeled. [Fixed point documentation](https://docs.kalshi.com/getting_started/fixed_point_migration) requires the actual market price_ranges to determine its valid tick grid. Whole-cent and tapered grids are user-selected examples.
- Hold to settlement: sample payout is quantity × $1 if correct, $0 if wrong; net profit if correct = payout − total entry cost. Maximum loss = total debit. Break-even win fraction = total debit / maximum payout. Wins needed to offset a single full loss are rounded up when each win has positive net profit; otherwise unavailable.
- Hypothetical spread, crossing classification and separate exit fill are modeled only with the entered examples; liquidity, actual fees and market depth unknown.
- Loss budget is user-entered hypothetical bankroll × selected percentage; maximum quantity is arithmetic capacity within the given cap and not a recommended wager size. The app cannot place or manage orders.
