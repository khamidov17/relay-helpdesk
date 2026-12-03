# Triage evaluation

Run with `npm run eval:triage -- --write` (add `--llm` with `AI_PROVIDER` and an API key to score a model).

**Read this honestly.** The set is 62 hand-written tickets in `eval/triage-set.jsonl`, labeled by the project author, not by independent annotators, and small enough that one ticket moves a score by about 1.6 points. The heuristic was not tuned on this set. Treat the numbers as a regression baseline, not a benchmark.

- Source revision: `d26b26d`
- Label mix, category: Billing 17, Technical 17, Account 15, General 13
- Label mix, urgency: high 20, normal 18, low 17, urgent 7
- Label mix, language: en 38, es 6, ru 4, fr 3, de 3, pt 3, zh 2, uz 2, it 1

### Heuristic (the default, no AI)

| Field | Accuracy |
| --- | ---: |
| category | 54.8% (34/62) |
| urgency | 32.3% (20/62) |
| language | 74.2% (46/62) |

Per label (correct/total):

- **category**: Account 7/15, Billing 7/17, General 13/13, Technical 7/17
- **urgency**: high 0/20, low 0/17, normal 18/18, urgent 2/7
- **language**: de 0/3, en 38/38, es 2/6, fr 0/3, it 0/1, pt 0/3, ru 4/4, uz 0/2, zh 2/2

_No LLM run is committed here: it needs an API key. The LLM path falls back to the heuristic on failure._
