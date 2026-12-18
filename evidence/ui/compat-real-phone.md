# Real-phone check (to be filled in by the person holding the phone)

**Status: PARTIAL (2026-12-18).** The team reported in chat that the app loaded and worked on a real phone over Wi-Fi (served from the laptop at port 3000). The table below is still blank: the phone model, the browser and the result of each step were not given, and nothing is filled in that was not reported. Automated Chromium runs at 375 px (Playwright, mobile project) emulate a phone and are not this check.

## Setup
1. Use a deployed copy of the app (the Render deployment from `render.yaml`) or the dev server on your computer reached from the phone on the same network.
2. Sign in as `re@spectrace.test` (password in the README).

## Record for each step: pass or fail, and what you saw
| Step | Result | Notes |
|---|---|---|
| Phone model, OS version, browser and version | | |
| J1: open the requirements list. Rows show as cards (no table) | | |
| J1: search and a filter change the list | | |
| J1: open a requirement; criteria, History and Linked tests tabs work by touch | | |
| J2: New requirement, submit empty: field errors show | | |
| J2: fill title, statement, one criterion, save: it opens as a draft | | |
| J3 (sign in as `reviewer@`): open Reviews, approve a draft | | |
| Text is readable without zooming; nothing is cut off at the edges | | |
| Rotate to landscape: layout still works | | |

## Findings
(Write what failed and a screenshot name, or "none".)

Date, name of the tester:
