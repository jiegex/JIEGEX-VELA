const VIDEO_EXTENSIONS = /\.(?:mkv|mp4|m4v|avi|mov|wmv|ts|m2ts|webm|flv|mpg|mpeg)$/i;
const EXCLUDED_WORDS = /\b(?:trailer|teaser|sample|preview|featurette|behind[ ._-]?the[ ._-]?scenes|extras?|making[ ._-]?of)\b|花絮|预告片|预告|片花|样片/i;
const RESOLUTION = /\b(4320p|2160p|4k|uhd|1440p|1080p|fhd|720p|hd|576p|480p)\b/i;
const DYNAMIC_RANGE = /\b(dolby[ ._-]?vision|dovi|dv|hdr10\+|hdr10plus|hdr10|hdr|hlg)\b/i;
const AUDIO_TAGS = /\b(truehd|atmos|dts[- .]?hd(?:[- .]?ma)?|dts|eac3|ddp?5?\.?1?|aac|flac|pcm|ac3)\b/ig;
const YEAR = /\b(19\d{2}|20\d{2})\b/;
const EPISODE = /\bS(\d{1,2})[ ._-]*E(\d{1,3})\b/i;
const DISC = /\b(\d{1,2})x(\d{1,3})\b/i;

function cleanSeparators(value) {
  return value.replace(/[._]+/g, " ").replace(/[\[\]{}]/g, " ").replace(/\s+/g, " ").trim();
}

export function parseCloudMediaFilename(input) {
  const rawFilename = String(input ?? "").split(/[\\/]/).pop() ?? "";
  const withoutExtension = rawFilename.replace(VIDEO_EXTENSIONS, "");
  const excluded = EXCLUDED_WORDS.test(withoutExtension);
  const episodeMatch = withoutExtension.match(EPISODE) || withoutExtension.match(DISC);
  const yearMatch = withoutExtension.match(YEAR);
  const resolutionMatch = withoutExtension.match(RESOLUTION);
  const dynamicMatch = withoutExtension.match(DYNAMIC_RANGE);
  const audioMatches = [...withoutExtension.matchAll(AUDIO_TAGS)];
  const metadataStart = [yearMatch?.index, episodeMatch?.index, resolutionMatch?.index, dynamicMatch?.index, ...audioMatches.map(match => match.index)].filter(Number.isInteger);
  const firstTag = metadataStart.length ? Math.min(...metadataStart) : withoutExtension.length;
  let titlePart = cleanSeparators(withoutExtension.slice(0, firstTag));
  const bracketedEnglish = titlePart.match(/[（(]([^()（）]*[A-Za-z][^()（）]*)[）)]/);
  const enTitle = bracketedEnglish?.[1]?.trim() ?? null;
  if (bracketedEnglish) titlePart = titlePart.replace(bracketedEnglish[0], " ");
  const cleanTitle = cleanSeparators(titlePart).replace(/[-–—]+$/g, "").trim();
  const resolution = resolutionMatch ? ({"4320p":"8K","2160p":"4K","4k":"4K","uhd":"4K","1440p":"1440P","1080p":"1080P","fhd":"1080P","720p":"720P","hd":"720P","576p":"576P","480p":"480P"})[resolutionMatch[1].toLowerCase()] : null;
  const dynamicKey = dynamicMatch?.[1].toLowerCase().replace(/[._-]/g, " ");
  const videoDynamicRange = dynamicKey ? ({"dv":"Dolby Vision","dovi":"Dolby Vision","dolby vision":"Dolby Vision","hdr10+":"HDR10+","hdr10plus":"HDR10+","hdr10":"HDR10","hdr":"HDR","hlg":"HLG"})[dynamicKey] || dynamicMatch[1].toUpperCase() : null;
  return {rawFilename,cleanTitle,enTitle,releaseYear:yearMatch?Number(yearMatch[1]):null,season:episodeMatch?Number(episodeMatch[1]):null,episode:episodeMatch?Number(episodeMatch[2]):null,resolution,videoDynamicRange,audioTracks:[...new Set(audioMatches.map(match=>match[0].toUpperCase()))],isSampleOrTrailer:excluded};
}
