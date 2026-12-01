import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toWireMediaInfo } from '../media-info/wire.js';
import { parseMediaInfo, normaliseParsedMediaInfo } from './media-info.js';

describe('parseMediaInfo', () => {
  it('confirms an empty language list rather than dropping it, when an audio track has no language tag', () => {
    const result = parseMediaInfo({ audio: [{ codec: 'eac3', ch: 6 }] });
    assert.deepEqual(result?.languages, []);
    assert.equal(result?.mediaInfoQuality, 'probe');
  });

  it('confirms an empty audio list rather than dropping it, when the probe reports no audio tracks at all', () => {
    const result = parseMediaInfo({ audio: [] });
    assert.deepEqual(result?.languages, []);
    assert.deepEqual(result?.audioTracks, []);
  });

  it('confirms an empty subtitle list rather than dropping it, when the probe reports no subtitle tracks at all', () => {
    const result = parseMediaInfo({ subtitle: [] });
    assert.deepEqual(result?.subtitles, []);
    assert.deepEqual(result?.subtitleTracks, []);
  });

  it('leaves visual tags unset when the probe has no video section at all', () => {
    const result = parseMediaInfo({ audio: [{ codec: 'aac', lang: 'eng' }] });
    assert.equal(result?.visualTags, undefined);
  });

  it('leaves visual tags unset when the video section reports neither hdr nor bit depth', () => {
    const result = parseMediaInfo({
      video: { codec: 'hevc', w: 1920, h: 1080 },
    });
    assert.equal(result?.visualTags, undefined);
  });

  it('uses the stored pixel format when bit depth is unavailable', () => {
    const result = parseMediaInfo(
      toWireMediaInfo({
        chapters: false,
        tracks: [
          {
            index: 0,
            type: 'video',
            codec: 'hevc',
            pixelFormat: 'yuv420p10le',
          },
        ],
      })
    );
    assert.deepEqual(result?.visualTags, ['10bit']);
    assert.equal(
      parseMediaInfo({ video: { pix_fmt: 'yuv420p' } })?.visualTags,
      undefined
    );
  });

  it('adds explicitly named object audio while keeping the base audio format', () => {
    const result = parseMediaInfo({
      audio: [
        { codec: 'truehd', title: 'TrueHD 7.1 Atmos' },
        { codec: 'dts', profile: 'DTS-HD MA', title: 'DTS-HD MA 7.1' },
        { codec: 'dts', profile: 'DTS-HD MA', title: 'DTS:X' },
        { codec: 'aac', title: 'AAC commentary on Atmos' },
      ],
    });
    assert.deepEqual(
      result?.audioTracks?.map((t) => t.tags),
      [['TrueHD', 'Atmos'], ['DTS-HD MA'], ['DTS-HD MA', 'DTS:X'], ['AAC']]
    );
  });

  it('keeps unspecified Spanish distinct from both regional dubs', () => {
    const result = parseMediaInfo({
      audio: [
        { lang: 'spa', title: 'DD 5.1' },
        { lang: 'spa', title: 'Español de España' },
        { lang: 'spa', title: 'Latin American' },
        { lang: 'Castilian' },
        { lang: 'Spanish (Argentina)' },
        { lang: 'es-ES', title: 'Latino' },
        { lang: 'spa', title: 'Latino y Castellano' },
      ],
      subtitle: [{ lang: 'es-419' }, { lang: 'und', title: 'Castellano' }],
    });
    assert.deepEqual(
      result?.audioTracks?.map((t) => t.lang),
      [
        'Spanish (Unknown)',
        'Spanish',
        'Latino',
        'Spanish',
        'Latino',
        'Spanish',
        'Spanish (Unknown)',
      ]
    );
    assert.deepEqual(result?.languages, [
      'Spanish (Unknown)',
      'Spanish',
      'Latino',
    ]);
    assert.deepEqual(result?.subtitles, ['Latino', 'Spanish']);
  });

  it('confirms the 10bit tag from bit depth alone, even without hdr info', () => {
    const result = parseMediaInfo({ video: { codec: 'hevc', bit_depth: 10 } });
    assert.deepEqual(result?.visualTags, ['10bit']);
  });
});

describe('normaliseParsedMediaInfo', () => {
  it('keeps an explicitly empty field as confirmed, not dropped', () => {
    const result = normaliseParsedMediaInfo({
      mediaInfoQuality: 'indexer',
      languages: [],
    });
    assert.deepEqual(result?.languages, []);
    assert.equal(result?.mediaInfoQuality, 'indexer');
  });

  it('drops a field the caller never set at all', () => {
    const result = normaliseParsedMediaInfo({ encode: 'HEVC' });
    assert.equal(result?.languages, undefined);
  });

  it('keeps an explicitly empty track list as confirmed, not dropped', () => {
    const result = normaliseParsedMediaInfo({ audioTracks: [] });
    assert.deepEqual(result?.audioTracks, []);
  });

  it('returns undefined when nothing at all was given', () => {
    assert.equal(normaliseParsedMediaInfo({}), undefined);
  });
});
