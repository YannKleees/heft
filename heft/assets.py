"""What Heft can forecast: the Nasdaq 100 and twelve large US stocks that trade day and night."""

from typing import NamedTuple

NASDAQ = "NDX"


class Asset(NamedTuple):
    """One index or stock."""

    name: str
    coin: str  # contract on Hyperliquid
    about: str  # headlines that mention it


ASSETS = {
    "NVDA": Asset("Nvidia", "xyz:NVDA", r"Nvidia|NVIDIA|\bNVDA\b|(?<!Alice )\bHuang\b"),
    "AAPL": Asset("Apple", "xyz:AAPL", r"\bApple\b(?! (?:TV|Music|Watch)\b)|\bAAPL\b"),
    "MSFT": Asset("Microsoft", "xyz:MSFT", r"Microsoft|\bMSFT\b"),
    "AMZN": Asset(
        "Amazon", "xyz:AMZN",
        r"^(?!.*(?:Brazil|Peru|Indigenous|[Ff]orest|[Jj]ungle)).*\bAmazon\b|\bAWS\b|\bAMZN\b",  # not the river
    ),
    "GOOGL": Asset("Alphabet", "xyz:GOOGL", r"Alphabet|(?<![Ee]x-)Google|\bGOOGL?\b|YouTube(?!r)|\bWaymo\b"),
    "META": Asset("Meta", "xyz:META", r"\bMeta\b(?! AI [Gg]lasses|, Colombia)|\bMETA\b|Facebook|Instagram|Whats[Aa]pp"),
    "TSLA": Asset("Tesla", "xyz:TSLA", r"\bTesla\b|\bTSLA\b"),
    "AMD": Asset("AMD", "xyz:AMD", r"\bAMD\b|Advanced Micro Devices"),
    "INTC": Asset("Intel", "xyz:INTC", r"(?<!House )(?<!Senate )\bIntel\b(?! Macs?\b)|\bINTC\b"),
    "MU": Asset("Micron", "xyz:MU", r"\bMicron\b|\bMU\b"),
    "COIN": Asset("Coinbase", "xyz:COIN", r"(?<!\()Coinbase(?! Ventures)"),
    "HOOD": Asset("Robinhood", "xyz:HOOD", r"(?<!\()Robinhood"),
    NASDAQ: Asset(
        "Nasdaq 100", "xyz:XYZ100",
        r"(?i:\b(?:stocks|shares|wall st(?:reet)?|s&p|nasdaq|dow|futures|equities|global markets)\b)",
    ),
}
OTHERS = {"S&P 500": "xyz:SP500", "Oil": "xyz:CL", "Gold": "xyz:GOLD"}  # shown for comparison only
