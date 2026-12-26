# Heft

Heft weighs the overnight news and forecasts whether the Nasdaq will close higher.

![The dashboard on 24 December 2026](figures/dashboard.png)

## Problem

Dozens of market headlines appear between two trading sessions. Many repeat each other, and nobody can see how much each one should count. Investors tend to react to news that is old or merely loud ([Tetlock 2011](https://doi.org/10.1093/rfs/hhq141), [Barber and Odean 2008](https://doi.org/10.1093/rfs/hhm079)).

Heft puts every story on a scale. You see which side it lands on, how many points it moves the forecast and what would change without it.

It is made for private investors and students who want to see what the news adds up to before they act on a single headline.

## Run it

Python 3.11 or newer. No key and no graphics card needed.

```
pip install -r requirements.txt
python app.py
```

Open http://localhost:8000. The first start downloads about 120 MB of models and news.

```
python -m pytest     # tests
python evaluate.py   # learns the rule again and repeats the evaluation, about 7 minutes plus a 580 MB download
```

## What you can do

1. Watch the news land on the scale, live or replayed for any session since 10 November 2026.
2. Click a story to see why it counts, then lift it off and watch the forecast change.
3. Write your own headline and see what it would weigh.
4. Drag along the pen line to go back to any moment of the night. Loops mark the heaviest stories.
5. Follow companies and see what their news weighs.
6. Check every past forecast against what really happened.

## How it works

1. **Collect.** Market headlines from the last close until 9:00 in New York, 30 minutes before the opening. Nothing later is used.
2. **Merge.** Sentence embeddings find headlines that tell the same story. Copies count as one story.
3. **Judge.** Each headline gets a tone from -1 to 1: the average of a small financial language model and a short list of clear market words.
4. **Weigh.** Forecast = 54% + 36 × the average tone of all stories. Both numbers were learned from 554 past sessions.

| Design choice | Reason |
| --- | --- |
| A straight line instead of a bigger model | Every story has an exact share, so the scale shows the real calculation and not an explanation added afterwards. |
| The whole Nasdaq instead of single stocks | For single stocks, the news said nothing about the next day in our tests (AUC 0.50). |
| Only news before the opening | During the session headlines describe what prices already did. That looks like skill but is none. |
| Models that run on a laptop | Anyone can repeat the results without a paid service. |

## Results

The baseline always gives the usual chance of a rise, which means it always says up. AUC is 0.5 for guessing and 1 for perfect. A lower Brier score is better. Brackets are 95% bootstrap intervals.

| | 2010 to 2020 | 10 Nov to 24 Dec 2026 |
| --- | --- | --- |
| Sessions | 380 | 32 |
| Heft right | 55.3% [50.3, 60.0] | 62.5% [46.9, 78.1] |
| Always up right | 54.7% | 50.0% |
| Heft AUC | 0.618 [0.560, 0.674] | 0.684 [0.490, 0.862] |
| AUC of the word list alone | 0.618 | 0.672 |
| AUC of yesterday's direction | 0.528 | 0.508 |
| Heft Brier | 0.2392 | 0.2300 |
| Baseline Brier | 0.2492 | 0.2516 |

For 2010 to 2020 each year was forecast with a rule learned only from earlier years.

| Heft said, 2010 to 2020 | Sessions | The Nasdaq rose |
| --- | --- | --- |
| below 50% | 102 | 49.0% |
| 50 to 60% | 183 | 49.7% |
| above 60% | 95 | 70.5% |

What this means:

1. Counting right and wrong, Heft barely beats always saying up. Its value is in the size of the chance: when it said more than 60%, the Nasdaq rose far more often.
2. The language model adds nothing measurable over the word list. It is kept because it can judge headlines without any of those words.
3. The season test is too short to prove anything.

All numbers are in [`figures/results.json`](figures/results.json).

## Limitations and risks

1. **No way to make money.** Heft forecasts from the last close. Futures trade all night, so much of the move is often in the price at the opening. We did not test trading or costs.
2. **It misreads headlines.** Irony, comparisons and mixed news confuse it. "Gas stocks" can count as shares. Your own headline shows this quickly.
3. **It does not know importance.** A war and a small company report can weigh the same.
4. **Some choices were made with the test data in view.** We compared several ways to average the tone, and fixed phrases such as "erase rally" after seeing them on the scale. The scores hardly changed, but only sessions from 28 December 2026 on are truly unseen. The track record shows replayed forecasts, not ones published in advance.
5. **Old and new news differ.** The history is a sample of about a tenth of one archive and ends in 2020. Its times are labelled UTC but are New York times, which we corrected.
6. **It depends on free sources.** If the news archive goes offline, a first start fails. Later starts within 12 hours use the local copy.

Heft is an experiment, not investment advice.

## Sources

| What | Used for | Licence |
| --- | --- | --- |
| [FNSPID](https://huggingface.co/datasets/Zihan1004/FNSPID) by Dong, Fan and Peng | Headlines 2007 to 2020 | CC BY-NC 4.0 |
| [TigZig news archive](https://huggingface.co/datasets/amarharolikar/financial-news-headlines-daily) and API by Amar Harolikar | Headlines since November 2026 | Headlines belong to their publishers |
| [NASDAQCOM](https://fred.stlouisfed.org/series/NASDAQCOM), Nasdaq via FRED | Results | See FRED |
| [DistilRoBERTa financial news](https://huggingface.co/mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis) by Manuel Romero, [converted](https://huggingface.co/Xenova/distilroberta-finetuned-financial-news-sentiment-analysis) by Xenova | Tone | Apache 2.0 |
| [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) by Minish | Merging stories | MIT |
| [Urbanist](https://github.com/coreyhu/Urbanist) by Corey Hu | Font | OFL 1.1 |

Apart from the screenshot, no headlines are stored in this repository. They are downloaded when you start Heft.

Libraries: FastAPI, uvicorn, pandas, NumPy, scikit-learn, ONNX Runtime, Tokenizers, model2vec, huggingface_hub, pytest.

Made by Yann Klees with an AI coding assistant.
