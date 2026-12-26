# Heft

Heft does the morning routine of a market desk: it shows where the Nasdaq 100 will probably close today, how sure that is and which news moved the price overnight.

![The dashboard on 24 December 2026](figures/dashboard.png)

## Problem

Before the New York market opens, professionals check the overnight price, the news, the economic calendar and how far prices usually move. Then they write down an expected range and review it after the close. Private investors see the same facts as loose headlines, without a sense of scale: is this move large, and what can still happen today?

Heft is made for private investors and students. It puts that routine on one screen and scores itself every day.

## Run it

Python 3.11 or newer. No key and no graphics card needed.

```
pip install -r requirements.txt
python app.py
```

Open http://localhost:8000. The first start downloads about 120 MB of models and news.

```
python -m pytest     # tests
python evaluate.py   # learns the rule again and repeats the evaluation, about 6 minutes plus a 580 MB download
```

## From the real routine to the screen

We read day reports of a rates analyst, an equities associate, a strategist and a former pit trader, two published morning notes and a field study of a trading room. No single person does all of this, but these steps came up again and again.

| Step | Source | On the screen |
| --- | --- | --- |
| What happened overnight? | [Rates analyst](https://www.wallstreetprep.com/knowledge/sales-trading-analyst-day-in-the-life/) | Black line, other markets below |
| Which news and data matter today? | [Former pit trader, CME](https://www.cmegroup.com/openmarkets/equity-index/plan-ahead---be-proactive--practical-advice-from-three-decades-o.html) | Dots for stories, diamonds for scheduled US data |
| How far can it still move? | [Published morning note](https://spotgamma.com/founders-note-for-2023-04-05-0716-am-est/) | Pink range |
| What is my view? | [Futures broker](https://optimusfutures.com/blog/a-day-in-the-life-of-a-futures-trader/) | Black card |
| Was I right? | [Futures broker](https://optimusfutures.com/blog/a-day-in-the-life-of-a-futures-trader/) | Track record |

The forecast is a fan because a [Bank of England study](https://www.bankofengland.co.uk/-/media/boe/files/working-paper/2026/anchors-aweigh-the-effect-of-communicating-forecast-uncertainty.pdf) found that people understand uncertainty far better from it than from a single number.

## How it works

1. **Price.** A contract on the Nasdaq 100 trades day and night on Hyperliquid. Its move since the last close is the middle of the forecast.
2. **Range.** The volatility index VXN says how far the market expects to move. The shape of the range comes from thousands of real sessions from 2007 to 2020. It widens hour by hour, as much as prices usually move in that hour.
3. **News.** Heft collects headlines from ten publisher feeds every minute and fills gaps from an archive. A language model merges copies of the same story, a second one judges the tone. The average tone shifts the forecast slightly.
4. **Lock.** At 9:00 in New York, 30 minutes before the opening, the forecast is fixed. After the close it is scored.

| Design choice | Reason |
| --- | --- |
| Range first, direction second | The range can be tested and holds. The direction stays uncertain. |
| News gets a small weight | The weight was learned from the data. A larger one would look better and be wrong. |
| One set of numbers for range and chance | The chart and the percentage can never contradict each other. |
| Price change after each story | It shows whether the market reacted. It does not prove that the story was the cause. |

## Results

The rule was learned only from earlier years. The 2026 sessions were never used to learn the range or the weight of news. Brackets are 95% bootstrap intervals.

| | 2010 to 2020 | June to December 2026 |
| --- | --- | --- |
| Sessions | 371 | 143 |
| Closes inside the 8 of 10 range | 84.9% | 80.4% |
| Closes inside the 5 of 10 range | 53.4% | 53.1% |
| Direction right | 65.0% [59.8, 70.1] | 74.1% [66.4, 81.1] |
| Baseline: always up | 51.5% | 49.0% |
| Brier score, lower is better | 0.2123 | 0.1578 |
| Brier score of the baseline | 0.2498 | 0.2499 |

Does the news help? The same sessions with and without it:

| | 2010 to 2020 | 10 Nov to 24 Dec 2026 |
| --- | --- | --- |
| Sessions | 371 | 32 |
| Direction right, price and news | 65.0% | 71.9% |
| Direction right, price only | 64.4% | 71.9% |
| Brier score, price and news | 0.2123 | 0.1640 |
| Brier score, price only | 0.2124 | 0.1656 |

Not measurably. By 9:00 the price already contains the news. Heft therefore uses news mainly to explain the night. For 2010 to 2020 the opening price of the fund QQQ stands in for the price before the opening. All numbers are in [`figures/results.json`](figures/results.json).

## Limitations and risks

1. **No way to make money.** The direction is often right because the market has already moved. That move is in the price at the opening. We did not test trading or costs.
2. **The range can fail for weeks.** In the 32 sessions up to 24 December only 23 closes, 72%, fell inside the 8 of 10 range.
3. **Forecasts made long before 9:00 are not tested.** The wider range at night and on weekends rests on the usual movement of each hour.
4. **The track record is a replay.** Each forecast uses only what was known at 9:00, but it was calculated later.
5. **It misreads headlines.** Irony and mixed news confuse the tone. It does not know which story is important.
6. **The night price comes from one young exchange.** It matched Nasdaq futures closely in a check (correlation 0.997), but it can drift, above all on weekends.
7. **It depends on free sources.** Feeds show only the latest headlines, so nights when Heft was off rely on the archive. The calendar covers the current week only.

Heft is an experiment, not investment advice.

## Sources

| What | Used for | Licence or terms |
| --- | --- | --- |
| [Hyperliquid](https://hyperliquid.gitbook.io/hyperliquid-docs) public API | Prices day and night | Public, no key |
| [NASDAQ100](https://fred.stlouisfed.org/series/NASDAQ100) and [VXNCLS](https://fred.stlouisfed.org/series/VXNCLS) via FRED | Official closes, volatility | See FRED |
| Feeds of MarketWatch, Wall Street Journal, Financial Times, Seeking Alpha, Business Insider, New York Times, BBC, Fortune and the Federal Reserve | Headlines | Belong to the publishers. Only time, title and link are read |
| [TigZig news archive](https://huggingface.co/datasets/amarharolikar/financial-news-headlines-daily) and API by Amar Harolikar | Headlines since November 2026 | Belong to the publishers |
| [Forex Factory](https://www.forexfactory.com/calendar) weekly export | Scheduled US data | Public export |
| [FNSPID](https://huggingface.co/datasets/Zihan1004/FNSPID) by Dong, Fan and Peng | Headlines and QQQ prices until 2020 | CC BY-NC 4.0 |
| [DistilRoBERTa financial news](https://huggingface.co/mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis) by Manuel Romero, [converted](https://huggingface.co/Xenova/distilroberta-finetuned-financial-news-sentiment-analysis) by Xenova | Tone | Apache 2.0 |
| [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) by Minish | Merging stories | MIT |
| [Urbanist](https://github.com/coreyhu/Urbanist) by Corey Hu | Font | OFL 1.1 |

Heft skips sites whose robots.txt forbids automated reading. Apart from the screenshot, no headlines are stored in this repository.

Libraries: FastAPI, uvicorn, pandas, NumPy, scikit-learn, ONNX Runtime, Tokenizers, model2vec, huggingface_hub, remotezip, pytest.

Made by Yann Klees with an AI coding assistant.
