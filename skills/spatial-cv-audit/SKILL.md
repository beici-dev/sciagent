---
description: Measure how much of a reported cross-validation score is an artefact of the split.
tools: read, exec
---

# Spatial cross-validation audit

A random split over spatially autocorrelated data reports skill the model does not have. The job is
to measure the gap, not to assert it exists.

## Procedure

1. **Reported score.** The split the manuscript used. Treat it as an upper bound.
2. **Blocked score.** The same model, same features, folds grouped by contiguous ground. Report the
   block size you chose and why.
3. **Buffer score.** Remove every training sample within a stated radius of every known deposit, and
   evaluate on the withheld deposits. This is the deployment number.
4. **Residual range.** Out-of-fold residuals, aggregated within cells, variogram, range in
   kilometres. Use the raw residual and the variogram will return the lower bound of your search
   every time: a probability residual carries irreducible variance near 0.25 that swamps the signal.

## What each number means

The blocked score is what to plan on. The difference between reported and blocked is the artefact.
The difference between blocked and buffered is how much of the apparent skill lives in the halo
around known deposits.

## Do not

Do not report the locatability index as a comparable quantity. On one feature set, changing only the
grid used to define a position moves it from 1.76 to 3.72 times chance. It is not a property of the
data.

Do not claim the magnitudes transfer. The mechanism does; the numbers do not.