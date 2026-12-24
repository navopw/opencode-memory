# Benchmark

`bun run bench` scores the real retrieval code against labelled cases. The first
table uses 107 memories and 268 queries in `bench/dataset.ts`, covering English and
German paraphrases, literal keyword matches, cross-lingual retrieval, and nonsense
queries that should return nothing.

```
model                                     recall@5 MRR@5  para   lex   xling  best t F1    noise
keyword only (no model)                     75%      65%    75%   100%   51%  0.06     58%    5%
bge-small-en-v1.5                           82%      74%    91%   100%   53%  0.77     63%    0%
multilingual-e5-small                       87%      79%    88%   100%   75%  0.91     61%    0%
multilingual-e5-small [WRONG cls pooling]   83%      75%    82%   100%   70%  0.98     61%    5%
bekko-embedding-v1-a25m (default)           93%      87%    88%   100%   96%  0.50     69%    0%
paraphrase-multilingual-MiniLM-L12          87%      80%    84%   100%   79%  0.59     64%    0%
all-MiniLM-L6-v2 (english only)             81%      74%    93%   100%   47%  0.53     64%    0%
```

`paraphrase-multilingual-MiniLM-L12` was the default up to 0.5.0. `noise` is the
share of nonsense queries that would still inject something. `best t` is the
threshold maximising F1 in this table.

The other tables use the default threshold and the selection of the message hook.
Each cell shows the memories found, or the messages without a matching memory that
get a wrong one. The first of them covers what people really send: short
follow-ups, German messages, long pastes with a question before or after them, and
ten more languages (`bench/field.ts`).

```
model                                     everyday  german      long       language
keyword only (no model)                   0/12      2/4   0/8   5/8   2/6  15/16 0/5
bge-small-en-v1.5                         0/12      2/4   3/8   6/8   2/6  15/16 0/5
multilingual-e5-small                     0/12      3/4   6/8   7/8   6/6  15/16 0/5
bekko-embedding-v1-a25m (default)         0/12      3/4   0/8   6/8   1/6  15/16 0/5
paraphrase-multilingual-MiniLM-L12        0/12      3/4   0/8   3/8   1/6  15/16 0/5
all-MiniLM-L6-v2 (english only)           0/12      3/4   4/8   3/8   1/6  15/16 4/5
```

The second one holds harder cases in twelve languages (`bench/fresh.ts`): question
and memory in the same language, in two languages, tasks with code instead of
questions, near misses that only share words or the topic, small talk, and pastes.

```
model                                     same   cross  dev    near   chat   long
keyword only (no model)                   16/42  3/53   3/25   5/30   2/14   6/9  2/7
bge-small-en-v1.5                         22/42  3/53   4/25   7/30   1/14   6/9  4/7
multilingual-e5-small                     24/42  3/53   4/25   7/30   2/14   7/9  6/7
bekko-embedding-v1-a25m (default)         22/42  16/53  5/25   3/30   0/14   6/9  1/7
paraphrase-multilingual-MiniLM-L12        19/42  20/53  4/25   4/30   0/14   5/9  0/7
all-MiniLM-L6-v2 (english only)           30/42  3/53   2/25   16/30  4/14   6/9  2/7
```

## Why bekko is the default

It ranks best, above all across languages, with half the download and half the
memory of the model before it. That shows in `memory_recall`. For the memories added
to messages the gain is smaller, because one fixed threshold has to fit everything
and a match across languages scores lower than one within a language: in the hard
cases above, fewer of those get over the threshold than with the model before.

Its threshold is 0.52, not the 0.50 of the first table, which has no near misses.
Over all 501 messages F1 is flat between 0.48 and 0.55, at 64%. 0.52 is the lowest
value in that range at which no more messages get a wrong memory than with the model
before: 5 of the 103 that match nothing. At 0.50 it is 8.

## Near-duplicates

`memory_save` should refuse a memory that is already there in other words, and save
one that only looks like it. `bench/duplicates.ts` holds 75 pairs that say the same,
83 that differ in one detail such as a number, a name or a "not", and 20 that state
another fact in other words as well. Each cell shows how many of them are refused.

```
model                                     same    one detail  other words
bge-small-en-v1.5                         54/75   2/83        3/20
multilingual-e5-small                     58/75   2/83        4/20
bekko-embedding-v1-a25m (default)         53/75   0/83        4/20
paraphrase-multilingual-MiniLM-L12        35/75   0/83        1/20
all-MiniLM-L6-v2 (english only)           30/75   1/83        2/20
```

By similarity alone, as up to 0.5.0, the former default refused 44, 20 and 1 of
them. No threshold separates the first two groups; see
[Near-duplicates](architecture.md#near-duplicates) for what does. The limit of
each model and that rule were chosen with these pairs, so expect less on others: of
38 other repeats, many of them with a single other word, the default refused 9.

## Easy to get wrong

- **Keyword fallback is much worse than embeddings**, 75% against 93% recall. It
  is a safety net for a cold or broken model, not an equivalent path.
- **Pooling matters.** The same model with CLS instead of mean pooling loses 4
  points of recall and 6 points on paraphrases, while still producing vectors
  that look perfectly normal.
- **Thresholds do not transfer.** Relevant and irrelevant pairs average 0.79 and
  0.49 under bge-small, but 0.93 and 0.77 under multilingual-e5. A single global
  default cannot serve both.

`bun run smoke` is a faster end-to-end check against the real default model,
useful after changing the model or its profile.

All tables were last reproduced on 2026-12-24.
