<img src="web/logo.svg" width="96" alt="">

# Heft

Where will the Nasdaq 100 close today? Heft answers with an honest range instead of a promise before the market opens, and narrows it live until the close.

**[Open the live demo](https://yannkleees-heft.static.hf.space)**, nothing to install. Press Replay to watch a finished session in ten seconds.

![The dashboard before the session of 28 December 2026](figures/dashboard.png)

## Problem

Before the New York market opens, professionals check the overnight price, the news, the economic calendar and how far prices usually move. Then they write down an expected range and review it after the close. Private investors see the same facts as loose headlines, without a sense of scale: is this move large, and what can still happen today?

Heft is made for private investors and students. It puts that routine on one screen and scores itself every day.

## What we found

1. **The range works.** Heft's "8 of 10" range held 80% of closes in 2026 and 81% from 2010 to 2020. The usual range from the volatility index held 94%, so it is too wide to say much.
2. **It gets sharper during the day.** The range follows the live price and narrows. At every full hour it held 82% to 88% of closes, with a third of the first penalty left at 15:00.
3. **The direction is nothing special.** Heft is no better than expecting the overnight move to last.
4. **News explains, it does not predict.** Once the overnight price is known, headlines add nothing we could measure. Heft still shows them, with the price move after each story.
5. **It does not make money.** An agent that traded on Heft in a simulation lost to simply holding.

## Run it

Python 3.11 or newer. No key and no graphics card needed.

```
pip install -r requirements.txt
python app.py
```

Open http://localhost:8000. The first start downloads about 120 MB of models and news.

```
python -m pytest               # tests
python daily.py --test         # prints the forecast for the next session
python evaluate.py             # learns and tests again from the saved sessions and FRED, seconds
python export.py               # saves the demo without a server to site
python trade.py                # lets an agent trade the past, seconds
python rebuild.py              # makes the saved sessions from all raw sources, about 8 minutes and 580 MB
```

[`data`](data) holds one row per session and no headlines, because the price source deletes old prices. Without it nobody could repeat the 2026 test later.

| File | What it does |
| --- | --- |
| `heft/news.py`, `prices.py`, `agenda.py` | Read one kind of source each |
| `heft/sources.py` | Keeps all sources fresh |
| `heft/tone.py`, `stories.py`, `desk.py` | Judge headlines and group them into stories |
| `heft/market.py`, `forecast.py` | Trading calendar and the arithmetic of the forecast |
| `heft/sessions.py` | Makes, stores and checks the forecasts |
| `app.py`, `daily.py` | Start the dashboard, write down the forecast of the day |
| `export.py`, `web/demo.js` | The demo: saved forecasts, live prices fetched by the browser |
| `evaluate.py`, `trade.py`, `rebuild.py` | Learn and test, simulate trading, make the data for both |

## From the real routine to the screen

We read day reports of traders and strategists, published morning notes and broker guides. No single person does all of this, but these steps came up again and again.

| Step | Example | On the screen |
| --- | --- | --- |
| What happened overnight? | [Rates analyst](https://www.wallstreetprep.com/knowledge/sales-trading-analyst-day-in-the-life/) | Black blocks, Markets drawer |
| Which news and data matter today? | [Former pit trader, CME](https://www.cmegroup.com/openmarkets/equity-index/plan-ahead---be-proactive--practical-advice-from-three-decades-o.html) | News drawer with scheduled US data |
| How far can it still move? | [Published morning note](https://spotgamma.com/founders-note-for-2023-04-05-0716-am-est/) | Pink blocks |
| What is my view? | [Futures broker](https://optimusfutures.com/blog/a-day-in-the-life-of-a-futures-trader/) | Two large numbers at the edges of the pink area |
| What has changed? | [Futures broker](https://optimusfutures.com/blog/a-day-in-the-life-of-a-futures-trader/) | Range that follows the live price, first forecast as dashed lines |
| Was I right? | [Futures broker](https://optimusfutures.com/blog/a-day-in-the-life-of-a-futures-trader/) | Track record drawer |

## How it works

1. **Price.** A contract on the Nasdaq 100 trades day and night on Hyperliquid. Its move since the last close is the middle of the forecast.
2. **Range.** How far the price can move is learned from the swings of the last day, week and month and from the volatility index VXN. This is the HAR model of [Corsi (2009)](https://doi.org/10.1093/jjfinec/nbp001) with an index added. The shape of the range comes from real sessions from 2007 to 2020. How fast it widens during the night comes from hourly prices from June to 10 November 2026.
3. **News.** Heft collects headlines from ten publisher feeds every minute and fills gaps from an archive. One language model merges copies of the same story, a second one and a word list judge the tone. The average tone shifts the forecast by a small learned weight.
4. **Follow the day.** The page gets a new price every two seconds, also at night and on weekends. After 9:00 the range starts at the current price and only counts the hours that are left. The forecast of 9:00 stays as dashed lines and is the one that is scored. Point at any moment of a past session to see the range of that moment, or press Replay.
5. **Write it down.** At 9:00 in New York, 30 minutes before the opening, a [GitHub job](.github/workflows/daily.yml) stores the forecast in [`data/live.json`](data/live.json). The commit history shows when. A stored forecast is never changed, and a late one is not stored at all.

| Design choice | Reason |
| --- | --- |
| Blocks instead of a line | Price and forecast share one grid, so every pink block is a place where the real price can land. |
| One chart, everything else in drawers | The first screen answers one question. |
| Range first, direction second | The range can be tested and holds. The direction only repeats the night. |
| News gets a small weight | It was learned from the data, and even that weight is not certain to differ from zero. |
| Price after each story | It shows whether the market reacted. It does not prove that the story was the cause. |

## Results

Every forecast uses only what was known at 9:00 in New York. For 2010 to 2020 each year was forecast with a rule learned from earlier years. For 2026 the rule comes from 2007 to 2020. Brackets are 95% bootstrap intervals.

**Range.** It should hold 80% of closes. The penalty is the width plus ten times every miss (Winkler score), lower is better.

| | 2010 to 2020, inside | Penalty | 2026, inside | Penalty |
| --- | --- | --- | --- | --- |
| **Heft** | 80.7% [79.1, 82.2] | **3.04** | 80.0% [73.6, 86.4] | **4.02** |
| Volatility index, scaled | 82.5% | 3.11 | 80.7% | 4.14 |
| Recent price swings | 81.6% | 3.19 | 87.1% | 4.40 |
| Same range every day | 87.9% | 3.55 | 76.4% | 4.41 |
| Volatility index as it is | 93.4% | 3.50 | 94.3% | 4.72 |

These are 2,619 and 140 sessions, 8 June to 24 December 2026. Heft uses the HAR model with the volatility index, the standard benchmark in research, so it does not claim to beat the state of the art. The scaled volatility index was our own first model. Two standard tests find no fault with the range: misses are as frequent as promised (Kupiec, p = 0.38 for 2010 to 2020 and 1.00 for 2026) and do not follow each other (Christoffersen, p = 0.69 and 0.85). Below 0.05 it would fail.

How much penalty Heft saves:

| Against | 2010 to 2020 | 2026 |
| --- | --- | --- |
| Volatility index, scaled | 0.08 [0.05, 0.11] | 0.13 [0.01, 0.26] |
| Recent price swings | 0.15 [0.12, 0.19] | 0.38 [0.19, 0.56] |
| Same range every day | 0.52 [0.45, 0.60] | 0.40 [0.06, 0.75] |
| Volatility index as it is | 0.46 [0.40, 0.52] | 0.70 [0.39, 0.99] |

FRED publishes the volatility index of a day only on the next morning after 9:00. Test and live forecast therefore both use the value of the day before.

**During the session.** The same test at every full hour on 138 sessions of 2026. How much the price moves in each hour is learned from the other months. The range of 9:00 has a penalty of 4.04 on these sessions.

| New York time | Inside | Penalty | If it shrank evenly | Saved by Heft |
| --- | --- | --- | --- | --- |
| 10:00 | 84% | **3.51** | 3.56 | 0.04 [-0.03, 0.11] |
| 11:00 | 85% | **2.73** | 2.95 | 0.21 [0.08, 0.34] |
| 12:00 | 82% | **2.31** | 2.48 | 0.17 [0.01, 0.32] |
| 13:00 | 86% | **1.88** | 2.14 | 0.26 [0.13, 0.37] |
| 14:00 | 88% | **1.51** | 1.72 | 0.21 [0.10, 0.31] |
| 15:00 | 86% | **1.29** | 1.37 | 0.08 [0.01, 0.14] |

The range is a little too wide in the afternoon, and at 10:00 the advantage is not certain.

**Direction**

| Right | 2010 to 2020 | 2026 |
| --- | --- | --- |
| Heft | 69.1% [67.4, 70.9] | 75.7% [68.6, 82.1] |
| Same as the overnight move | 69.3% | 76.4% |
| Always up | 55.6% | 50.0% |

**News.** Change of the Brier score when news is added, below 0 is better:

| | Sessions with news | Change |
| --- | --- | --- |
| 2010 to 2020 | 371 | 0.0001 [-0.0018, 0.0020] |
| 10 November to 24 December 2026 | 32 | -0.0020 [-0.0062, 0.0018] |

The news sample is thin: only 371 of the 2,619 older sessions have three or more stories, and hardly any after 2016. For the older years the opening price of the fund QQQ stands in for the price at 9:00. All numbers are in [`figures/results.json`](figures/results.json).

**What research says.** [Lopez-Lira and Tang](https://arxiv.org/abs/2304.07619) find that large language models read the first reaction of single stocks well, but that this reaction cannot be traded and the rest fades as more people use such models. [Boudoukh et al.](https://doi.org/10.1093/rfs/hhy083) find that news explains about half of the overnight swings that are specific to a company. [Glasserman and Mamaysky](https://doi.org/10.1017/S0022109019000127) find that unusual bad news predicts how much prices swing, but not news about the market as a whole. All three fit what we see.

**Tried and left out.** Ranges that widen after a miss and narrow after a hit (adaptive calibration), wider ranges on Fed days, after bad news or after large overnight moves, and sorting news by topic. None of them helped reliably on unseen sessions, so Heft stays simple. Gradient boosting with the same information (penalty 3.06 for 2010 to 2020) and a GARCH model (3.24) did not beat Heft (3.04) either. These side tests are not part of `evaluate.py`.

## Would it make money?

No. `trade.py` lets an agent trade 2008 to 2020 without real money. Every morning it sees only what was known then: the overnight move, Heft's forecast and its own results so far. It follows the idea with the best return per risk until yesterday. Every purchase and sale costs 0.02%. A test changes the future and checks that earlier decisions stay the same.

| 2008 to 2020 | Return a year | Swings a year | Return per risk | Worst loss |
| --- | --- | --- | --- | --- |
| Buy and hold | 13.0% | 21.9% | 0.67 | -49.5% |
| Size by Heft's range | 12.0% | 17.1% | 0.75 | -39.4% |
| Size by recent swings | 12.2% | 16.8% | 0.77 | -35.9% |
| Agent | 3.5% | 18.6% | 0.28 | -63.7% |
| News tone | 1.3% | 6.8% | 0.23 | -12.6% |
| Only during the day | -5.9% | 17.8% | -0.25 | -63.2% |
| Heft's direction | -10.5% | 17.8% | -0.54 | -76.8% |
| Against Heft's direction | -11.5% | 17.8% | -0.60 | -84.6% |

- **Trading on the direction loses money**, even before costs (-1.0% a year). The overnight move is already in the price at the opening.
- **Holding less when Heft expects large swings** makes the ride calmer, but the better return per risk is not certain (0.08 [-0.08, 0.27]). A simple rule with recent swings does the same.
- **The agent did worse than doing nothing.** Picking what worked best so far did not help.

**In a crisis** the smaller position softens the fall, but the range itself gets too narrow. It should hold 80%.

| Crisis | Buy and hold | Size by Heft's range | Size by recent swings | Closes inside the range |
| --- | --- | --- | --- | --- |
| Financial crisis, Sep 2008 to Mar 2009 | -36.2% | -27.3% | -22.6% | 74% |
| Euro crisis, Jul to Sep 2011 | -8.9% | -8.1% | -9.8% | 75% |
| Late 2018, Oct to Dec | -19.2% | -14.0% | -14.8% | 65% |
| Covid crash, Feb to Mar 2020 | -15.4% | -6.0% | -6.4% | 78% |

The crises were chosen afterwards. Dividends and interest are left out. For these years the forecast uses the opening price at which the agent also trades, which flatters the ideas slightly.

## Limitations and risks

1. **No way to make money.** The overnight move is already in the price at the opening, and the simulation above confirms it.
2. **The range can fail for weeks, above all in a crisis.** In late 2018 only 65% of closes fell inside, in the 32 sessions up to 24 December 2026 it was 25 closes, or 78%.
3. **Forecasts made long before 9:00 are not tested.** Neither is the exact widening during the night and on weekends.
4. **The track record starts as a replay.** Those forecasts use only what was known at 9:00, but were calculated later. Forecasts written down in advance, from 28 December 2026 on, carry a dot in the track record.
5. **It misreads headlines.** Irony and mixed news confuse the tone. It does not know which story is important.
6. **The night price comes from one young exchange.** It can drift from Nasdaq futures, above all on weekends.
7. **It depends on free sources.** Feeds show only the latest headlines, so nights when Heft was off rely on the archive. The calendar covers the current week only. Without the archive a first start fails.

**Possible harm.** Someone could take the range for a promise, or buy and sell because of it. Two of ten closes should land outside, and in crises it was up to 3.5. That is why the page shows every miss, says what it cannot do and never names a trade.

**Check yourself:** the current price at your broker or on an official page, the calendar for data that comes out today, and the full article behind a headline.

Heft is an experiment, not investment advice.

## Sources

| What | Used for | Licence or terms |
| --- | --- | --- |
| [Hyperliquid](https://hyperliquid.gitbook.io/hyperliquid-docs) public API | Prices day and night | Public, no key |
| [NASDAQ100](https://fred.stlouisfed.org/series/NASDAQ100) and [VXNCLS](https://fred.stlouisfed.org/series/VXNCLS) via FRED | Official closes, volatility | See FRED |
| Feeds of MarketWatch, Wall Street Journal, Financial Times, Seeking Alpha, Business Insider, New York Times, BBC, Fortune and the Federal Reserve | Headlines | Belong to the publishers. Only time, title and link are read |
| [TigZig news archive](https://huggingface.co/datasets/amarharolikar/financial-news-headlines-daily) and API by Amar Harolikar | Headlines since November 2026 | Belong to the publishers |
| [Forex Factory](https://www.forexfactory.com/calendar) weekly export | Scheduled US data | Public export |
| [FNSPID](https://huggingface.co/datasets/Zihan1004/FNSPID) by Dong, Fan and Peng | Headlines and QQQ prices until 2020, `data/past.csv` is derived from it | CC BY-NC 4.0 |
| [DistilRoBERTa financial news](https://huggingface.co/mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis) by Manuel Romero, [converted](https://huggingface.co/Xenova/distilroberta-finetuned-financial-news-sentiment-analysis) by Xenova | Tone | Apache 2.0 |
| [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) by Minish | Merging stories | MIT |
| [FastAPI](https://fastapi.tiangolo.com), [Uvicorn](https://www.uvicorn.org), [pandas](https://pandas.pydata.org), [NumPy](https://numpy.org), [ONNX Runtime](https://onnxruntime.ai), [Tokenizers](https://github.com/huggingface/tokenizers), [Model2Vec](https://github.com/MinishLab/model2vec) and the other packages in `requirements.txt` | Server, arithmetic and models | Open source licences of the projects |
| [Urbanist](https://github.com/coreyhu/Urbanist) by Corey Hu | Font | OFL 1.1 |

Heft skips sites whose robots.txt forbids automated reading. Apart from the screenshot, no headlines are stored in this repository.

Libraries: FastAPI, uvicorn, pandas, PyArrow, NumPy, ONNX Runtime, Tokenizers, model2vec, huggingface_hub, remotezip, pytest.

## Who made this

Yann Klees, student of Applied Data Science at Utrecht University, for the hackathon AI in Finance 2026/27. An AI coding assistant (Claude) helped to write code, tests and texts.

## Licence

The code and the logo are under the [MIT licence](LICENSE). Data, headlines, models and the font keep the terms listed above. `data/past.csv` may not be used commercially.

Made by Yann Klees with an AI coding assistant. The design follows ideas from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).
