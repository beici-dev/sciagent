# Domain generality in automated-research systems: what is declared against what is implemented

A measurement over 16 open-source systems, run with `tools/audit-systems.mjs`.

Two architectures express domain knowledge, and a detector that knows only one of them reports the
other as absent. The **routing** form swaps a prompt bank per domain. The **loading** form hands the
harness a pack of `SKILL.md` files and lets the model choose. Both are real; they are counted
separately.

The measurement that matters for the routing form is **orphans**: declared domains with no behaviour
of their own, that is, profiles minus banks.

## Result

| repository | stars | profiles | banks | orphans | skills | routing fallback | class |
|---|---:|---:|---:|---:|---:|---|---|
| bytedance/deer-flow | 86,402 | 0 | 4 | 0 | 33 | – | SKILLS |
| K-Dense-AI/scientific-agent-skills | 60,382 | 0 | 0 | 0 | 177 | – | SKILLS |
| wanshuiyin/Auto-claude-code-research-in-sleep | 20,789 | 0 | 0 | 0 | 197 | – | SKILLS |
| dzhng/deep-research | 19,991 | 0 | 0 | 0 | 0 | – | NONE |
| SakanaAI/AI-Scientist | 15,117 | 0 | 0 | 0 | 0 | – | NONE |
| **aiming-lab/AutoResearchClaw** | 15,073 | **29** | **3** | **26** | 41 | **yes** | **DECLARED_ONLY** |
| Master-cai/Research-Paper-Writing-Skills | 8,987 | 0 | 0 | 0 | 1 | – | THIN |
| WUBING2023/PaperSpine | 6,571 | 0 | 0 | 0 | 14 | – | THIN |
| HKUDS/AI-Researcher | 5,944 | 0 | 0 | 0 | 0 | – | NONE |
| OpenNSWM-Lab/FAROS | 3,061 | 0 | 0 | 0 | 0 | – | NONE |
| PKU-DAIR/AutoSci | 1,750 | 0 | 0 | 0 | 87 | – | SKILLS |
| lishix520/academic-paper-skills | 1,532 | 0 | 0 | 0 | 2 | – | THIN |
| ustc-ai4science/Science-Star | 757 | 0 | 0 | 0 | 0 | – | NONE |
| Boom5426/Nature-Paper-Skills | 725 | 0 | 0 | 0 | 28 | – | SKILLS |
| Denario-AI/Denario | 626 | 0 | 3 | 0 | 0 | – | IMPLEMENTED |
| KalarisLabs/research-agent-skills | 274 | 0 | 0 | 0 | 283 | – | SKILLS |

## What this does and does not show

**It shows** that of 16 systems, exactly one declares domains through routed profiles at scale, and
in that system 26 of 29 declared domains resolve to a bank written for some other domain. The
fallback is explicit in the source: `researchclaw/domains/adapters/generic.py` documents itself as a
"fallback for unknown/new domains", and `prompts/manager.py` returns the machine-learning bank for
any profile identifier it does not recognise.

**It does not show** that the other 15 systems are deficient. Five have no domain layer because they
do not claim one — AI-Scientist and AI-Researcher are machine-learning systems by design. Six use the
loading architecture, which is a different and arguably better answer: the model reads the relevant
skill instead of the system routing to a bank it may not have.

**So the headline is a case study, not a survey.** One system routes domains through profiles; that
system's routing is 90% hollow. A claim of the form "most automated-research systems overstate their
domain generality" is not supported by these 16 repositories, because most of them do not make the
claim in that form.

## Why the one case still matters

A domain profile that resolves to the machine-learning bank is not a cosmetic mismatch when the data
are spatially autocorrelated. The machine-learning prompt asks for a train/test split; a random split
on autocorrelated data reports skill the model does not have. On a public British Columbia
geochemical survey the same data gives AUC 0.931 under a random split, 0.881 under grouped folds on
1-degree blocks, and 0.856 when every training sample within 25 km of a known deposit is withheld.

A system that routes a geoscience profile to the ML bank therefore produces the 0.931 and calls it a
result. That is the consequence worth reporting, and it needs one case, not twenty.

## Reproducing

```
GITHUB_TOKEN=... node tools/audit-systems.mjs --list tools/candidates.txt
```

Two to five API requests per repository. The classification thresholds are in `classify()` and the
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