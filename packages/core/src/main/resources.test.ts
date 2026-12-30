import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import '../index.js';
import type { Addon, ParsedStream, UserData } from '../db/schemas.js';
import { CustomFormatter } from '../formatters/custom.js';
import { applyMediaInfo } from '../media-info/apply.js';
import { StremthruTorzPreset } from '../presets/stremthruTorz.js';
import type { StreamContext } from '../streams/context.js';
import StreamDeduplicator from '../streams/deduplicator.js';
import StreamFilterer from '../streams/filterer.js';
import StreamLimiter from '../streams/limiter.js';
import StreamPrecomputer from '../streams/precomputer.js';
import Proxifier from '../streams/proxifier.js';
import StreamSorter from '../streams/sorter.js';
import { processStreams } from './resources.js';
import type { AIOStreamsContext } from './types.js';

const filename =
  'The Hunger Games 2 Catching Fire (2013) [1080P][Castellano][VerPeliculasOnline.org].mp4';
const infoHash = 'c33d5ff6b7b26af6be201db5a73ac4adb5bbe523';

function makeStream(
  addon: string,
  file: Partial<NonNullable<ParsedStream['parsedFile']>> = {}
): ParsedStream {
  const unrelated = file.resolution === '2160p';
  return {
    id: addon,
    type: 'debrid',
    filename: unrelated ? 'Catching.Fire.2160p.mkv' : filename,
    torrent: { infoHash: unrelated ? 'a'.repeat(40) : infoHash },
    service: { id: 'torbox', cached: true },
    addon: { instanceId: addon, preset: { id: addon } },
    parsedFile: {
      resolution: '1080p',
      languages: ['Spanish'],
      subtitles: [],
      audioChannels: [],
      audioTags: [],
      visualTags: [],
      ...file,
    },
  } as ParsedStream;
}

describe('required audio languages', () => {
  const context = {
    type: 'movie',
    getMetadata: async () => undefined,
    getReleaseDates: async () => undefined,
    getEpisodeAirDate: async () => undefined,
    getEpisodeRuntime: async () => undefined,
    getPermittedPatterns: async () => ({
      unrestricted: true,
      permitted: new Set<string>(),
    }),
    toExpressionContext: () => ({}),
  } as StreamContext;

  it('matches each selected label exactly and accepts all streams with no selection', async () => {
    const languages = [
      'Spanish',
      'Latino',
      'Spanish (Unknown)',
      'Unknown',
    ] as const;
    const streams = languages.map((language) =>
      makeStream(language, {
        languages: language === 'Unknown' ? [] : [language],
      })
    );

    for (const language of languages) {
      const filterer = new StreamFilterer({
        requiredLanguages: [language],
      } as UserData);
      assert.deepEqual(
        (await filterer.filter(streams, context)).map((stream) => stream.id),
        [language]
      );
    }

    const filterer = new StreamFilterer({} as UserData);
    assert.deepEqual(await filterer.filter(streams, context), streams);
  });

  function parseTorzStream(description: string): ParsedStream {
    const TorzParser = StremthruTorzPreset.getParser();
    const torz = new TorzParser({ instanceId: 'storz' } as Addon);
    const stream = torz.parse({
      infoHash: 'b'.repeat(40),
      fileIdx: 0,
      behaviorHints: { filename: 'Example.2026.1080p.AMZN.WEB-DL.H.264.mkv' },
      description,
    });
    assert.ok(!('skip' in stream));
    return stream;
  }

  for (const marker of ['🎙️', '🌐']) {
    it(`keeps the Torz Spanish audio region unknown for ${marker} 🇪🇸`, async () => {
      const stream = parseTorzStream(`${marker} 🇪🇸 🇬🇧\n💬 🇲🇽 🇫🇷`);
      assert.deepEqual(stream.parsedFile?.languages, [
        'Spanish (Unknown)',
        'English',
      ]);
      assert.deepEqual(stream.parsedFile?.subtitles, ['Latino', 'French']);

      const castilian = new StreamFilterer({
        requiredLanguages: ['Spanish'],
      } as UserData);
      const unknown = new StreamFilterer({
        requiredLanguages: ['Spanish (Unknown)'],
      } as UserData);
      assert.deepEqual(await castilian.filter([stream], context), []);
      assert.deepEqual(await unknown.filter([stream], context), [stream]);

      const formatter = new CustomFormatter(
        'Torz',
        "{stream.languageCodes::join(' · ')}",
        {
          userData: {} as UserData,
        }
      );
      assert.match(
        (await formatter.format(stream)).description,
        /SPANISH \(UNKNOWN\)/i
      );
    });
  }

  it('uses explicit Torz regional audio hints and lets detailed tracks replace the flag', () => {
    const explicit = parseTorzStream('🎙️ 🇲🇽 🇬🇧');
    assert.deepEqual(explicit.parsedFile?.languages, ['Latino', 'English']);

    for (const [language, title, expected] of [
      ['spa', 'Latin American', 'Latino'],
      ['es-ES', 'Castilian', 'Spanish'],
    ]) {
      const stream = parseTorzStream('🎙️ 🇪🇸 🇬🇧\n💬 🇲🇽');
      applyMediaInfo(
        stream,
        {
          chapters: false,
          tracks: [
            {
              type: 'audio',
              index: 1,
              language,
              title,
              codec: 'eac3',
              channels: 6,
            },
            {
              type: 'audio',
              index: 2,
              language: 'eng',
              codec: 'eac3',
              channels: 6,
            },
            { type: 'subtitle', index: 3, language: 'es-419' },
          ],
        },
        'stremthru'
      );
      assert.deepEqual(stream.parsedFile?.languages, [expected, 'English']);
      assert.deepEqual(stream.parsedFile?.subtitles, ['Latino']);
    }
  });
});

describe('stream audio scoring after deduplication', () => {
  for (const mergeBeforeScoring of [true, false]) {
    const timing = mergeBeforeScoring ? 'before' : 'after';

    it(`scores the surviving Peerflix stream when duplicates merge ${timing} initial scoring`, async () => {
      const userData = {
        presets: [{ instanceId: 'peerflix' }, { instanceId: 'meteor' }],
        services: [],
        sortCriteria: {
          global: [{ key: 'streamExpressionScore', direction: 'desc' }],
        },
        deduplicator: {
          enabled: true,
          keys: ['infoHash'],
          cached: 'single_result',
          merge: { enabled: true, fields: ['languages'] },
        },
        rankedStreamExpressions: [
          { expression: "/*FHD*/ resolution(streams, '1080p')", score: 50 },
          { expression: '/*No-RlsGroup*/ streams', score: -1 },
          { expression: "/*AAC*/ audioTag(streams, 'AAC')", score: 1000 },
          { expression: "/*UHD*/ resolution(streams, '2160p')", score: 800 },
        ],
      } as UserData;
      const ctx = {
        userData,
        addons: [],
        filterer: new StreamFilterer(userData),
        precomputer: new StreamPrecomputer(userData),
        deduplicator: new StreamDeduplicator(userData),
        sorter: new StreamSorter(userData),
        limiter: new StreamLimiter(userData),
        proxifier: new Proxifier(userData),
      } as AIOStreamsContext;
      const context = {
        type: 'movie',
        id: 'tt1951264',
        getPermittedPatterns: async () => ({
          unrestricted: true,
          permitted: new Set<string>(),
        }),
        toExpressionContext: () => ({}),
      } as StreamContext;

      const peerflix = makeStream('peerflix');
      const meteor = makeStream('meteor', {
        mediaInfoQuality: 'probe',
        audioTracks: [{ index: 1, lang: 'Spanish', codec: 'aac' }],
        audioTags: ['AAC'],
      });
      const unrelated = makeStream('other', { resolution: '2160p' });
      let streams = [peerflix, meteor, unrelated];

      if (mergeBeforeScoring) {
        streams = await ctx.deduplicator.deduplicate(streams);
        await ctx.precomputer.precomputePreferred(streams, context);
      } else {
        await ctx.precomputer.precomputePreferred(
          [peerflix, unrelated],
          context
        );
        await ctx.precomputer.precomputePreferred([meteor], context);
        assert.equal(peerflix.streamExpressionScore, 49);
      }

      const result = await processStreams(ctx, streams, context);

      assert.deepEqual(
        result.streams.map((stream) => stream.id),
        ['peerflix', 'other']
      );
      assert.deepEqual(peerflix.parsedFile?.audioTags, ['AAC']);
      assert.deepEqual(
        peerflix.parsedFile?.audioTracks,
        meteor.parsedFile?.audioTracks
      );
      assert.equal(peerflix.streamExpressionScore, 1049);
      assert.ok(peerflix.rankedStreamExpressionsMatched?.includes('AAC'));
      assert.equal(
        result.timings.precomputeSubTimings !== undefined,
        !mergeBeforeScoring
      );
    });
  }
});
