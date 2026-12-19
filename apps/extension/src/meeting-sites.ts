export function captionSelectors(host: string) {
  if (host === 'meet.google.com') return { row: '.nMcdL', speaker: '.NWpY1d', text: '.ygicle' };
  if (host === 'teams.microsoft.com')
    return { row: '[data-tid="closed-caption-item"]', speaker: '[data-tid="author"]', text: '[data-tid="closed-caption-text"]' };
  if (host === 'zoom.us' || host.endsWith('.zoom.us'))
    return {
      row: '.live-transcription-subtitle__item',
      speaker: '.live-transcription-subtitle__speaker',
      text: '.live-transcription-subtitle__text',
    };
  return null;
}

export function formatTranscript(lines: readonly { at: string; speaker: string; text: string }[]) {
  return lines.map((line) => '[' + line.at + '] ' + line.speaker + ': ' + line.text).join('\n');
}
