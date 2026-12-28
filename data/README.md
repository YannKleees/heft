# Data

One row per session, for stocks one per stock and session. No headlines. Moves are in percent.

| File | Content | Origin |
| --- | --- | --- |
| `stocks_past.csv.gz` | 28 companies, 2005 to 2023: move until the opening, move after it, swing. Overnight moves of 40% or more are left out, because the source mixes up some stock splits | FNSPID |
| `stocks_news.csv.gz` | 2009 to 2020: number of headlines and mean tone for each company, counted for the next session | FNSPID |
| `stocks_2026.csv` | 12 stocks, 2026: swing, whole change, move since the last close at every full hour from 9:00 to 16:00 in New York | Hyperliquid |
| `stocks_hours.json` | Usual squared move of each hour for stocks | Hyperliquid |
| `past.csv` | Nasdaq 100, 2007 to 2020: move until the opening, move after it, whole change, mean tone and number of stories | FNSPID |
| `recent.csv` | Nasdaq 100, 2026: move until 9:00, whole change, mean tone and number of stories | Hyperliquid, NASDAQ100 on FRED, TigZig archive |
| `during.csv` | Nasdaq 100, 2026: move since the last close at every full hour from 9:00 to 16:00 | Hyperliquid |
| `swings.csv` | Nasdaq 100, 2006 to 2020 and 2026: swing of each session | FNSPID, Hyperliquid |
| `hours.json` | Usual squared move of each hour for the Nasdaq 100 | Hyperliquid |
| `live.json` | Forecasts of all 13, written down before the opening, none for 28 December 2026 because the job did not start | Heft |

A swing is the variance estimated from the opening, high, low and close. In the files with hours the values stand for 0:00 to 23:00 in New York, the last one for the weekend.

The four files derived from [FNSPID](https://huggingface.co/datasets/Zihan1004/FNSPID) (CC BY-NC 4.0) are not for commercial use: `past.csv`, `swings.csv`, `stocks_past.csv.gz` and `stocks_news.csv.gz`.
