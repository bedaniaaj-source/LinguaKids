"""Offline sound checks for confirmed short-a lesson lines and practice words."""
import io
import re
import wave
from itertools import groupby
from pathlib import Path

import numpy as np

from .reading_comparison import recognized_reading, tokens, unverified_reading, words


# The lesson contrasts short a with other vowels. Allow an open [a] as
# well as [æ], including in Philippine English, without accepting [ə]/[ʌ].
# Only named contrasts can produce a red mark. Unmatched speech needs a retry.
_SOUNDS = {
    'sam': 's[æa]m',
    'has': 'h?[æaəɐ][zs]',
    'a': '(?:ə|ɐ|a|eɪ|ei|e)',
    'cap': r'k(?P<cap>[əʌɐɑɒæa])p',
    # A linking [j] can bridge "he" and the vowel of "has" when its h is weak.
    'he': 'h?[iɪ](?:j(?=[æaəɐ]))?',
    'map': r'm(?P<map>[ɑɒɔəʌɐæa])p',
    'bag': r'b(?P<bag>[əʌɐɑɒæa])[gɡ]',
    'cat': r'k(?P<cat>[əʌɐɑɒæa])t',
}
_LINES = tuple(
    tuple(line.split()) for line in (
        'sam has a cap he has a map',
        'sam has a cap',
        'he has a map',
        'cap',
        'map',
        'bag',
        'cat',
    )
)
_PATTERNS = {
    line: re.compile(''.join(f'(?P<w{index}>{_SOUNDS[word]})' for index, word in enumerate(line)))
    for line in _LINES
}
# The bundled ZIPA CR-CTC export has a 2x output stride on 10 ms Kaldi frames.
_FRAME_MS = 20
_NON_CONTRASTIVE_MARKS = frozenset({'ː', 'ʰ', '̚', '̥', '̃', '▁'})


def trim_to_voice(samples: np.ndarray) -> tuple[np.ndarray, int]:
    """Remove quiet outer frames while retaining a margin and every internal pause."""
    window = 320  # 20 ms at the checked 16 kHz input rate.
    complete = samples[:len(samples) // window * window]
    if not complete.size:
        return samples, 0
    levels = np.sqrt(np.mean(complete.reshape(-1, window) ** 2, axis=1))
    voice = np.flatnonzero(levels >= max(16, float(levels.max()) * 0.025))
    if not voice.size:
        return samples, 0
    start = max(0, int(voice[0]) - 8) * window
    end = (int(voice[-1]) + 9) * window
    return samples[start:end], start


def kaldi_filterbank(samples: np.ndarray) -> np.ndarray:
    """The ZIPA recipe uses 80 Kaldi log-Mel bins and reflected frame edges."""
    frame_count = (len(samples) + 80) // 160
    padded = np.pad(samples, (120, 240), mode='symmetric')
    frames = np.lib.stride_tricks.sliding_window_view(padded, 400)[::160][:frame_count].copy()
    frames -= frames.mean(axis=1, keepdims=True)
    frames -= 0.97 * np.concatenate([frames[:, :1], frames[:, :-1]], axis=1)
    spectrum = np.abs(np.fft.rfft(frames * _WINDOW, n=512)) ** 2
    return np.log(np.maximum(spectrum @ _FILTERS, np.finfo(np.float32).eps)).astype(np.float32)


_WINDOW = np.hanning(400) ** 0.85
_MEL_EDGES = np.linspace(1127 * np.log1p(20 / 700), 1127 * np.log1p(7600 / 700), 82)
_MEL_BINS = 1127 * np.log1p(np.fft.rfftfreq(512, 1 / 16000) / 700)[:, None]
_FILTERS = np.minimum(
    (_MEL_BINS - _MEL_EDGES[:-2]) / (_MEL_EDGES[1:-1] - _MEL_EDGES[:-2]),
    (_MEL_EDGES[2:] - _MEL_BINS) / (_MEL_EDGES[2:] - _MEL_EDGES[1:-1]),
).clip(0)


def compare_sounds(expected: str, sounds: list[tuple[str, float]], *,
                   phone_times: list[tuple[int, int]] | None = None) -> dict | None:
    target = tuple(words(expected))
    pattern = _PATTERNS.get(target)
    if pattern is None:
        return None
    phone_indices = [index for index, (phone, _) in enumerate(sounds) if phone not in _NON_CONTRASTIVE_MARKS]
    phones = [sounds[index] for index in phone_indices]
    match = pattern.fullmatch(''.join(phone for phone, _ in phones))
    if match is None:
        return None
    flagged = set()
    for word in ('cap', 'map', 'bag', 'cat'):
        if word not in pattern.groupindex:
            continue
        vowel = match.group(word)
        correct = vowel in 'æa'
        if phones[match.start(word)][1] < (0.55 if correct else 0.8):
            return None
        if not correct:
            flagged.add(word)

    matched = [word for word in target if word not in flagged]
    missing = [word for word in target if word in flagged]
    results = [
        {'word': display, 'correct': word not in flagged}
        for display, word in zip(tokens(expected), target)
    ]
    if phone_times is not None and len(phone_times) == len(sounds):
        for index, row in enumerate(results):
            start, end = match.span(f'w{index}')
            row.update(start_ms=phone_times[phone_indices[start]][0], end_ms=phone_times[phone_indices[end - 1]][1])
    # Acoustic checks do not create a Whisper word transcript.
    result = recognized_reading('', matched, missing, [], results)
    return {
        **result,
        'assessment_type': 'short_a_pronunciation',
        'pronunciation_assessment_available': True,
    }


class ShortAPronunciation:
    def __init__(self, path: Path):
        import onnxruntime as ort

        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        self.session = ort.InferenceSession(
            str(path / 'model.int8.onnx'), sess_options=options, providers=['CPUExecutionProvider'],
        )
        self.vocabulary = {
            int(index): symbol for symbol, index in
            (line.rsplit(maxsplit=1) for line in (path / 'tokens.txt').read_text(encoding='utf-8').splitlines())
        }

    @staticmethod
    def supports(expected: str) -> bool:
        return tuple(words(expected)) in _PATTERNS

    def check(self, data: bytes, expected: str) -> dict | None:
        with wave.open(io.BytesIO(data), 'rb') as clip:
            samples = np.frombuffer(clip.readframes(clip.getnframes()), dtype='<i2').astype(np.float32)
        if np.max(np.abs(samples)) < 16:
            return unverified_reading(len(words(expected)), speech_detected=False)
        start = 0
        if len(words(expected)) > 1:
            # Preserve the full isolated word clip. Trimming changed vowel
            # evidence for some short clips in the synthetic controls.
            samples, start = trim_to_voice(samples)
        if not 4000 <= len(samples) <= 15 * 16000:
            return None
        start_ms = start * 1000 // 16000
        features = kaldi_filterbank(samples / 32768)
        logits = self.session.run(None, {
            'x': features[None], 'x_lens': np.array([len(features)], dtype=np.int64),
        })[0][0]
        scores = np.exp(logits - logits.max(axis=-1, keepdims=True))
        scores /= scores.sum(axis=-1, keepdims=True)
        best = scores.argmax(axis=-1)
        sounds = []
        timings = []
        for index, frames in groupby(range(len(best)), best.__getitem__):
            if index:
                positions = list(frames)
                sounds.append((self.vocabulary[index], float(scores[positions, index].max())))
                timings.append((start_ms + positions[0] * _FRAME_MS, start_ms + (positions[-1] + 1) * _FRAME_MS))
        return compare_sounds(expected, sounds, phone_times=timings)
