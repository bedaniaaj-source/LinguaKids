import topicArt from './mission-topic-art.json';

export const missionArt = name => `/assets/adventure/mission-art/${name}.webp`;

export function missionTopicArt(grade, topic, language = 'en') {
  const normalized = typeof topic === 'string' ? topic.trim().toLowerCase() : '';
  const position = topicArt[grade]?.findIndex(([name]) => name.toLowerCase() === normalized) ?? -1;
  if (position < 0) return undefined;
  const [, en, fil] = topicArt[grade][position];
  return {
    src: missionArt('topic-g' + grade + '-' + (position + 1)),
    alt: language === 'fil' ? fil : en,
    width: 600,
    height: 400,
  };
}

const pictureDescriptions = {
  cap: {en: 'A red hat with a curved brim', fil: 'Pulang sombrerong may pakurbang silong'},
  map: {en: 'A folded sheet showing islands and a dotted path', fil: 'Nakatuping papel na may mga isla at putol-putol na guhit ng landas'},
  bag: {en: 'A yellow school pack with two straps', fil: 'Dilaw na lalagyan ng gamit sa paaralan na may dalawang strap'},
  cat: {en: 'An orange pet with pointed ears and whiskers', fil: 'Kulay kahel na alagang may matulis na tainga at bigote'},
  dog: {en: 'A brown pet with four feet and floppy ears', fil: 'Kulay kayumangging alagang may apat na paa at nakalaylay na tainga'},
  bird: {en: 'A yellow animal with wings and a beak', fil: 'Dilaw na hayop na may mga pakpak at tuka'},
  fish: {en: 'An orange animal with fins', fil: 'Kulay kahel na hayop na may mga palikpik'},
  turtle: {en: 'A small green animal with a hard shell', fil: 'Maliit na berdeng hayop na may matigas na talukap'},
};

export function WordPicture({word, language, className = ''}) {
  const key = typeof word === 'string' ? word.trim().toLowerCase() : '';
  if (!Object.hasOwn(pictureDescriptions, key)) return null;
  return <img className={`mission-word-picture ${className}`} src={missionArt(key)}
    alt={pictureDescriptions[key][language] ?? ''} width={320} height={320}/>;
}
