const READING_PART_CHARACTERS = 240;
const READING_PART_WORDS = 18;

export function splitReadingText(text, compact = false) {
  const parts = [];
  let words = [];
  let length = 0;
  for (const word of text.match(/\S+/gu) || []) {
    if (words.length && (words.length >= (compact ? 8 : READING_PART_WORDS) ||
        length + 1 + word.length > (compact ? 72 : READING_PART_CHARACTERS))) {
      parts.push(words.join(" "));
      words = [];
      length = 0;
    }
    length += (words.length ? 1 : 0) + word.length;
    words.push(word);
  }
  if (words.length) parts.push(words.join(" "));
  return parts;
}

