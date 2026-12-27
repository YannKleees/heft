"""Merge headlines that tell the same story."""

import numpy as np
from model2vec import StaticModel

SAME = 0.686  # similarity above which two headlines count as one story, tuned on a small sample of GDELT news


class Stories:
    """Groups headlines in the order in which they came out."""

    def __init__(self):
        """Load the small sentence model that turns headlines into vectors."""
        self.model = StaticModel.from_pretrained("minishlab/potion-base-8M")

    def __call__(self, titles):
        """
        Give every headline the number of its story.

        A headline joins the most similar story so far or starts a new one. A story
        is always compared by its first headline, so it cannot drift.

        :param titles: list of headlines, oldest first
        :return: list of story numbers, starting at 0
        """
        vectors = self.model.encode(titles)
        vectors = vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-9)
        firsts, numbers = [], []
        for i, vector in enumerate(vectors):
            alike = vectors[firsts] @ vector if firsts else np.zeros(1)
            if firsts and alike.max() > SAME:
                numbers.append(int(alike.argmax()))
            else:
                numbers.append(len(firsts))
                firsts.append(i)
        return numbers
