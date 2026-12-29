"""A small open model picks the headline that matters most for a stock. It writes no text, so it cannot invent news."""

import re

from huggingface_hub import hf_hub_download

MODEL = ("Qwen/Qwen3-4B-GGUF", "Qwen3-4B-Q4_K_M.gguf")
TASK = """Which headline matters most for the share price of {name} today?
Prefer hard news about {name} itself over opinions, lists and other companies.

{titles}

Answer only with its number. /no_think"""


class Reader:
    """Load the model once and use it for every stock. It runs on this computer, without a key."""

    def __init__(self):
        from llama_cpp import Llama  # only the hourly job installs it

        self.model = Llama(hf_hub_download(*MODEL), n_ctx=4096, seed=1, verbose=False)

    def ask(self, text):
        """
        :param text: question
        :return: answer
        """
        reply = self.model.create_chat_completion([{"role": "user", "content": text}], temperature=0, max_tokens=20)
        return reply["choices"][0]["message"]["content"]

    def pick(self, name, stories):
        """
        :param name: name of the stock
        :param stories: list of dicts with title and url
        :return: title and url of one story, or None without stories or a clear answer
        """
        some = stories[:12]
        if len(some) > 1:
            titles = "\n".join(f"{i}. {story['title'][:160]}" for i, story in enumerate(some, 1))
            number = re.search(r"\d+", re.sub(r"</?think>", "", self.ask(TASK.format(name=name, titles=titles))))
            some = some[int(number[0]) - 1 : int(number[0])] if number and int(number[0]) else []
        return {key: some[0][key] for key in ("title", "url")} if some else None
