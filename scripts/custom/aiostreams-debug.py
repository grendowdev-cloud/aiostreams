#!/usr/bin/env python3
"""Compare two Stremio-compatible AIOStreams endpoints without logging secrets."""
import argparse
import concurrent.futures
import json
import math
import os
import re
import sys
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, unquote, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request

SCRIPT_DIR = Path(__file__).resolve().parent
CONFIG = SCRIPT_DIR / '.env'
INSTANCES = ('selection', 'grendow')
LABELS = {'file': 'file', 'hash': 'hash', 'media': 'media', 'media source': 'media_source',
          'video': 'video', 'audio': 'audio', 'languages': 'languages', 'rse': 'rse',
          'score': 'score', 'regex': 'regex', 'regex score': 'regex_score'}
JSON_FIELDS = {'filename': 'file', 'fileName': 'file', 'infoHash': 'hash', 'hash': 'hash',
               'mediaInfoQuality': 'media', 'mediaInfoSource': 'media_source',
               'languages': 'languages', 'audioTracks': 'audio_tracks', 'subtitleTracks': 'subtitle_tracks',
               'resolution': 'resolution', 'quality': 'quality', 'videoCodec': 'video_codec',
               'encode': 'encode', 'audioCodecs': 'audio_codecs', 'audioChannels': 'audio_channels',
               'audioTags': 'audio_tags', 'visualTags': 'visual_tags', 'subtitles': 'subtitles',
               'indexer': 'indexer', 'regexScore': 'regex_score',
               'streamExpressionScore': 'score', 'seScore': 'score', 'fileIdx': 'file_index',
               'score': 'score', 'size': 'size', 'bitrate': 'bitrate'}
TRACK_FIELDS = {'language', 'lang', 'codec', 'codecName', 'codec_name', 'profile', 'channels', 'channelLayout',
                'channel_layout', 'title', 'name', 'forced', 'default', 'format', 'formats', 'audioTags',
                'tag', 'tags', 'index', 'commentary', 'dub', 'original', 'hearingImpaired', 'visualImpaired'}
URL_RE = re.compile(r'(?i)\b(?:https?://|stremio://|magnet:)[^\s<>"\']+')
INVALID_EXPRESSION_RE = re.compile(r'\{invalid_expression\([^{}]+\)\}')
HASH_RE = re.compile(r'(?i)^[0-9a-f]{40}$|^[0-9a-f]{64}$|^[a-z2-7]{32}$')
VIDEO_EXTENSIONS = {'.avi', '.m2ts', '.m4v', '.mkv', '.mov', '.mp4', '.mpeg', '.mpg', '.ts', '.webm', '.wmv'}

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def load_config():
    if not CONFIG.is_file():
        raise ValueError('Falta scripts/custom/.env. Copia .env.example y completa sus variables.')
    if CONFIG.stat().st_mode & 0o077:
        raise ValueError('Permisos inseguros en .env. Ejecuta chmod 600 scripts/custom/.env.')

    values = {}
    for number, line in enumerate(CONFIG.read_text(encoding='utf-8-sig').splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, separator, value = line.partition('=')
        if not separator:
            raise ValueError(f'Línea {number} inválida en .env. Usa CLAVE=valor.')
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        values[key.strip()] = value

    endpoints = {}
    tokens = []
    for name in INSTANCES:
        prefix = f'AIO_{name.upper()}'
        base = values.get(f'{prefix}_BASE', '').rstrip('/')
        if not valid_base(base):
            raise ValueError(f'URL base inválida en {prefix}_BASE. Usa https://host/stremio/id.')
        raw_token = values.get(f'{prefix}_TOKEN', '')
        token = unquote(raw_token)
        if (
            not token
            or token in ('.', '..')
            or '/' in token
            or any(c.isspace() or ord(c) < 32 for c in token)
        ):
            raise ValueError(f'Completa {prefix}_TOKEN en scripts/custom/.env con el último segmento del manifest.')
        endpoints[name] = f'{base}/{quote(token, safe="")}'
        tokens.extend((raw_token, token))
    return endpoints, tokens


def valid_base(base):
    try:
        parts = urlsplit(base)
        if parts.port is not None and parts.port == 0:
            return False
    except ValueError:
        return False
    return (
        parts.scheme == 'https'
        and bool(parts.hostname)
        and '@' not in parts.netloc
        and '?' not in base
        and '#' not in base
        and not any(c.isspace() for c in base)
        and re.fullmatch(r'.*/stremio/[A-Za-z0-9._~-]+', parts.path) is not None
        and parts.path.rsplit('/', 1)[-1] not in ('.', '..', 'manifest.json')
    )


def sanitize(value, tokens):
    if isinstance(value, str):
        value = URL_RE.sub('[URL OMITIDA]', value)
        for token in tokens:
            if token:
                value = value.replace(token, '[REDACTED]').replace(quote(token, safe=''), '[REDACTED]')
        return value
    if isinstance(value, list):
        return [sanitize(v, tokens) for v in value]
    if isinstance(value, dict):
        return {k: sanitize(v, tokens) for k, v in value.items()}
    return value


def safe_value(v):
    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    if isinstance(v, list):
        return [safe_value(x) for x in v]
    if isinstance(v, dict):
        return {k: safe_value(x) for k, x in v.items() if k in TRACK_FIELDS}
    return None


def extract_json(text):
    decoder = json.JSONDecoder()
    # debug.jsonf may appear after ordinary formatter lines.
    for m in re.finditer(r'(?m)^\s*\{', text):
        try:
            val, _ = decoder.raw_decode(text[m.start():].lstrip())
            if isinstance(val, dict):
                yield val
        except ValueError:
            continue


def extract(stream, index, tokens):
    description = stream.get('description') or stream.get('title') or ''
    text = description if isinstance(description, str) else ''
    name = stream.get('name')
    out = {'index': index, 'name': name if isinstance(name, str) else ''}
    data = stream.get('streamData')
    if isinstance(data, dict):
        collect_fields(out, data)
        collect_fields(out, data.get('parsedFile'))
        collect_fields(out, data.get('torrent'))

    url = stream.get('url')
    if isinstance(url, str):
        try:
            path = urlsplit(url).path
        except ValueError:
            path = ''
        if path.startswith('/api/v1/debrid/playback/'):
            out['playback_route'] = 'aiostreams_debrid'
        elif path.startswith('/api/v1/proxy/'):
            out['playback_route'] = 'aiostreams_proxy'
        elif path:
            out['playback_route'] = 'external'

    for obj in extract_json(text):
        collect_fields(out, obj)
        for key in ('stream', 'mediaInfo', 'parsedFile', 'parsed'):
            collect_fields(out, obj.get(key))

    display = {}
    section = None
    for line in text.splitlines():
        line = line.strip()
        if line.startswith('---'):
            heading = line.upper()
            section = None
            if 'AUDIO TRACKS' in heading:
                section = 'audio_tracks'
            elif 'SUBTITLE TRACKS' in heading:
                section = 'subtitle_tracks'
            continue
        key, sep, val = line.partition(':')
        if sep and key.lower() in LABELS:
            field = LABELS[key.lower()]
            display[field] = val.strip()
            section = None
        elif section and '|' in line and not line.startswith(('{', '}', '[')):
            display.setdefault(section, []).extend(x.strip() for x in line.split('\\n') if x.strip())
    hints = stream.get('behaviorHints') or {}
    if not isinstance(hints, dict):
        hints = {}
    for field, value in (
        ('hash', stream.get('infoHash') or hints.get('infoHash')),
        ('file', hints.get('filename')),
        ('size', hints.get('videoSize')),
        ('file_index', stream.get('fileIdx')),
    ):
        if isinstance(value, (str, int, float)):
            out.setdefault(field, value)
    for field, value in display.items():
        if value and not (isinstance(value, str) and INVALID_EXPRESSION_RE.fullmatch(value)):
            out.setdefault(field, value)
    h = out.get('hash')
    if not isinstance(h, str) or not HASH_RE.fullmatch(h.strip()):
        out.pop('hash', None)
    else:
        out['hash'] = h.strip().lower()
    for k in ('score', 'regex_score'):
        if isinstance(out.get(k), str):
            try:
                out[k] = int(out[k])
            except ValueError:
                pass
    return sanitize(out, tokens)


def collect_fields(out, candidate):
    if not isinstance(candidate, dict):
        return
    for key, field in JSON_FIELDS.items():
        value = candidate.get(key)
        if value is not None and value != '':
            out.setdefault(field, safe_value(value))
    addon = candidate.get('addon')
    if isinstance(addon, dict):
        addon = addon.get('name')
    if isinstance(addon, str) and addon:
        out.setdefault('addon', addon)
    service = candidate.get('service')
    if isinstance(service, dict):
        if isinstance(service.get('id'), str) and service['id']:
            out.setdefault('service_id', service['id'])
        if isinstance(service.get('cached'), bool):
            out.setdefault('cached', service['cached'])


def fetch(endpoint, resource, timeout, tokens):
    url = f'{endpoint}/{resource}'
    request = Request(url, headers={'Accept': 'application/json', 'User-Agent': 'AIOStreams-local-debug/1.0'})
    try:
        with build_opener(NoRedirect()).open(request, timeout=timeout) as response:
            raw = response.read(64 * 1024 * 1024 + 1)
            if len(raw) > 64 * 1024 * 1024:
                raise ValueError('Respuesta demasiado grande')
            payload = json.loads(raw)
        streams = payload.get('streams') if isinstance(payload, dict) else None
        if not isinstance(streams, list):
            return {'error': 'Respuesta sin lista streams', 'streams': []}
        results = []
        errors = []
        statistics = []
        structured = 0
        for index, stream in enumerate(streams):
            if not isinstance(stream, dict):
                continue
            data = stream.get('streamData')
            if isinstance(data, dict):
                if data.get('type') == 'statistic':
                    statistics.append(sanitize({
                        field: stream[field]
                        for field in ('name', 'description')
                        if isinstance(stream.get(field), str)
                    }, tokens))
                    continue
                if data.get('type') == 'error':
                    message = stream.get('description')
                    known = ('Invalid password', 'User not found', 'Please configure the addon first')
                    errors.append(message if message in known else 'Error devuelto por la instancia')
                    continue
                if isinstance(data.get('parsedFile'), dict):
                    structured += 1
            results.append(extract(stream, index, tokens))
        result = {'streams': results, 'with_parsed_file': structured,
                  'errors': errors, 'statistics': statistics}
        if errors and not results:
            result['error'] = errors[0]
        return result
    except HTTPError as e:
        return {'error': f'HTTP {e.code}', 'streams': []}
    except (URLError, TimeoutError, OSError):
        return {'error': 'Error de conexión, DNS, TLS o timeout', 'streams': []}
    except ValueError:
        return {'error': 'JSON inválido o respuesta demasiado grande', 'streams': []}


def match(left, right):
    unused = set(range(len(right)))
    assignments = {}

    def filename(s):
        return str(s.get('file') or '').strip().casefold()

    def same_filename(a, b, *, allow_missing_extension=False):
        a_name, b_name = filename(a), filename(b)
        if not a_name or not b_name:
            return False
        if a_name == b_name:
            return True
        if not allow_missing_extension:
            return False
        a_stem, a_ext = os.path.splitext(a_name)
        b_stem, b_ext = os.path.splitext(b_name)
        return (
            (a_ext in VIDEO_EXTENSIONS and a_stem == b_name)
            or (b_ext in VIDEO_EXTENSIONS and b_stem == a_name)
        )

    def compatible_file(a, b):
        a_index, b_index = a.get('file_index'), b.get('file_index')
        if a_index is not None and b_index is not None:
            return a_index == b_index
        return (
            not filename(a)
            or not filename(b)
            or same_filename(a, b, allow_missing_extension=True)
        )

    # Pair exact identities before letting entries with missing metadata use them.
    for mode in ('hash_and_filename', 'hash', 'filename'):
        for i, a in enumerate(left):
            if i in assignments:
                continue
            candidates = []
            for j in sorted(unused):
                b = right[j]
                same_hash = bool(a.get('hash')) and a['hash'] == b.get('hash')
                if mode == 'filename':
                    matches = same_filename(a, b) and not (a.get('hash') and b.get('hash'))
                else:
                    matches = same_hash and compatible_file(a, b)
                    if mode == 'hash_and_filename':
                        matches = matches and same_filename(a, b, allow_missing_extension=True)
                if matches:
                    candidates.append(j)
            if candidates:
                assignments[i] = (candidates[0], mode, len(candidates) > 1)
                unused.remove(candidates[0])

    pairs, left_only = [], []
    for i, a in enumerate(left):
        if i not in assignments:
            left_only.append(a)
            continue
        j, mode, ambiguous = assignments[i]
        b = right[j]
        fields = sorted(set(a) | set(b))
        diffs = {k: {'selection': a.get(k), 'grendow': b.get(k)} for k in fields if k not in ('index', 'name') and a.get(k) != b.get(k)}
        pairs.append({'hash': a.get('hash') or b.get('hash'), 'file': a.get('file') or b.get('file'),
                      'matched_by': 'filename' if mode == 'filename' else 'hash',
                      'ambiguous': ambiguous, 'selection_index': a['index'], 'grendow_index': b['index'], 'differences': diffs})
    return {'matched': pairs, 'only_selection': left_only, 'only_grendow': [right[j] for j in sorted(unused)]}


def run(args):
    if not re.fullmatch(r'tt\d+', args.imdb):
        raise ValueError('ID IMDb inválido; ejemplo: tt1951264')
    if (args.season is None) != (args.episode is None):
        raise ValueError('Indica temporada y episodio juntos.')
    if args.season is not None and (args.season < 0 or args.episode < 1):
        raise ValueError('Temporada o episodio inválido.')
    if not math.isfinite(args.timeout) or args.timeout <= 0:
        raise ValueError('El timeout debe ser un número positivo de segundos.')
    kind = 'series' if args.season is not None else 'movie'
    identifier = args.imdb if kind == 'movie' else f'{args.imdb}:{args.season}:{args.episode}'
    resource = f'stream/{kind}/{identifier}.json'
    endpoints, tokens = load_config()
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futures = {
            name: pool.submit(fetch, endpoint, resource, args.timeout, tokens)
            for name, endpoint in endpoints.items()
        }
        results = {n: f.result() for n, f in futures.items()}
    left, right = results['selection'], results['grendow']
    comparison = None if 'error' in left or 'error' in right else match(left['streams'], right['streams'])
    report = {'type': kind, 'id': identifier, 'instances': results, 'comparison': comparison}
    for n, r in results.items():
        if 'error' in r:
            print(f"{n}: {r['error']}")
        else:
            print(f"{n}: {len(r['streams'])} streams, {r['with_parsed_file']} con metadatos estructurados, "
                  f"{len(r['statistics'])} estadísticas, {len(r['errors'])} errores")
    if comparison is not None:
        print(f"Coincidentes: {len(comparison['matched'])} | Solo SELection: {len(comparison['only_selection'])} | Solo Grendow: {len(comparison['only_grendow'])}")
        for pair in comparison['matched']:
            if pair['differences']:
                print(f"  {pair['hash'] or pair['file']}: {', '.join(pair['differences'])}")
    if args.output:
        target = Path(args.output)
        if target.resolve() == CONFIG:
            raise ValueError('El informe necesita una ruta diferente de .env.')
    else:
        reports = SCRIPT_DIR / 'reports'
        reports.mkdir(mode=0o700, exist_ok=True)
        target = reports / f'aiostreams-{identifier.replace(":", "-")}.json'
    flags = os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW
    flags |= os.O_TRUNC if args.overwrite else os.O_EXCL
    with os.fdopen(os.open(target, flags, 0o600), 'w', encoding='utf-8') as output:
        os.fchmod(output.fileno(), 0o600)
        json.dump(report, output, ensure_ascii=False, indent=2)
        output.write('\n')
    print(f'Informe: {target}')
    return 0 if comparison is not None else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    p = sub.add_parser('compare', help='Comparar resultados por IMDb ID')
    p.add_argument('imdb')
    p.add_argument('--season', type=int)
    p.add_argument('--episode', type=int)
    p.add_argument('--timeout', type=float, default=120)
    p.add_argument('-o', '--output')
    p.add_argument('--overwrite', action='store_true')
    args = parser.parse_args()
    try:
        return run(args)
    except FileExistsError:
        print('El informe ya existe; usa --overwrite o -o con otro nombre.', file=sys.stderr)
        return 2
    except (ValueError, OSError) as exc:
        # Only custom validation errors may be printed; avoid leaking paths/URLs from network errors.
        print(str(exc) if isinstance(exc, ValueError) and not isinstance(exc, json.JSONDecodeError) else 'Error al leer la configuración o escribir el informe.', file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 130

if __name__ == '__main__':
    sys.exit(main())
