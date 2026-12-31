import type { Song, StreamQuality } from '../api/subsonic';

export function formatDuration(seconds?: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatTotalDuration(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) {
    return '0 мин';
  }
  const totalMins = Math.round(seconds / 60);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours} ч ${mins} мин` : `${hours} ч`;
  }
  return `${Math.max(1, totalMins)} мин`;
}

export function formatSampleRate(hz?: number): string | null {
  if (!hz || !Number.isFinite(hz) || hz <= 0) return null;
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz}kHz` : `${khz.toFixed(1)}kHz`;
}

export interface QualityParts {
  codec: string;
  bitrate: string | null;
  sampleRate: string | null;
  isTranscoded: boolean;
}

export function getTrackQualityParts(song: Song, streamQuality: StreamQuality): QualityParts {
  if (streamQuality === 'opus128') {
    return {
      codec: 'OPUS',
      bitrate: '128k',
      sampleRate: formatSampleRate(song.samplingRate) ?? '48kHz',
      isTranscoded: true,
    };
  }
  const codec = (song.suffix || song.contentType?.split('/')[1] || 'RAW').toUpperCase();
  const bitrate = song.bitRate ? `${song.bitRate}k` : null;
  const sampleRate = formatSampleRate(song.samplingRate);
  return {
    codec,
    bitrate,
    sampleRate,
    isTranscoded: false,
  };
}

export function pluralizeRu(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} ${one}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} ${few}`;
  return `${count} ${many}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  const decimals = idx === 0 ? 0 : val >= 100 ? 0 : 1;
  return `${val.toFixed(decimals)} ${units[idx]}`;
}
