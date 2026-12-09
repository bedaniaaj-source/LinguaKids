"""Recognized-word comparison shared by inference and independent evaluation."""
import re
import unicodedata
from difflib import SequenceMatcher
from math import isfinite


def tokens(text: str) -> list[str]:
    return re.findall(r"[^\W_]+(?:['’][^\W_]+)*", unicodedata.normalize('NFKC', text))


def words(text: str) -> list[str]:
    return [token.casefold().replace('’', "'") for token in tokens(text)]


def unverified_reading(expected_word_count: int, *, speech_detected: bool) -> dict:
    return {'transcript': '', 'speech_detected': speech_detected,
            'recognition_status': 'unclear' if speech_detected else 'no_speech', 'matched_words': [],
            'missing_words': [], 'extra_words': [], 'word_results': [],
            'expected_word_count': expected_word_count, 'assessment_type': 'reading_recognition',
            'pronunciation_assessment_available': False}


def compare_reading(expected: str, recognized: str, *, unclear: bool = False,
                    spoken_times: list[tuple[float, float] | None] | None = None) -> dict:
    target, spoken = words(expected), words(recognized)
    if unclear or not spoken:
        return unverified_reading(len(target), speech_detected=unclear)
    matched, missing, extra = [], [], []
    correct_positions = set()
    timings = {}
    has_times = spoken_times is not None and len(spoken_times) == len(spoken)
    for tag, a, b, c, d in SequenceMatcher(None, target, spoken, autojunk=False).get_opcodes():
        # An ASR transcript can drop or add spaces without changing the spoken words.
        # Require identical letters in the whole span, so cap/cup and map/mop remain distinct.
        if tag == 'equal' or (tag == 'replace' and ''.join(target[a:b]) == ''.join(spoken[c:d])):
            matched.extend(target[a:b])
            correct_positions.update(range(a, b))
            if tag == 'equal' and has_times:
                for position, span in zip(range(a, b), spoken_times[c:d]):
                    if span is None:
                        continue
                    start, end = span
                    if isfinite(start) and isfinite(end) and 0 <= start < end <= 45:
                        timings[position] = {'start_ms': round(start * 1000), 'end_ms': round(end * 1000)}
        else:
            missing.extend(target[a:b])
            extra.extend(spoken[c:d])
    # With too few matching words, alignment can't reliably locate individual errors.
    if len(matched) * 2 < len(target):
        return unverified_reading(len(target), speech_detected=True)
    word_results = [
        {'word': word, 'correct': index in correct_positions,
         'confidence': float(index in correct_positions), **timings.get(index, {})}
        for index, word in enumerate(tokens(expected))
    ]
    return recognized_reading(recognized, matched, missing, extra, word_results)


def recognized_reading(transcript, matched, missing, extra, word_results) -> dict:
    result = {'transcript': transcript, 'speech_detected': True, 'recognition_status': 'recognized',
            'matched_words': matched, 'missing_words': missing, 'extra_words': extra,
            'expected_word_count': len(word_results), 'word_results': word_results,
            'assessment_type': 'reading_recognition', 'pronunciation_assessment_available': False}
    result['feedback'] = (
        'We heard all the reading words. Well done!'
        if mission_reading_decision(result) == 'auto_pass' else
        'The reading needs review. Listen to your recording and try again if needed.'
    )
    return result


def mission_reading_decision(result: dict) -> str:
    """Mirror private.adventure_record_reading for evaluation; never grant credit."""
    if result['recognition_status'] == 'no_speech' or not result['speech_detected']:
        return 'no_evidence'
    expected = max(1, result['expected_word_count'])
    matched = min(expected, len(result['matched_words']))
    passed = (result['recognition_status'] == 'recognized' and matched == expected
              and len(result['extra_words']) <= max(1, expected // 4))
    return 'auto_pass' if passed else 'teacher_review'
