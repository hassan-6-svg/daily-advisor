# SmartCity Budget AI (v2.0)

An offline-first Progressive Web App (PWA) for renters and individuals planning and tracking a monthly salary — built with plain HTML, CSS, and JavaScript (no build step, no external dependencies).

## What's New in v2.0

1. **Fixes the Mid-Month / 2-Day Compression Bug (`Payday Cycle` + `Smart Pace`)**:
   - **Payday Salary Cycle**: Start your 30-day cycle on your actual payday (or today, e.g., Nov 20 → Dec 19) instead of forcing every user into the 1st–30th calendar month.
   - **Smart Pace Engine**: Even in Calendar Month mode with only 2 days left in the month, Smart Pace caps your daily target to a sustainable 1/30th daily rate and locks unspent earlier-month money as **Protected Surplus** rather than telling you to spend your entire monthly budget in 2 days.
   - **Prior Spent Field**: Optionally enter how much you already spent earlier in the cycle before setting up the app.

2. **Weekday & Weekend Daily Spending Plan (`Daily Plan` tab)**:
   - Automatic day-by-day budget schedule for your entire cycle.
   - **Weekend Budget Boost**: Configure weekend days (`Sat & Sun`, `Fri & Sat`, `Fri–Sun`, or `Sun only`) and a multiplier (`1.0×`, `1.25×`, `1.5×`, `1.75×`, `2.0×`) so weekends automatically get more spending room.
   - **Custom Day Overrides**: Tap any specific day in the schedule to add/subtract an event allowance (e.g., family dinner, travel) and add a note.

3. **Comprehensive Monthly Items & Manual Planner (`Items` tab)**:
   - Includes **40+ essential & optional monthly items** across 7 groups: *Housing & Utilities*, *Daily Food & Kitchen*, *Transportation & Commute*, *Education & Career*, *Cleaning & Household*, *Personal Care & Health*, and *Lifestyle & Optional*.
   - Every item is tagged **Mandatory** or **Optional**, shows frequency (`Daily` / `Weekly` / `Monthly`) and estimated monthly cost, and supports 1-tap logging to your Daily Log.
   - **Manual Add & Edit**: Manually add any custom item with its own category, Mandatory/Optional priority, frequency, and cost, or tap any item's cost pill to edit/exclude/remove it.

4. **Real Thinking AI Financial Manager (`AI Advisor` tab)**:
   - Supports **Google Gemini Thinking API** (`gemini-3.8-flash`, `gemini-4-argon`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`) with configurable thinking depth (`HIGH` / `MEDIUM` / `LOW`), plus **OpenAI (`o3-mini`, `gpt-4o-mini`)**, **Groq (`deepseek-r1-distill-llama-70b`)**, **OpenRouter**, or any **Custom OpenAI-compatible endpoint**.
   - **Reasoning Trace Viewer**: Inspect the AI's step-by-step thinking process in an expandable drawer.
   - **4 Smart Workflows**: *Full Monthly & Daily Plan*, *Audit Mandatory vs Optional*, *Weekend & Meal Strategy*, and an interactive *Ask AI* bar — plus 1-tap **Apply AI Adjustments**.

## Deploy to GitHub Pages

Upload the contents of `smartcity-budget-ai/` directly to the root of your GitHub repository (`index.html`, `styles.css`, `app.js`, `sw.js`, `manifest.json`, `icons/`, `README.md`), then enable **Settings → Pages → Deploy from branch `main` / `/ (root)`**.

> Note: `CACHE_VERSION` in `sw.js` has been bumped to `"v2"` so existing installed clients cleanly update to the new version.
