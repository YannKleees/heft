"""Polite downloads from free sources."""

import time
import urllib.request


def read(request, timeout=30, tries=5):
    """
    Download an address. When the source is busy, wait a little longer each time and ask again.

    :param request: address or urllib request
    :param timeout: seconds to wait for an answer
    :param tries: number of attempts
    :return: bytes
    """
    for wait in range(1, tries + 1):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as res:
                return res.read()
        except OSError as error:
            if wait == tries or getattr(error, "code", 503) not in {404, 429, 500, 502, 503, 504}:
                raise
            time.sleep(3 * wait)
