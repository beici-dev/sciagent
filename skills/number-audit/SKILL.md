---
description: Every measured number in a manuscript must trace to a file a reader can open.
tools: read, exec
---

# Number audit

A number in a manuscript that is not in a result file cannot be checked by a reader, and a number
that cannot be checked is a liability the moment someone does the division.

## When to run

After any edit to a manuscript, and before any submission or archive.

## Procedure

1. Extract every decimal from the manuscript: paragraphs **and** tables. Tables are where the
   unsupported numbers hide.
2. For each decimal, search the result directory for a stored value that rounds to it at the same
   precision or finer.
3. Never compare at coarser precision than the manuscript writes. Rounding 7.82 to zero places gives
   8.0, which matches any 8 in any file; an audit that accepts that reports coincidence as
   provenance.
4. If the results are stored as proportions and the manuscript writes percentages, match both forms.
   A stored 0.262 must match a written 26.2, or every percentage silently escapes the check.
5. A number that appears nowhere is either an arithmetic derivation the text should show, or an
   error. Put the derivation in an allowlist with its formula, not just its value.

## What this catches

It catches a hand-edited number, a stale number copied from an earlier run, and a number that moved
when the calibration changed. It does not prove provenance; value matching produces coincidences.
Say so when reporting.

## Report

State the counts: distinct decimals, traced, unexplained. A run that reports "0 unexplained" without
the denominator is not a result.