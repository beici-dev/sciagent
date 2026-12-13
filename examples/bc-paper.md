---
title: Three holdouts on a public geochemical survey
authors: beici-dev
---

## Abstract

Cross-validation with randomly drawn folds is the default way to report the skill of a spatial
classifier, and on autocorrelated data it overstates that skill. On {{dataset.samples}} stream-sediment
samples from {{dataset.name}}, replacing a random split with 1-degree spatial blocks moves AUC from
{{auc.random:.3f}} to {{auc.blocked_1deg:.3f}}, a gap of {{gap.point:.4f}} with a 95 percent interval of
[{{gap.lo:.4f}}, {{gap.hi:.4f}}]. Blocked validation is itself optimistic: withholding every sample
within 25 km of all {{dataset.deposits}} known deposits drops top-10 percent capture from
{{capture.random_pct}} percent to {{capture.buffered_pct}} percent, with a Wilson interval of
[{{capture.wilson_lo}}, {{capture.wilson_hi}}].

## Method

The model is fit once and evaluated three ways. A random 5-fold split gives AUC
{{auc.random:.3f}}. Grouped folds on 1 deg blocks give AUC {{auc.blocked_1deg:.3f}}; the same protocol
on 0.5 deg blocks gives {{auc.blocked_0_5deg:.3f}} and on 3 deg blocks {{auc.blocked_3deg:.3f}}. With
every training sample within 25 km of a known deposit withheld, AUC is {{auc.buffered_25km:.3f}}.

The out-of-fold residual has an effective range of {{residual.range_km}} km, which is why the block
size changes the answer.

## Data

The survey contains {{dataset.samples}} samples, of which {{dataset.negatives}} are negatives and
{{dataset.positives}} are positives. Labels are drawn from {{dataset.deposits}} deposits.