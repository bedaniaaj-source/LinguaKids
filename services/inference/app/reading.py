"""Reading recognition and optional sound checks for supported English lines."""
import io
import re
import wave
from dataclasses import dataclass

import numpy as np

from .memory import trim_memory
from .reading_comparison import compare_reading, recognized_reading, unverified_reading, words
from .short_a_pronunciation import ShortAPronunciation


@dataclass(frozen=True)
class Recognition:
    transcript: str
    unclear: bool = False
    word_times: tuple[tuple[float, float] | None, ...] = ()


def validate_wav(data: bytes) -> float:
    if not data or len(data) > 1_500_000:
        raise ValueError('Record a WAV clip of at most 45 seconds (1.5 MB).')
    try:
        with wave.open(io.BytesIO(data), 'rb') as clip:
            if clip.getnchannels() != 1 or clip.getsampwidth() != 2 or clip.getframerate() != 16000:
                raise ValueError('Use mono 16-bit, 16 kHz WAV audio.')
            duration = clip.getnframes() / clip.getframerate()
            if not 0 < duration <= 45:
                raise ValueError('Record between 0 and 45 seconds.')
            if len(clip.readframes(clip.getnframes())) != clip.getnframes() * 2:
                raise ValueError('Incomplete WAV recording.')
            return duration
    except (wave.Error, EOFError) as error:
        raise ValueError('Invalid WAV recording.') from error


def reduce_steady_noise(samples: np.ndarray) -> np.ndarray:
    """Estimate background from quiet frames, then attenuate it without cutting pauses."""
    window_size, hop = 512, 256
    if samples.size < 4000:
        return samples
    pad_right = window_size + (-samples.size % hop)
    padded = np.pad(samples, (hop, pad_right))
    frames = np.lib.stride_tricks.sliding_window_view(padded, window_size)[::hop]
    # Exclude padded frames from the noise estimate.
    levels = np.mean(frames[1:-2] ** 2, axis=1)
    floor, loud = np.percentile(levels, [20, 90])
    if floor < 0.001 ** 2 or loud < floor * 1.2:
        return samples
    window = np.hanning(window_size).astype(np.float32)
    spectrum = np.fft.rfft(frames * window)
    power = np.abs(spectrum) ** 2
    noise = np.median(power[1:-2][levels <= floor], axis=0)
    # Keep part of every frequency bin to preserve soft syllables and consonants.
    gain = np.sqrt(np.clip(1 - 2 * noise / np.maximum(power, 1e-12), 0.09, 1))
    filtered = np.fft.irfft(spectrum * gain, n=window_size) * window
    output = np.zeros_like(padded)
    weights = np.zeros_like(padded)
    window_power = window ** 2
    for i, frame in enumerate(filtered):
        start = i * hop
        output[start:start + window_size] += frame
        weights[start:start + window_size] += window_power
    span = slice(hop, hop + samples.size)
    return output[span] / weights[span]


class ReadingRuntime:
    def __init__(self, path: str):
        self.path = path
        self.model = self._load_model()

    def _load_model(self):
        from faster_whisper import WhisperModel
        return WhisperModel(self.path, device='cpu', compute_type='int8', cpu_threads=2, local_files_only=True)

    def release_model(self) -> None:
        self.model = None
        trim_memory()

    def recognize(self, data: bytes, language: str) -> str:
        return self.recognize_with_details(data, language).transcript

    def check(self, data: bytes, expected: str, language: str, clip_breaks: str | None,
              pronunciation: ShortAPronunciation | None = None) -> dict:
        if not clip_breaks:
            return self.check_sentence(data, expected, language, pronunciation)

        sentences = re.split(r'(?<=[.!?])\s+(?=\S)', expected.strip())
        try:
            breaks = [int(frame) for frame in clip_breaks.split(',')]
        except ValueError as error:
            raise ValueError('Record each sentence again.') from error
        with wave.open(io.BytesIO(data), 'rb') as source:
            boundaries = [0, *breaks, source.getnframes()]
            lengths = [end - start for start, end in zip(boundaries, boundaries[1:])]
            if len(sentences) != len(lengths) or not 2 <= len(sentences) <= 8 or min(lengths) <= 0:
                raise ValueError('Record each sentence again.')
            results = []
            for sentence, length, start in zip(sentences, lengths, boundaries):
                fragment = io.BytesIO()
                with wave.open(fragment, 'wb') as wav:
                    wav.setparams(source.getparams())
                    wav.writeframes(source.readframes(length))
                result = self.check_sentence(fragment.getvalue(), sentence, language, pronunciation)
                offset = round(start * 1000 / source.getframerate())
                for row in result['word_results']:
                    if 'start_ms' in row and row['end_ms'] <= length * 1000 / source.getframerate() + 1:
                        row['start_ms'] += offset
                        row['end_ms'] += offset
                    else:
                        row.pop('start_ms', None)
                        row.pop('end_ms', None)
                results.append(result)
        for index, result in enumerate(results, 1):
            if result['recognition_status'] != 'recognized':
                return {
                    **unverified_reading(len(words(expected)), speech_detected=any(item['speech_detected'] for item in results)),
                    'unclear_sentence': index,
                }
        result = recognized_reading(
            ' '.join(item['transcript'] for item in results if item['transcript']),
            *([entry for item in results for entry in item[key]]
              for key in ('matched_words', 'missing_words', 'extra_words', 'word_results')),
        )
        if any(item['pronunciation_assessment_available'] for item in results):
            result.update(assessment_type='short_a_pronunciation', pronunciation_assessment_available=True)
        return result

    def check_word_practice(self, data, expected, pronunciation, trained_practice):
        uses_zipa = pronunciation is not None and pronunciation.supports(expected)
        if uses_zipa:
            result = pronunciation.check(data, expected)
            if result is not None:
                return result
        trained = trained_practice.evaluate(expected, data)
        if trained is not None:
            return trained
        if not uses_zipa:
            return self.check_sentence(data, expected, 'en', None)
        heard = self.recognize_with_details(data, 'en')
        return unverified_reading(len(words(expected)), speech_detected=bool(heard.unclear or words(heard.transcript)))

    def check_sentence(self, data: bytes, expected: str, language: str,
                       pronunciation: ShortAPronunciation | None) -> dict:
        use_sounds = language == 'en' and pronunciation is not None and pronunciation.supports(expected)
        if use_sounds:
            result = pronunciation.check(data, expected)
            if result is not None:
                return result

        heard = self.recognize_with_details(data, language)
        result = compare_reading(expected, heard.transcript, unclear=heard.unclear,
                                 spoken_times=heard.word_times)
        if use_sounds and result['speech_detected']:
            # A transcript alone cannot settle an inconclusive vowel check.
            return unverified_reading(len(words(expected)), speech_detected=True)
        return result

    def recognize_with_details(self, data: bytes, language: str) -> Recognition:
        validate_wav(data)
        # Input is already mono PCM at Whisper's 16 kHz sample rate.
        with wave.open(io.BytesIO(data), 'rb') as clip:
            samples = np.frombuffer(clip.readframes(clip.getnframes()), dtype='<i2').astype(np.float32)
        # Discard digital silence before loading the recognizer. Quiet speech still goes through VAD.
        if np.max(np.abs(samples)) < 16:
            return Recognition('')
        samples /= 32768.0
        if self.model is None:
            self.model = self._load_model()
        segments, _ = self.model.transcribe(reduce_steady_noise(samples), language='tl' if language == 'fil' else 'en',
                                           beam_size=3, vad_filter=True, temperature=0,
                                           vad_parameters={'threshold': 0.4, 'min_silence_duration_ms': 650,
                                                           'min_speech_duration_ms': 96, 'speech_pad_ms': 350},
                                           condition_on_previous_text=False, word_timestamps=True)
        segments = list(segments)
        transcript = ' '.join(segment.text.strip() for segment in segments).strip()[:1200]
        spoken = [segment for segment in segments if words(segment.text)]
        # Confidence is a retry cue. It does not measure how the learner pronounced a word.
        unclear = bool(spoken and all(segment.avg_logprob < -1.2 for segment in spoken))
        timed_words = [
            (word, (entry.start, entry.end) if len(words(entry.word)) == 1 else None)
            for segment in spoken for entry in (getattr(segment, 'words', None) or [])
            for word in words(entry.word)
        ]
        word_times = tuple(span for _, span in timed_words) if [word for word, _ in timed_words] == words(transcript) else ()
        return Recognition(transcript, unclear, word_times)
