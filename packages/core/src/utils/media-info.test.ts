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

  it('classifies the Spanish track titles reported for From S03E02', () => {
    const result = parseMediaInfo({
      audio: [
        { lang: 'spa', title: 'European Spanish' },
        { lang: 'spa', title: 'Spanish [Latinoamericano]' },
        { lang: 'spa', title: 'Spanish' },
        { lang: 'und', title: 'Spanish' },
        { lang: 'eng', title: 'Spanish [Latinoamericano]' },
      ],
      subtitle: [{ lang: 'spa', title: 'Spanish [Latinoamericano] (SDH)' }],
    });

    assert.deepEqual(
      result?.audioTracks?.map(({ lang }) => lang),
      ['Spanish', 'Latino', 'Spanish (Unknown)', 'Spanish (Unknown)', 'English']
    );
    assert.deepEqual(result?.subtitles, ['Latino']);
  });

  it('uses the probed filename to qualify the sole generic Spanish audio track', () => {
    const result = parseMediaInfo(
      {
        video: { codec: 'h264' },
        audio: [{ index: 1, codec: 'aac', lang: 'spa', ch: 2 }],
        subtitle: [{ lang: 'spa' }],
      },
      'local',
      'Catching Fire (2013) [1080P][Castellano].mp4'
    );
    assert.deepEqual(result?.languages, ['Spanish']);
    assert.equal(result?.mediaInfoSource, 'local');
    assert.equal(result?.audioTracks?.[0]?.lang, 'Spanish');
    assert.deepEqual(result?.audioTags, ['AAC']);
    assert.deepEqual(result?.subtitles, ['Spanish (Unknown)']);
  });

  it('leaves track regions alone when the filename cannot disambiguate them', () => {
    const castilian = 'Example [Castellano].mkv';
    const cases = [
      {
        file: '[Castellano]/Example.mkv',
        tags: ['spa'],
        expected: ['Spanish (Unknown)'],
      },
      {
        file: 'Example [Castellano Latino].mkv',
        tags: ['spa'],
        expected: ['Spanish (Unknown)'],
      },
      { file: castilian, tags: ['es-419'], expected: ['Latino'] },
      {
        file: castilian,
        tags: ['es-ES', 'spa'],
        expected: ['Spanish', 'Spanish (Unknown)'],
      },
    ];
    for (const { file, tags, expected } of cases) {
      const result = parseMediaInfo(
        { audio: tags.map((lang) => ({ lang })) },
        'local',
        file
      );
      assert.deepEqual(result?.languages, expected, file);
    }
  });

  it('confirms the 10bit tag from bit depth alone, even without hdr info', () => {
    const result = parseMediaInfo({ video: { codec: 'hevc', bit_depth: 10 } });
    assert.deepEqual(result?.visualTags, ['10bit']);
  });

  it('keeps the bitrate and sample rate a probe measured for each audio track', () => {
    const result = parseMediaInfo({
      audio: [
        { codec: 'truehd', ch: 8, br: 4_500_000, sample_rate: 48_000 },
        { codec: 'aac', ch: 2, br: 0 },
      ],
    });
    assert.equal(result?.audioTracks?.[0].bitrate, 4_500_000);
    assert.equal(result?.audioTracks?.[0].sampleRate, 48_000);
    assert.equal(result?.audioTracks?.[1].bitrate, undefined);
    assert.equal(result?.audioTracks?.[1].sampleRate, undefined);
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
