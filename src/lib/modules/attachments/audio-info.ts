import { videoFileInfo } from '@/lib/modules/video/video-info';

export interface AudioFileInfo {
  container: 'wav' | 'mp3' | 'ogg' | 'webm' | 'mp4';
  mimeType: 'audio/wav' | 'audio/mpeg' | 'audio/ogg' | 'audio/webm' | 'audio/mp4';
  durationSeconds: number | null;
  durationAccuracy: 'container' | 'estimated' | 'unavailable';
  sampleRate: number | null;
  channels: number | null;
  bitrateKbps: number | null;
  codec: string | null;
}

const MAX_OGG_PAGES = 20_000;

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function readUint16(bytes: Uint8Array, offset: number): number {
  if (offset + 2 > bytes.length) return 0;
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function readUint32(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) return 0;
  return (
    ((bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16)) >>> 0) +
    bytes[offset + 3]! * 2 ** 24
  );
}

function readUint64(bytes: Uint8Array, offset: number): number {
  const low = readUint32(bytes, offset);
  const high = readUint32(bytes, offset + 4);
  const value = high * 2 ** 32 + low;
  return Number.isSafeInteger(value) ? value : Number.MAX_SAFE_INTEGER;
}

function readInt16(bytes: Uint8Array, offset: number): number {
  const value = readUint16(bytes, offset);
  return value > 0x7fff ? value - 0x10000 : value;
}

function plausible(sampleRate: number | null, channels: number | null): boolean {
  return (
    sampleRate !== null &&
    sampleRate >= 8_000 &&
    sampleRate <= 192_000 &&
    channels !== null &&
    channels >= 1 &&
    channels <= 8
  );
}

function wavInfo(bytes: Uint8Array): AudioFileInfo | null {
  if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WAVE') return null;
  let offset = 12;
  let sampleRate: number | null = null;
  let channels: number | null = null;
  let byteRate: number | null = null;
  let bits: number | null = null;
  let audioFormat: number | null = null;
  let dataSize: number | null = null;
  let chunks = 0;
  while (offset + 8 <= bytes.length && chunks < 512) {
    const id = ascii(bytes, offset, 4);
    const size = readUint32(bytes, offset + 4);
    const payload = offset + 8;
    if (payload + size > bytes.length + 1) break;
    chunks += 1;
    if (id === 'fmt ' && size >= 16) {
      audioFormat = readUint16(bytes, payload);
      channels = readUint16(bytes, payload + 2);
      sampleRate = readUint32(bytes, payload + 4);
      byteRate = readUint32(bytes, payload + 8);
      bits = readUint16(bytes, payload + 14);
    }
    if (id === 'data') {
      dataSize = size;
      break;
    }
    offset = payload + size + (size % 2);
  }
  if (!plausible(sampleRate, channels) || dataSize === null) return null;
  if (audioFormat !== 1 && audioFormat !== 3) return null;
  if (byteRate === null || byteRate < 1) return null;
  return {
    container: 'wav',
    mimeType: 'audio/wav',
    durationSeconds: dataSize / byteRate,
    durationAccuracy: 'container',
    sampleRate,
    channels,
    bitrateKbps: Math.round((byteRate * 8) / 1000),
    codec: audioFormat === 1 ? `pcm_s${bits ?? 16}` : `pcm_f${bits ?? 32}`,
  };
}

function id3Size(bytes: Uint8Array): number {
  if (bytes.length < 10 || ascii(bytes, 0, 3) !== 'ID3') return 0;
  const size =
    ((bytes[6]! & 0x7f) << 21) |
    ((bytes[7]! & 0x7f) << 14) |
    ((bytes[8]! & 0x7f) << 7) |
    (bytes[9]! & 0x7f);
  return Math.min(bytes.length, 10 + size);
}

const MP3_BITRATES: Record<string, readonly number[]> = {
  '1-1': [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  '1-2': [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  '1-3': [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  '2-1': [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  '2-2': [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  '2-3': [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

function mp3Frame(bytes: Uint8Array, offset: number) {
  if (offset + 4 > bytes.length) return null;
  const first = bytes[offset]!;
  const second = bytes[offset + 1]!;
  if (first !== 0xff || (second & 0xe0) !== 0xe0) return null;
  const versionBits = (second >> 3) & 0x03;
  const layerBits = (second >> 1) & 0x03;
  if (versionBits === 1 || layerBits === 0) return null;
  const version = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 2.5;
  const layer = 4 - layerBits;
  const bitrateIndex = (bytes[offset + 2]! >> 4) & 0x0f;
  const sampleIndex = (bytes[offset + 2]! >> 2) & 0x03;
  if (bitrateIndex === 0 || bitrateIndex === 15 || sampleIndex === 3) return null;
  const table = MP3_BITRATES[`${version === 1 ? 1 : 2}-${layer}`];
  if (!table) return null;
  const bitrateKbps = table[bitrateIndex] ?? 0;
  const sampleRates =
    version === 1
      ? [44_100, 48_000, 32_000]
      : version === 2
        ? [22_050, 24_000, 16_000]
        : [11_025, 12_000, 8_000];
  const sampleRate = sampleRates[sampleIndex] ?? 0;
  if (bitrateKbps < 1 || sampleRate < 1) return null;
  const channelMode = (bytes[offset + 3]! >> 6) & 0x03;
  return {
    bitrateKbps,
    sampleRate,
    channels: channelMode === 3 ? 1 : 2,
    version,
    layer,
  };
}

function mp3Info(bytes: Uint8Array): AudioFileInfo | null {
  const start = id3Size(bytes);
  let offset = start;
  let frame = mp3Frame(bytes, offset);
  let guard = 0;
  while (!frame && offset + 4 < bytes.length && guard < 4_096) {
    offset += 1;
    guard += 1;
    frame = mp3Frame(bytes, offset);
  }
  if (!frame) return null;
  const audioBytes = Math.max(0, bytes.length - offset);
  const duration = audioBytes > 0 ? (audioBytes * 8) / (frame.bitrateKbps * 1000) : null;
  return {
    container: 'mp3',
    mimeType: 'audio/mpeg',
    durationSeconds: duration,
    durationAccuracy: duration === null ? 'unavailable' : 'estimated',
    sampleRate: frame.sampleRate,
    channels: frame.channels,
    bitrateKbps: frame.bitrateKbps,
    codec: `mp${frame.version === 1 ? '1' : '2'}l${frame.layer}`,
  };
}

function oggInfo(bytes: Uint8Array): AudioFileInfo | null {
  if (ascii(bytes, 0, 4) !== 'OggS') return null;
  let offset = 0;
  let pages = 0;
  let sampleRate: number | null = null;
  let channels: number | null = null;
  let codec: string | null = null;
  let lastGranule = 0;
  let firstPacket: Uint8Array | null = null;
  while (offset + 27 <= bytes.length && pages < MAX_OGG_PAGES) {
    if (ascii(bytes, offset, 4) !== 'OggS') break;
    const segments = bytes[offset + 26]!;
    const tableEnd = offset + 27 + segments;
    if (tableEnd > bytes.length) break;
    let payloadLength = 0;
    for (let index = 0; index < segments; index += 1) {
      payloadLength += bytes[offset + 27 + index]!;
    }
    const payload = tableEnd;
    if (payload + payloadLength > bytes.length) break;
    const granule = readUint64(bytes, offset + 6);
    if (granule > lastGranule) lastGranule = granule;
    if (!firstPacket && payloadLength > 0) {
      firstPacket = bytes.subarray(payload, payload + Math.min(payloadLength, 64));
    }
    pages += 1;
    offset = payload + payloadLength;
  }
  if (!firstPacket) return null;
  if (ascii(firstPacket, 0, 8) === 'OpusHead') {
    codec = 'opus';
    sampleRate = 48_000;
    channels = firstPacket[9] ?? null;
  } else if (firstPacket[0] === 1 && ascii(firstPacket, 1, 6) === 'vorbis') {
    codec = 'vorbis';
    channels = firstPacket[11] ?? null;
    sampleRate = readUint32(firstPacket, 12);
  } else {
    return null;
  }
  if (!plausible(sampleRate, channels)) return null;
  return {
    container: 'ogg',
    mimeType: 'audio/ogg',
    durationSeconds: lastGranule > 0 && sampleRate ? lastGranule / sampleRate : null,
    durationAccuracy: lastGranule > 0 ? 'container' : 'unavailable',
    sampleRate,
    channels,
    bitrateKbps: lastGranule > 0 ? Math.round((bytes.length * 8) / lastGranule / 1000) : null,
    codec,
  };
}

/**
 * Reads audio container headers only. Duration is derived from container timing
 * metadata where available, or estimated from a parsed MP3 frame bitrate.
 */
export function audioFileInfo(bytes: Uint8Array): AudioFileInfo | null {
  const wav = wavInfo(bytes);
  if (wav) return wav;
  const mp3 = mp3Info(bytes);
  if (mp3) return mp3;
  const ogg = oggInfo(bytes);
  if (ogg) return ogg;
  const video = videoFileInfo(bytes);
  if (!video) return null;
  return {
    container: video.container,
    mimeType: video.container === 'mp4' ? 'audio/mp4' : 'audio/webm',
    durationSeconds: video.durationSeconds,
    durationAccuracy: video.durationSeconds !== null ? 'container' : 'unavailable',
    sampleRate: null,
    channels: null,
    bitrateKbps: null,
    codec: video.container,
  };
}

export function audioMetadata(
  info: AudioFileInfo,
): Record<string, string | number | boolean | null> {
  return {
    container: info.container,
    durationSeconds: info.durationSeconds,
    durationAccuracy: info.durationAccuracy,
    sampleRate: info.sampleRate,
    channels: info.channels,
    bitrateKbps: info.bitrateKbps,
    codec: info.codec,
    headerVerified: true,
  };
}

export function silencePeak(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return true;
  for (let index = 0; index < bytes.length; index += 2) {
    if (Math.abs(readInt16(bytes, index)) > 8) return false;
  }
  return true;
}
