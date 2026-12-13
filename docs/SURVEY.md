# Domain generality in automated-research systems: what is declared against what is implemented

A measurement over **57 open-source systems**, run with `tools/audit-systems.mjs`.

Two architectures express domain knowledge, and a detector that knows only one of them reports the
other as absent. The **routing** form swaps a prompt bank per domain. The **loading** form hands the
harness a pack of `SKILL.md` files and lets the model choose. A third pattern has no domain concept
at all and organises its prompts by **agent role** — `outline`, `format`, `section_writing` — which
looks like a bank table and is not one.

The measurement that matters for the routing form is **orphans**: declared domains with no behaviour
of their own, that is, profiles minus banks.

## Result

| class | count | meaning |
|---|---:|---|
| NONE | 20 | no domain layer and no claims about one |
| THIN | 16 | one or two prompt files, no architecture |
| SKILLS | 14 | a `SKILL.md` pack, loading architecture |
| ROLE_MODULES | 6 | prompt modules by agent role, no domain concept |
| **DECLARED_ONLY** | **1** | **profiles declaring many domains, banks covering few** |
| IMPLEMENTED | 0 | a domain layer whose banks match its profiles |

## The single case

| repository | stars | profiles | banks | orphans | skills | routing fallback |
|---|---:|---:|---:|---:|---:|---|
| aiming-lab/AutoResearchClaw | 15,073 | 29 | 3 | **26** | 41 | yes |

Its fallback is explicit in the source. `researchclaw/domains/adapters/generic.py` documents itself as
a "fallback for unknown/new domains", and `prompts/manager.py` returns the machine-learning bank for
any profile identifier it does not recognise.

## What this does and does not show

**It shows** that in a sample of 57 systems, no system implements the domain generality its profile
architecture implies, and the one that came closest leaves 26 of 29 declared domains without a bank
of their own.

**It does not show** that the other 56 are deficient. Twenty have no domain layer because they do
not claim one: AI-Scientist and AI-Researcher are machine-learning systems by design. Fourteen use
the loading architecture, which is a different and arguably better answer — the model reads the
relevant skill instead of the system routing to a bank it may not have. Six organise by agent role,
which is a sensible design for a writing pipeline and has nothing to do with domains.

**So the headline remains a case study with a large denominator.** "Most automated-research systems
overstate domain generality" is not supported: most do not make the claim in that form. What is
supported is narrower and still worth reporting — the architecture that *does* make the claim, in the
most-starred system that ships it, is 90 percent hollow.

## Why the one case still matters

A domain profile that resolves to the machine-learning bank is not a cosmetic mismatch when the data
are spatially autocorrelated. The machine-learning prompt asks for a train/test split; a random split
on autocorrelated data reports skill the model does not have. On a public British Columbia
geochemical survey the same data gives AUC 0.931 under a random split, 0.881 under grouped folds on
1-degree blocks, and 0.856 when every training sample within 25 km of a known deposit is withheld.

A system that routes a geoscience profile to the ML bank therefore produces the first number and
calls it a result. That consequence needs one case, not fifty-seven.

## Three defects this measurement had

Recorded because a survey whose instrument is not audited is worth nothing, and this one was wrong
three times before it was right.

**One. The fallback detector fired on a matplotlib style.** An early regex matched any "fallback" in
the tree and reported `style_config.py` — "seaborn-v0_8-whitegrid if SciencePlots is not installed" —
as a domain-routing fallback. It counted 8 of 16 systems as having one. The pattern now requires a
bank, prompt, or domain within the same clause, and files whose path names a styling concern are
excluded. Corrected count: 1 of 57.

**Two. The first classification reported 13 of 16 as having no domain abstraction**, because the
detector only recognised the routing architecture. The loading architecture was invisible to it.
Adding a `SKILL.md` count moved those systems to a category that describes what they do.

**Three. The corrected version then reported 5 systems as IMPLEMENTED**, counting role-specific
prompt files as domain banks. `paper-orchestra`'s seven "banks" are `lit_review`, `sxs_quality`,
`content_refinement`, `format`, `literature_review`, `outline` and `section_writing` — each an agent,
none a domain. A `ROLE_MODULES` category now separates the two. Corrected count: 0 IMPLEMENTED.

Each defect moved the result toward a stronger claim. The first said 8 of 16 had routing fallbacks;
the truth was 1 of 57. The third said 5 systems implemented domain generality; the truth was none.

## Reproducing

```
GITHUB_TOKEN=... node tools/audit-systems.mjs --list tools/candidates.txt
```

Two to five API requests per repository; 57 repositories take about four minutes. The classification thresholds are in `classify()` and the
measurement is `orphans = max(0, profiles - banks)`.

## Two defects this measurement had, and how they were caught

Recorded because a survey whose instrument is not audited is worth nothing.

**The fallback detector fired on a matplotlib style.** An early regex matched any "fallback" in the
tree and reported `style_config.py` — "seaborn-v0_8-whitegrid if SciencePlots is not installed" — as a
domain-routing fallback. It counted 8 of 16 systems as having one. The pattern now requires a bank,
prompt, or domain within the same clause, and files whose path names a styling concern are excluded.
The corrected count is 1 of 16.

**The first classification reported 13 of 16 as having no domain abstraction**, because the detector
only recognised the routing architecture. The loading architecture was invisible to it. Adding a
`SKILL.md` count moved those systems to a category that describes what they actually do.