"""Judge how a headline sounds for the market."""

import re

import numpy as np
import onnxruntime as ort
from huggingface_hub import hf_hub_download
from tokenizers import Tokenizer

MODEL = "Xenova/distilroberta-finetuned-financial-news-sentiment-analysis"
UP = re.compile(
    r"\b(?:rises?|rose|gains?|gained|jumps?|climbs?|surges?|soars?|rall(?:y|ies)|higher|lifts?|record high"
    r"|rebounds?|advances?)\b", re.IGNORECASE,
)
DOWN = re.compile(
    r"\b(?:falls?|fell|drops?|slides?|slips?|sinks?|tumbles?|plunges?|lower|slumps?|weighs?|losses|selloff"
    r"|sell-off|declines?|retreats?)\b", re.IGNORECASE,
)
ENDED = re.compile(  # "erase rally" is bad news, "pare losses" is good news
    r"\b(?:eras|par|trim|snap|halt|end|wip)\w*(?: out)?(?: \w+)? (?:gains?|rally|losses|slide|slump)\b", re.IGNORECASE,
)


def words(title):
    """
    Find the words that say where prices went. In "erase rally" the direction turns around.

    :param title: headline
    :return: tuple of the words that point up and those that point down
    """
    ended, rest = ENDED.findall(title), ENDED.sub(" ", title)
    up = UP.findall(rest) + [phrase for phrase in ended if DOWN.search(phrase)]
    down = DOWN.findall(rest) + [phrase for phrase in ended if UP.search(phrase)]
    return up, down


class Tone:
    """A small language model for financial news, helped by a list of clear market words."""

    def __init__(self):
        """Download the language model on first use and load it."""
        self.tokens = Tokenizer.from_file(hf_hub_download(MODEL, "tokenizer.json"))
        self.tokens.enable_truncation(48)
        self.tokens.enable_padding(pad_id=1, pad_token="<pad>")
        self.model = ort.InferenceSession(hf_hub_download(MODEL, "onnx/model_int8.onnx"))
        self.known = {}

    def __call__(self, titles):
        """
        Score headlines, but read each one only once.

        :param titles: list of headlines
        :return: array with one score per headline
        """
        new = [title for title in dict.fromkeys(titles) if title not in self.known]
        if new:
            self.known |= zip(new, self.judge(new), strict=True)
        return np.array([self.known[title] for title in titles])

    def judge(self, titles):
        """
        Score headlines from -1, bad for the market, to 1, good for the market.

        The score is the average of the language model and the word list.

        :param titles: list of headlines
        :return: array with one score per headline
        """
        order = np.argsort([len(title) for title in titles])
        model = np.zeros(len(titles))
        for start in range(0, len(titles), 64):
            rows = order[start:start + 64]
            batch = self.tokens.encode_batch([titles[i] for i in rows])
            logits = self.model.run(None, {
                "input_ids": np.array([one.ids for one in batch]),
                "attention_mask": np.array([one.attention_mask for one in batch]),
            })[0]
            chance = np.exp(logits - logits.max(1, keepdims=True))
            chance /= chance.sum(1, keepdims=True)
            model[rows] = chance[:, 2] - chance[:, 0]
        found = [words(title) for title in titles]
        return (model + [bool(up) - bool(down) for up, down in found]) / 2
