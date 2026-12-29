<img src="web/logo.svg" width="96" alt="">

# Heft

Is this move normal for my stock? Pick one of 12 large US stocks or the Nasdaq 100 and enter an amount. Heft says whether the move is normal, where the price will probably close and how likely it is to close above any price. It also adds the risk of all your stocks up.

On 27 December 2026 it said: "Nvidia is up 0.1%. That is normal. €500 becomes €485 to €517 on 8 of 10 days."

**[Open the live demo](https://yannkleees-heft.static.hf.space)**, nothing to install. Press Replay to watch a finished session in ten seconds, for example [Nvidia on 23 November](https://yannkleees-heft.static.hf.space/?stock=NVDA&day=2026-11-23). Touch the blue area to see the chance of a price.

![Nvidia on 29 December 2026: the price, whether the move is normal and one chart with the range for the close](figures/dashboard.png)

![On a phone: the chance of a price, a portfolio, all markets with the unusual moves first, the news as a newspaper and the settings](figures/phone.png)

The stocks are Nvidia, Apple, Microsoft, Amazon, Alphabet, Meta, Tesla, AMD, Intel, Micron, Coinbase and Robinhood.

## Problem

Private investors have to react to sudden price moves without knowing how large a move is for that stock and how uncertain the rest of the day is. They need a tested answer in plain words and in money before they act.

This is a real problem:

- Private investors are net buyers of stocks that are in the news or had an extreme day ([Barber and Odean, 2008](https://doi.org/10.1093/rfs/hhm079)).
- The stocks that Robinhood users bought most each day did 4.7% worse than expected over the next 20 days ([Barber and others, 2022](https://doi.org/10.1111/jofi.13183)).
- Only 18% of surveyed US investors showed advanced investment knowledge, which includes understanding risk ([FINRA Foundation, 2026](https://www.finra.org/media-center/newsreleases/2026/new-research-finds-most-investors-lack-advanced-investment-knowledge)).

![Share of nights with a move of more than 3% for 28 companies, from 0.7% for Coca-Cola to 9.3% for Tesla](figures/chart-usual.png)

These studies show the problem, not that Heft solves it. Heft is made for private investors and students. It explains risk, puts news in context and scores itself every day.

## What we found

1. **The range works for stocks.** Over 14 years 80% of closes landed inside the 8 of 10 range. In 2026, on live contracts, it was 78%.
2. **The lead over simple rules is small.** The best one uses recent swings and the overnight move, and Heft's penalty is only about 0.3% lower. The volatility index and one range for every day are clearly worse.
3. **After a very large night the range still held 81%,** because Heft widens it.
4. **The direction is a coin flip.** After a large overnight fall, stocks fell further on 48% of days.
5. **News explains, it does not predict.** On 11,186 tested stock days with news, headlines improved nothing. Heft still shows them, with the price move after each story.
6. **The range works for a whole portfolio.** With one number for how much stocks move together, 78% of closes of random portfolios landed inside in 2026. Adding the single ranges up gives 84 to 93%, which is too wide.
7. **The chances hold.** When Heft said 30%, it happened on 28.6% of stock days in 2026.
8. **It does not make money.** In a simulation, trading the index on Heft lost to simply holding.

## Run it

Python 3.11 or newer. No key and no graphics card needed.

```
pip install -r requirements.txt
python app.py
```

Open http://localhost:8000. The first start downloads about 120 MB of models and news.

```
python -m pytest               # tests
python daily.py --test         # prints the forecasts for the next session
python stocks.py               # learns and tests the rule for stocks from the saved sessions and FRED
python evaluate.py             # the same for the Nasdaq 100
python export.py               # saves the demo without a server to site
python plots.py                # draws the charts, needs matplotlib
python trade.py                # lets an agent trade the past
python rebuild.py              # makes the saved sessions from all raw sources, about 15 minutes and 950 MB
```

[`data`](data) holds the saved sessions without headlines, because the price source deletes old prices.

| File | What it does |
| --- | --- |
| `heft/assets.py` | Names, contracts and words that find the news |
| `heft/news.py`, `prices.py`, `agenda.py` | Read one kind of source each |
| `heft/sources.py` | Keeps all sources fresh |
| `heft/tone.py`, `stories.py`, `desk.py` | Judge headlines and group them into stories |
| `heft/market.py`, `forecast.py` | Trading calendar and the arithmetic of the forecast |
| `heft/sessions.py` | Makes, stores and checks the forecasts |
| `app.py`, `daily.py` | Start the dashboard, write down the forecasts of the day |
| `heft/pick.py` | Lets a small language model pick the top story |
| `web/chart.js`, `span.js` | The chart, zoom and longer times |
| `web/portfolio.js`, `paper.js`, `settings.js` | Portfolio, newspaper and settings |
| `export.py`, `web/demo.js` | The demo: saved forecasts, live prices fetched by the browser |
| `stocks.py`, `evaluate.py`, `trade.py`, `rebuild.py` | Learn and test, simulate trading, make the data |
| `plots.py` | Draws the charts from the saved results |

## From the real routine to the screen

These steps came up again and again in day reports of traders, morning notes and broker guides.

| Step | Example | On the screen |
| --- | --- | --- |
| What happened overnight? | [Rates analyst](https://www.wallstreetprep.com/knowledge/sales-trading-analyst-day-in-the-life/) | Black blocks, Markets |
| Which news and data matter today? | [Former pit trader, CME](https://www.cmegroup.com/openmarkets/equity-index/plan-ahead---be-proactive--practical-advice-from-three-decades-o.html) | Top story on the main page, newspaper with every headline linked |
| How far can it still move? | [Published morning note](https://spotgamma.com/founders-note-for-2023-04-05-0716-am-est/) | Blue blocks |
| What is my view? | [Futures broker](https://optimusfutures.com/blog/a-day-in-the-life-of-a-futures-trader/) | Chance of any price, and the range in money |
| What has changed? | [Futures broker](https://optimusfutures.com/blog/a-day-in-the-life-of-a-futures-trader/) | Range that follows the live price, first forecast as dashed lines when the chart is touched |
| Was I right? | [Futures broker](https://optimusfutures.com/blog/a-day-in-the-life-of-a-futures-trader/) | Record |

## How it works

1. **Price.** Contracts on all 13 trade day and night on Hyperliquid. The move since the last close is the middle of the forecast.
2. **Is it normal?** Before 9:00 in New York the move is compared with all nights since June 2026, later with whole days. If at least 3 of 10 were as large, it is normal, below 1 of 10 unusual.
3. **Range.** It is learned from the swings of the last day, week and month, the volatility index VXN and the size of the overnight move. This is the HAR model of [Corsi (2009)](https://doi.org/10.1093/jjfinec/nbp001) with two additions. All stocks share one rule, learned from 28 large companies from 2005 to 2023. Coinbase and Robinhood are not among them. The index has its own rule from 2007 to 2020.
4. **News.** Heft collects headlines from ten feeds every minute and fills gaps from an archive. One language model merges copies of the same story, a second one and a word list judge the tone. For the index the tone shifts the forecast by a small learned weight, for stocks it has none. In the demo a small open model, Qwen3 4B, picks the top story. It can only choose a real headline, because in a first test it invented news when it wrote its own sentences.
5. **Follow the day.** A new price arrives every two seconds. After 9:00 the range starts at the current price and only counts the hours that are left. The forecast of 9:00 stays as dashed lines and is the one that is scored.
6. **Add stocks up.** Two stocks rarely move the same way. With a correlation r, single ranges a combine to the square root of r · sum(a)² + (1 − r) · sum(a²). Heft uses r = 0.31 for all pairs, the mean of 28 companies from 2010 to 2023.
7. **Write it down.** A [GitHub job](.github/workflows/daily.yml) is set to store the forecasts of all 13 in [`data/live.json`](data/live.json) at 9:00, 30 minutes before every opening. GitHub sometimes does not start it: 28 December 2026 has no stored forecast, and on 29 December the job was started by hand before the opening. The commit history shows when. A stored forecast is never changed, a late one is not stored.

The range comes first because it can be tested and holds. The direction only repeats the night.

## Results for stocks

All numbers are in [`figures/stocks.json`](figures/stocks.json), [`results.json`](figures/results.json) for the index and [`trades.json`](figures/trades.json). The penalty is the width plus ten times every miss (Winkler score), lower is better. For 2010 to 2023 each year was forecast with a rule learned from earlier years. For 2026 the rule comes from 2005 to 2023. Brackets are 95% bootstrap intervals that draw whole days, because stocks move together.

| | 2010 to 2023, inside | Penalty | 2026, inside | Penalty |
| --- | --- | --- | --- | --- |
| **Heft** | 80.4% [79.9, 80.9] | **5.23** | 78.0% [74.7, 80.9] | **9.25** |
| Recent swings and the overnight move | 80.2% | 5.24 | 80.4% | 9.33 |
| Recent price swings | 79.8% | 5.29 | 78.9% | 9.38 |
| Volatility index, scaled | 81.9% | 5.75 | 68.0% | 10.64 |
| Same range every day | 82.8% | 5.99 | 59.8% | 11.40 |

These are 94,231 stock days of 28 companies and 1,452 of 12 stocks, 7 July to 24 December 2026. How much penalty Heft saves:

| Against | 2010 to 2023 | Companies where Heft is better | 2026 |
| --- | --- | --- | --- |
| Recent swings and the overnight move | 0.016 [0.009, 0.024] | 24 of 28 | 0.085 [0.002, 0.176] |
| Recent price swings | 0.066 [0.053, 0.081] | 28 of 28 | 0.128 [-0.003, 0.271] |

The lead is about 0.3% over the first rule and 1.3% over the second.

![Extra penalty of four simple rules compared with Heft, 2010 to 2023 and 2026, with 95% intervals](figures/chart-rules.png)

![Share of closes inside the range in each year from 2010 to 2023, between 77% and 83%](figures/chart-years.png)

**Calm and wild days.** Sorted by what Heft expected, the real swing after the opening grew from 0.7% in the calmest tenth of stock days to 3.2% in the wildest.

![Expected and real swing in ten groups of stock days](figures/chart-swings.png)

**By company** the range held between 75% (Tesla) and 83% (Pfizer).

![Share of closes inside the range for each of 28 companies](figures/chart-companies.png)

**Large overnight moves.** Our older rule without the overnight move held only 53 to 61% of closes after very large ones (own side test). The new one held 81% [78, 84] on 853 stock days from 2010 to 2023 with an overnight move above three times a usual day. For smaller moves it held 78 to 80%.

![Share of closes inside the range by size of the overnight move](figures/chart-nights.png)

After a fall larger than a usual day the price fell further on 48.3% [45.7, 51.4] of days.

**During the session** the range follows the price and narrows. On 1,428 stock days of 2026 it held 80% to 84% at every full hour. The penalty was always lower than for a range that shrinks evenly, at 12:00 for example 4.66 instead of 5.21.

![Penalty at every full hour for Heft and for a range that shrinks evenly](figures/chart-session.png)

**News.** Company headlines in the archive have no clock time, so only news from the day before could be tested. On 11,186 stock days from 2012 to 2020 the tone changed the penalty by -0.0001 [-0.0023, 0.0022]. A wider range after many headlines made it slightly worse, 0.0039 [0.0012, 0.0068].

**A whole portfolio.** Share of closes inside the range for 200 random portfolios of each size with random weights:

| Stocks owned | 2 | 3 | 5 | 8 |
| --- | --- | --- | --- | --- |
| 2010 to 2023 | 79.7% | 79.3% | 79.3% | 79.9% |
| 2026 | 77.8% | 78.0% | 78.0% | 78.5% |
| 2026, single ranges added up | 84.4% | 87.6% | 90.4% | 92.5% |

The correlation was learned until 2023, so only 2026 is a test of it.

**Chance of a price.** How often the close was above a price on 1,452 stock days of 2026, compared with the chance that Heft gave at the opening:

| Heft says | 90% | 80% | 70% | 60% | 50% | 40% | 30% | 20% | 10% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| It happened | 87.9% | 78.5% | 68.2% | 57.9% | 48.0% | 38.4% | 28.6% | 19.8% | 9.9% |

## Results for the Nasdaq 100

The same test on 2,619 sessions from 2010 to 2020 and 140 from 8 June to 24 December 2026.

| | 2010 to 2020, inside | Penalty | 2026, inside | Penalty |
| --- | --- | --- | --- | --- |
| **Heft** | 80.9% [79.3, 82.4] | **3.03** | 81.4% [75.0, 87.9] | **4.04** |
| Volatility index, scaled | 82.5% | 3.11 | 80.7% | 4.14 |
| Recent price swings | 81.6% | 3.19 | 87.1% | 4.40 |
| Same range every day | 87.9% | 3.55 | 76.4% | 4.41 |

In 2026 the lead over the scaled volatility index is not certain: 0.11 [-0.05, 0.28]. The index as it is had 94% inside in 2026. It describes a full day but is placed around the morning price, so it looks too wide. Around the last close it held 86 to 87% (own side test).

- **Misses** are as frequent as promised (Kupiec, p = 0.26 for 2010 to 2020 and 0.67 for 2026) and do not follow each other (Christoffersen, p = 0.60 and 0.28). Below 0.05 it would fail.
- **During the session** the range held 81% to 88% at every full hour of 138 sessions.
- **Direction:** right on 69.2% of days from 2010 to 2020 and 75.7% in 2026. Expecting the overnight move to last was right on 69.3% and 76.4%.
- **News** changed the Brier score by 0.0001 [-0.0019, 0.0020] on 371 older sessions and by -0.0018 [-0.0062, 0.0023] on 32 sessions of 2026. Below 0 would be better, so there is no measurable gain.

**What research says.** HAR is a standard benchmark, so Heft claims no new state of the art. [Lopez-Lira and Tang](https://arxiv.org/abs/2304.07619) find that large language models read the first reaction of single stocks well, but that this reaction cannot be traded. [Glasserman and Mamaysky](https://doi.org/10.1017/S0022109019000127) find that unusual news predicts swings months ahead. We did not test how unusual news is.

**Tried and left out.** Wider ranges after a miss, on Fed days or after bad news, and sorting news by topic did not help reliably. Gradient boosting and a GARCH model did not beat Heft on the index. Wider ranges after large overnight moves were left out at first but are used now: they clearly helped for stocks and made no measurable difference for the index. These side tests are not in the repository.

## Would it make money?

No. `trade.py` lets an agent trade the index from 2008 to 2020 without real money. Every morning it follows the idea with the best return per risk until yesterday. Every purchase and sale costs 0.02%.

| 2008 to 2020 | Return a year | Swings a year | Return per risk | Worst loss |
| --- | --- | --- | --- | --- |
| Buy and hold | 13.0% | 21.9% | 0.67 | -49.5% |
| Size by Heft's range | 11.3% | 16.8% | 0.72 | -41.6% |
| Size by recent swings | 12.2% | 16.8% | 0.77 | -35.9% |
| Agent | 3.5% | 18.6% | 0.28 | -63.7% |
| Heft's direction | -9.9% | 17.8% | -0.50 | -76.2% |

![Return a year: buy and hold 13.0%, hold less on wild days 11.3%, follow Heft's direction -9.9%](figures/chart-money.png)

Trading on the direction loses money even before costs (-0.4% a year). Holding less when Heft expects large swings is calmer, but the better return per risk is not certain (0.05 [-0.11, 0.25]), and a simple rule with recent swings did better.

**In a crisis** the range can get too narrow:

| Crisis | Buy and hold | Size by Heft's range | Closes inside the range |
| --- | --- | --- | --- |
| Financial crisis, Sep 2008 to Mar 2009 | -36.2% | -28.3% | 73% |
| Euro crisis, Jul to Sep 2011 | -8.9% | -6.7% | 77% |
| Late 2018, Oct to Dec | -19.2% | -14.8% | 67% |
| Covid crash, Feb to Mar 2020 | -15.4% | -6.1% | 80% |

The crises were chosen afterwards. Dividends and interest are left out. Forecast and trades use the same opening price, which flatters the ideas slightly.

## Limitations and risks

1. **80% is an average.** For stocks it was 77% in 2018, and by stock 74 to 84% in 2026. On shock days many miss together. The index range held 24 of the last 32 closes up to 24 December 2026, or 75%.
2. **2026 is a short test:** 121 days of 12 stocks that move together.
3. **Contract prices.** The closes of stocks in 2026 are prices of the contract, not official ones. The contracts trade on one young exchange and can drift, above all on weekends.
4. **Learned at 9:30, used from 9:00.** For the older years the opening price stands in for 9:00. Forecasts made earlier are not tested.
5. **Chosen with hindsight.** The 28 companies are known today as large. A side test on 51 other large companies gave 81%.
6. **The test during the session** learns the share of each hour from the other months, also later ones.
7. **The verdict before 9:00** compares an unfinished night with whole nights, so an early move looks too normal.
8. **All amounts are in US dollars.** A change of the exchange rate is not part of the range.
9. **It misreads headlines.** Irony confuses the tone, and news found by a company's name can mention it only in passing.
10. **The track record starts as a replay** from what was known at 9:00. The page says how many days are replays, and forecasts written down in advance carry a dot.
11. **It depends on free sources.** Without the news archive a first start fails.
12. **One correlation for all stocks.** In a crash stocks fall together, and the range of a portfolio gets too narrow. The Nasdaq 100 cannot be added to a portfolio, because that is not tested.
13. **No user test yet.** We do not know whether Heft changes how people act.

**Possible harm.** Someone could take the range for a promise, or "normal" for "safe", and buy or sell because of it. The page therefore shows every miss and never names a trade.

**Check yourself** the price at your broker, today's calendar and the full article. Heft is an experiment, not investment advice.

## Who could use it

A broker or bank app could show "Is this move normal?" next to a stock its customer owns. Brokers can already buy white-label widgets, for example from [Trading Central](https://www.tradingcentral.com/solutions/multi-asset-brokers). **We have not asked any broker, bank or customer yet.** What stands in the way:

- **Data.** FNSPID is not for commercial use, the Nasdaq name needs a licence, and official prices would have to replace contract prices.
- **Law.** Everybody sees the same range without a personal recommendation. A lawyer still has to check this.

## Sources

| What | Used for | Licence or terms |
| --- | --- | --- |
| [Hyperliquid](https://hyperliquid.gitbook.io/hyperliquid-docs) public API | Prices of all 13 contracts, day and night | Public, no key |
| [NASDAQ100](https://fred.stlouisfed.org/series/NASDAQ100) and [VXNCLS](https://fred.stlouisfed.org/series/VXNCLS) via FRED | Official closes of the index, volatility | See FRED |
| Feeds of MarketWatch, Wall Street Journal, Financial Times, Seeking Alpha, Business Insider, New York Times, BBC, Fortune and the Federal Reserve | Headlines | Belong to the publishers. Only time, title and link are read |
| [TigZig news archive](https://huggingface.co/datasets/amarharolikar/financial-news-headlines-daily) and API by Amar Harolikar | Headlines since November 2026 | Belong to the publishers |
| [Forex Factory](https://www.forexfactory.com/calendar) weekly export | Scheduled US data | Public export |
| [FNSPID](https://huggingface.co/datasets/Zihan1004/FNSPID) by Dong, Fan and Peng | Headlines until 2020, prices of QQQ until 2020 and of 28 companies until 2023 | CC BY-NC 4.0 |
| [DistilRoBERTa financial news](https://huggingface.co/mrm8488/distilroberta-finetuned-financial-news-sentiment-analysis) by Manuel Romero, [converted](https://huggingface.co/Xenova/distilroberta-finetuned-financial-news-sentiment-analysis) by Xenova | Tone | Apache 2.0 |
| [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) by Minish | Merging stories | MIT |
| [Qwen3 4B](https://huggingface.co/Qwen/Qwen3-4B-GGUF) by Qwen, run with [llama.cpp](https://github.com/abetlen/llama-cpp-python) | Top story in the demo | Apache 2.0, MIT |
| [Urbanist](https://github.com/coreyhu/Urbanist) by Corey Hu | Font | OFL 1.1 |
| [Newsreader](https://github.com/productiontype/Newsreader) by Production Type | Font of the newspaper | OFL 1.1 |
| [StPageFlip](https://github.com/Nodlik/StPageFlip) by Nodlik | Turning pages of the newspaper | MIT |

Heft skips sites whose robots.txt forbids automated reading. Apart from the screenshots, no headlines are stored in this repository.

Libraries: FastAPI, uvicorn, pandas, PyArrow, NumPy, ONNX Runtime, Tokenizers, model2vec, huggingface_hub, remotezip, pytest.

## Licence

The code and the logo are under the [MIT licence](LICENSE). Data, headlines, models and the font keep the terms listed above. `past.csv`, `swings.csv`, `stocks_past.csv.gz` and `stocks_news.csv.gz` in `data` are derived from FNSPID (CC BY-NC 4.0) and may not be used commercially.

Made by Yann Klees, student of Applied Data Science at Utrecht University, with the help of an AI coding assistant (Claude). The design follows ideas from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).
