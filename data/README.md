# Data

One row per session, no headlines.

| File | Content | Origin |
| --- | --- | --- |
| `past.csv` | 2007 to 2020: move until the opening, move after it, whole change, mean tone and number of stories | Derived from [FNSPID](https://huggingface.co/datasets/Zihan1004/FNSPID), CC BY-NC 4.0, so not for commercial use |
| `recent.csv` | 2026: move until 9:00 in New York, whole change, mean tone and number of stories | Derived from Hyperliquid prices, NASDAQ100 on FRED and the TigZig archive |
| `during.csv` | 2026: move since the last close at every full hour from 9:00 to 16:00 in New York | Derived from Hyperliquid prices |
| `swings.csv` | Swing of each session from its opening, high, low and close, 2006 to 2020 and 2026 | Derived from FNSPID (CC BY-NC 4.0) and Hyperliquid prices |
| `hours.json` | Usual squared move of each hour in New York, the last value is the weekend | Derived from Hyperliquid prices |
| `live.json` | Forecasts written down before the opening | Heft |

Moves are in percent.
