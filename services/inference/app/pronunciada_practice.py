
import io
import logging
import wave
from math import isfinite

import numpy as np

from .short_a_pronunciation import trim_to_voice
from .reading_comparison import recognized_reading, tokens, words


logger = logging.getLogger(__name__)
PRACTICE_WORDS = frozenset({'cap', 'map', 'bag', 'cat'})


class PronunciadaPractice:
    """Identify a confidently read short-a word or a clear vowel contrast."""

    def __init__(self, scorer=None):
        if scorer is None:
            from pronunciada import Scorer

            scorer = Scorer('en', precision='int8', threads=2, prosody=False, cache_size=1)
        self.scorer = scorer

    def evaluate(self, expected, data):
        target = words(expected)
        if len(target) != 1 or target[0] not in PRACTICE_WORDS:
            return None
        try:
            result = self.scorer.score(data, expected)
            decision = self.verdict(result, target)
            offset = 0
            if decision is None and (result.audio or {}).get('issues') == ['mostly_silence']:
                with wave.open(io.BytesIO(data), 'rb') as recording:
                    samples = np.frombuffer(recording.readframes(recording.getnframes()), dtype='<i2').astype(np.float32)
                trimmed, offset = trim_to_voice(samples)
                if len(trimmed) < len(samples):
                    result = self.scorer.score(trimmed / 32768, expected)
                    # Trimming can help confirm a word. Only the original audio can produce a red mark.
                    if self.verdict(result, target) is True:
                        decision = True
            if decision is None:
                return None
            correct = decision
            word = result.words[0]
            word_result = {'word': tokens(expected)[0], 'correct': correct}
            offset_ms = round(offset / 16)
            if isfinite(word.start) and isfinite(word.end) and 0 <= word.start < word.end <= 45:
                word_result.update(start_ms=round(word.start * 1000) + offset_ms,
                                   end_ms=round(word.end * 1000) + offset_ms)
            return {
                **recognized_reading('', target if correct else [], [] if correct else target, [], [word_result]),
                'assessment_type': 'pronunciada_word_practice',
                'pronunciation_assessment_available': True,
            }
        except Exception:
            logger.warning('The optional Pronunciada word check failed. Continuing with the local checker.')
            return None

    @staticmethod
    def verdict(result, target):
        if [words(word.text) for word in result.words] != [target]:
            return None
        quality = result.audio or {}
        if quality.get('speech_s', 0) < 0.16 or set(quality.get('issues', [])) - {'mostly_silence'}:
            return None
        word = result.words[0]
        if word.omitted or len(word.phones) != 3 or word.sounds_prob is None:
            return None
        coaching = result.coaching()
        if word.sounds_prob >= 0.95 and min(phone.prob for phone in word.phones) >= 0.9 and not coaching:
            return True
        if min(word.phones[i].prob for i in (0, 2)) < 0.9:
            return None
        if any(
            item['kind'] == 'substitution' and item.get('word_index') == 0
            and item.get('expected_ipa') == '\u00e6' and (item.get('gate') or {}).get('candidate') in {'\u0259', '\u028c'}
            and item.get('error_prob', 0) >= 0.55
            for item in coaching
        ):
            return False
        return None
