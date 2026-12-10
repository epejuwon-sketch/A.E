export interface VideoFileInfo {
  container: 'mp4' | 'webm';
  mimeType: 'video/mp4' | 'video/webm';
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  videoTracks: number;
  audioTracks: number;
}

const MAX_BOXES = 20_000;
const MAX_ELEMENTS = 20_000;

function readUint32(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return (
    ((bytes[offset]! << 24) >>> 0) +
    (bytes[offset + 1]! << 16) +
    (bytes[offset + 2]! << 8) +
    bytes[offset + 3]!
  );
}

function readUint64(bytes: Uint8Array, offset: number): number {
  const high = readUint32(bytes, offset);
  const low = readUint32(bytes, offset + 4);
  const value = high * 2 ** 32 + low;
  return Number.isSafeInteger(value) ? value : Number.MAX_SAFE_INTEGER;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

interface Mp4Box {
  type: string;
  payload: number;
  end: number;
}

function nextBox(bytes: Uint8Array, offset: number, limit: number): Mp4Box | null {
  if (offset + 8 > limit) return null;
  let size = readUint32(bytes, offset);
  const type = ascii(bytes, offset + 4, 4);
  let header = 8;
  if (size === 1) {
    if (offset + 16 > limit) return null;
    size = readUint64(bytes, offset + 8);
    header = 16;
  } else if (size === 0) {
    size = limit - offset;
  }
  if (size < header || !Number.isFinite(size)) return null;
  const end = offset + size;
  if (end > limit + 1) return null;
  return { type, payload: offset + header, end: Math.min(end, limit) };
}

function mp4Duration(bytes: Uint8Array, box: Mp4Box): number | null {
  if (box.payload + 4 > box.end) return null;
  const version = bytes[box.payload]!;
  const base = box.payload + 4;
  if (version === 1) {
    if (base + 32 > box.end) return null;
    const timescale = readUint32(bytes, base + 16);
    const duration = readUint64(bytes, base + 20);
    return timescale > 0 && duration > 0 ? duration / timescale : null;
  }
  if (base + 20 > box.end) return null;
  const timescale = readUint32(bytes, base + 8);
  const duration = readUint32(bytes, base + 12);
  return timescale > 0 && duration > 0 ? duration / timescale : null;
}

function mp4TrackDimensions(
  bytes: Uint8Array,
  box: Mp4Box,
): { width: number; height: number } | null {
  if (box.end - box.payload < 8) return null;
  const width = readUint32(bytes, box.end - 8) / 65_536;
  const height = readUint32(bytes, box.end - 4) / 65_536;
  if (width < 1 || height < 1 || width > 16_384 || height > 16_384) return null;
  return { width: Math.round(width), height: Math.round(height) };
}

function parseMp4(bytes: Uint8Array): VideoFileInfo | null {
  if (bytes.length < 16 || ascii(bytes, 4, 4) !== 'ftyp') return null;
  let moov: Mp4Box | null = null;
  let offset = 0;
  let boxes = 0;
  while (offset < bytes.length && boxes < MAX_BOXES) {
    const box = nextBox(bytes, offset, bytes.length);
    if (!box) break;
    boxes += 1;
    if (box.type === 'moov') {
      moov = box;
      break;
    }
    if (box.end <= offset) break;
    offset = box.end;
  }
  if (!moov)
    return {
      container: 'mp4',
      mimeType: 'video/mp4',
      width: null,
      height: null,
      durationSeconds: null,
      videoTracks: 0,
      audioTracks: 0,
    };

  let duration: number | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let videoTracks = 0;
  let audioTracks = 0;
  let offsetInMoov = moov.payload;
  let innerBoxes = 0;
  while (offsetInMoov < moov.end && innerBoxes < MAX_BOXES) {
    const box = nextBox(bytes, offsetInMoov, moov.end);
    if (!box) break;
    innerBoxes += 1;
    if (box.type === 'mvhd') duration = mp4Duration(bytes, box);
    if (box.type === 'trak') {
      let trackOffset = box.payload;
      while (trackOffset < box.end && innerBoxes < MAX_BOXES) {
        const child = nextBox(bytes, trackOffset, box.end);
        if (!child) break;
        innerBoxes += 1;
        if (child.type === 'tkhd') {
          const dimensions = mp4TrackDimensions(bytes, child);
          if (dimensions && !width) {
            width = dimensions.width;
            height = dimensions.height;
          }
        }
        if (child.type === 'hdlr' && child.payload + 12 <= child.end) {
          const handler = ascii(bytes, child.payload + 8, 4);
          if (handler === 'vide') videoTracks += 1;
          if (handler === 'soun') audioTracks += 1;
        }
        if (child.type === 'mdia') {
          let mediaOffset = child.payload;
          while (mediaOffset < child.end && innerBoxes < MAX_BOXES) {
            const media = nextBox(bytes, mediaOffset, child.end);
            if (!media) break;
            innerBoxes += 1;
            if (media.type === 'hdlr' && media.payload + 12 <= media.end) {
              const handler = ascii(bytes, media.payload + 8, 4);
              if (handler === 'vide') videoTracks += 1;
              if (handler === 'soun') audioTracks += 1;
            }
            if (media.end <= mediaOffset) break;
            mediaOffset = media.end;
          }
        }
        if (child.end <= trackOffset) break;
        trackOffset = child.end;
      }
    }
    if (box.end <= offsetInMoov) break;
    offsetInMoov = box.end;
  }
  return {
    container: 'mp4',
    mimeType: 'video/mp4',
    width,
    height,
    durationSeconds: duration,
    videoTracks,
    audioTracks,
  };
}

interface EbmlElement {
  id: number;
  payload: number;
  end: number;
  unknownSize: boolean;
}

function ebmlLength(first: number, maximum: number): number {
  let mask = 0x80;
  for (let length = 1; length <= maximum; length += 1) {
    if ((first & mask) !== 0) return length;
    mask >>= 1;
  }
  return 0;
}

function ebmlIdLength(first: number): number {
  return ebmlLength(first, 4);
}

function readEbmlId(
  bytes: Uint8Array,
  offset: number,
  limit: number,
): { id: number; length: number } | null {
  if (offset >= limit) return null;
  const length = ebmlIdLength(bytes[offset]!);
  if (length < 1 || length > 4 || offset + length > limit) return null;
  let id = 0;
  for (let index = 0; index < length; index += 1) id = id * 256 + bytes[offset + index]!;
  return { id, length };
}

function readEbmlSize(
  bytes: Uint8Array,
  offset: number,
  limit: number,
): { size: number | null; length: number } | null {
  if (offset >= limit) return null;
  const first = bytes[offset]!;
  const length = ebmlLength(first, 8);
  if (length < 1 || offset + length > limit) return null;
  let value = first & ((1 << (8 - length)) - 1);
  let allOnes = value === (1 << (8 - length)) - 1;
  for (let index = 1; index < length; index += 1) {
    const byte = bytes[offset + index]!;
    value = value * 256 + byte;
    if (byte !== 0xff) allOnes = false;
  }
  return { size: allOnes ? null : value, length };
}

function readEbmlElement(bytes: Uint8Array, offset: number, limit: number): EbmlElement | null {
  const id = readEbmlId(bytes, offset, limit);
  if (!id) return null;
  const size = readEbmlSize(bytes, offset + id.length, limit);
  if (!size) return null;
  const payload = offset + id.length + size.length;
  if (payload > limit) return null;
  const end = size.size === null ? limit : Math.min(limit, payload + size.size);
  return { id: id.id, payload, end, unknownSize: size.size === null };
}

function ebmlUint(bytes: Uint8Array, element: EbmlElement): number {
  let value = 0;
  for (let index = element.payload; index < element.end; index += 1) {
    value = value * 256 + bytes[index]!;
    if (value > Number.MAX_SAFE_INTEGER) return Number.MAX_SAFE_INTEGER;
  }
  return value;
}

function ebmlFloat(bytes: Uint8Array, element: EbmlElement): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (element.end - element.payload === 4) return view.getFloat32(element.payload);
  if (element.end - element.payload === 8) return view.getFloat64(element.payload);
  return null;
}

function parseWebm(bytes: Uint8Array): VideoFileInfo | null {
  if (
    bytes.length < 4 ||
    bytes[0] !== 0x1a ||
    bytes[1] !== 0x45 ||
    bytes[2] !== 0xdf ||
    bytes[3] !== 0xa3
  ) {
    return null;
  }
  let segment: EbmlElement | null = null;
  let offset = 0;
  let elements = 0;
  let invalidBytes = 0;
  while (offset < bytes.length && elements < MAX_ELEMENTS) {
    const element = readEbmlElement(bytes, offset, bytes.length);
    if (!element) {
      // Browser MediaRecorder reserves SeekHead space with zero padding between elements.
      offset += 1;
      invalidBytes += 1;
      if (invalidBytes > 2_048) break;
      continue;
    }
    invalidBytes = 0;
    elements += 1;
    if (element.id === 0x18538067) {
      segment = element;
      break;
    }
    if (element.end <= offset) break;
    offset = element.end;
  }
  if (!segment)
    return {
      container: 'webm',
      mimeType: 'video/webm',
      width: null,
      height: null,
      durationSeconds: null,
      videoTracks: 0,
      audioTracks: 0,
    };

  let width: number | null = null;
  let height: number | null = null;
  let duration: number | null = null;
  let videoTracks = 0;
  let audioTracks = 0;
  let timecodeScale = 1_000_000;
  offset = segment.payload;
  elements = 0;
  invalidBytes = 0;
  while (offset < segment.end && elements < MAX_ELEMENTS) {
    const element = readEbmlElement(bytes, offset, segment.end);
    if (!element) {
      offset += 1;
      invalidBytes += 1;
      if (invalidBytes > 4_096) break;
      continue;
    }
    invalidBytes = 0;
    elements += 1;
    if (element.id === 0x1549a966) {
      let infoOffset = element.payload;
      let infoElements = 0;
      while (infoOffset < element.end && infoElements < MAX_ELEMENTS) {
        const child = readEbmlElement(bytes, infoOffset, element.end);
        if (!child) break;
        infoElements += 1;
        if (child.id === 0x2ad7b1) timecodeScale = Math.max(1, ebmlUint(bytes, child));
        if (child.id === 0x4489) {
          const value = ebmlFloat(bytes, child);
          if (value !== null && value > 0) duration = value;
        }
        if (child.end <= infoOffset) break;
        infoOffset = child.end;
      }
    }
    if (element.id === 0x1654ae6b) {
      let trackOffset = element.payload;
      let trackElements = 0;
      while (trackOffset < element.end && trackElements < MAX_ELEMENTS) {
        const entry = readEbmlElement(bytes, trackOffset, element.end);
        if (!entry) break;
        trackElements += 1;
        if (entry.id === 0xae) {
          let entryOffset = entry.payload;
          let entryElements = 0;
          let trackType: number | null = null;
          let trackWidth: number | null = null;
          let trackHeight: number | null = null;
          while (entryOffset < entry.end && entryElements < MAX_ELEMENTS) {
            const child = readEbmlElement(bytes, entryOffset, entry.end);
            if (!child) break;
            entryElements += 1;
            if (child.id === 0x83) trackType = ebmlUint(bytes, child);
            if (child.id === 0xe0) {
              let videoOffset = child.payload;
              let videoElements = 0;
              while (videoOffset < child.end && videoElements < MAX_ELEMENTS) {
                const videoChild = readEbmlElement(bytes, videoOffset, child.end);
                if (!videoChild) break;
                videoElements += 1;
                if (videoChild.id === 0xb0) trackWidth = ebmlUint(bytes, videoChild);
                if (videoChild.id === 0xba) trackHeight = ebmlUint(bytes, videoChild);
                if (videoChild.end <= videoOffset) break;
                videoOffset = videoChild.end;
              }
            }
            if (child.end <= entryOffset) break;
            entryOffset = child.end;
          }
          if ((trackType === null || trackType === 1) && trackWidth && trackHeight && !width) {
            width = trackWidth;
            height = trackHeight;
          }
          if (trackType === 1) videoTracks += 1;
          if (trackType === 2) audioTracks += 1;
        }
        if (entry.end <= trackOffset) break;
        trackOffset = entry.end;
      }
    }
    if (element.id === 0x1f43b675 && element.unknownSize) break;
    if (element.end <= offset) break;
    offset = element.end;
  }
  const durationSeconds =
    duration !== null && duration > 0 ? (duration * timecodeScale) / 1_000_000_000 : null;
  return {
    container: 'webm',
    mimeType: 'video/webm',
    width,
    height,
    durationSeconds,
    videoTracks,
    audioTracks,
  };
}

/** Reads container headers only. It never decodes or trusts media pixels. */
export function videoFileInfo(bytes: Uint8Array): VideoFileInfo | null {
  return parseMp4(bytes) ?? parseWebm(bytes);
}

export function videoContainerMime(container: 'mp4' | 'webm'): 'video/mp4' | 'video/webm' {
  return container === 'mp4' ? 'video/mp4' : 'video/webm';
}
