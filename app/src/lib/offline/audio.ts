import { forVoice, type Voice } from '$lib/voice';

/** The recordings and pictures a page or its data names, each once: a recording as the content stores it (/audio/f/..). */
export const filesIn = (text: string) => [...new Set(text.match(/\/audio\/[a-z0-9]+\/[\w-]+\.mp3(?:\?v=[a-f0-9-]+)?|\/img\/[\w/-]+\.(?:webp|png|jpe?g|avif)/g) ?? [])];

/** Where to look for a recording: the chosen voice may lack it, the stored address always exists. */
export const placesOf = (path: string, voice: Voice) => [...new Set([forVoice(path, voice), path])];

export const megabytes = (bytes: number) => (bytes < 50_000 ? 'under 0.1 MB' : `${(bytes / 1e6).toFixed(1)} MB`);
