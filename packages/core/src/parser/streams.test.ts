import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
// Use the normal core entry point to initialise the parser's dependency graph.
import '../index.js';
import { UserDataSchema, type Addon } from '../db/schemas.js';
import { MeteorPreset } from '../presets/meteor.js';
import { LANGUAGES, normaliseReportedLanguage } from '../utils/index.js';
import StreamParser from './streams.js';

const parser = Object.create(StreamParser.prototype) as {
  convertISO6392ToLanguage: (code: string) => string | undefined;
  getAge: (stream: object, parsedStream: object) => number | undefined;
};

describe('convertISO6392ToLanguage', () => {
  it('maps ISO 639-2/B codes to the same language as their T codes', () => {
    assert.equal(parser.convertISO6392ToLanguage('ger'), 'German');
    assert.equal(parser.convertISO6392ToLanguage('fre'), 'French');
    assert.equal(parser.convertISO6392ToLanguage('dut'), 'Dutch');
    assert.equal(parser.convertISO6392ToLanguage('spa'), 'Spanish (Unknown)');
  });
});

describe('Spanish language preferences', () => {
  it('uses the regional filename hint over a generic Meteor audio label', () => {
    const MeteorParser = MeteorPreset.getParser();
    const meteor = new MeteorParser({ instanceId: 'meteor-test' } as Addon);

    for (const [filename, expected] of [
      ['Example.2024.1080p.Castellano.mp4', 'Spanish'],
      ['Example.2024.1080p.Latino.mp4', 'Latino'],
      ['Example.2024.1080p.mp4', 'Spanish (Unknown)'],
    ]) {
      const parsed = meteor.parse({
        infoHash: 'a'.repeat(40),
        behaviorHints: { filename },
        description: '🌐 es',
      });
      assert.ok(!('skip' in parsed));
      assert.deepEqual(parsed.parsedFile?.languages, [expected]);
    }
  });

  it('allows selecting unqualified Spanish and migrates legacy Castilian preferences', () => {
    assert.ok(LANGUAGES.includes('Spanish (Unknown)'));
    assert.deepEqual(
      UserDataSchema.shape.requiredLanguages.parse([
        'Spanish',
        'Latino',
        'Spanish (Unknown)',
      ]),
      ['Spanish', 'Latino', 'Spanish (Unknown)']
    );
    assert.deepEqual(
      UserDataSchema.shape.preferredLanguages.parse(['Castilian', 'Latino']),
      ['Spanish', 'Latino']
    );
  });

  it('classifies regional labels reported without a language code', () => {
    assert.equal(normaliseReportedLanguage('European Spanish'), 'Spanish');
    assert.equal(normaliseReportedLanguage('Spanish [Spain]'), 'Spanish');
    assert.equal(
      normaliseReportedLanguage('Spanish [Latinoamericano]'),
      'Latino'
    );
    assert.equal(
      normaliseReportedLanguage('English [Latinoamericano]'),
      'English'
    );
    assert.equal(normaliseReportedLanguage('Spanish'), 'Spanish (Unknown)');
    assert.equal(
      normaliseReportedLanguage('Spanish (SDH)'),
      'Spanish (Unknown)'
    );
  });
});

describe('getAge', () => {
  const ageOf = (msAgo: number) =>
    parser.getAge(
      {
        behaviorHints: {
          publishDate: new Date(Date.now() - msAgo).toISOString(),
        },
      },
      {}
    );

  it('rounds a publishDate up to the next full hour', () => {
    assert.equal(ageOf(2.2 * 60 * 60 * 1000), 3);
  });

  it('treats a publishDate in the future as brand new', () => {
    assert.equal(ageOf(-60 * 60 * 1000), 0);
  });
});
