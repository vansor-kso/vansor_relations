/** Collect the actual native bundle's dependency notices during a Vite build. */
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const NOTICE_NAME = /^(?:licen[cs]e|copying|notice|copyrights?|authors?)(?:$|[._-])/i;
const LICENSE_NAME = /^(?:licen[cs]e|copying)(?:$|[._-])/i;
const MAP_SOURCE = 'https://www.naturalearthdata.com/about/terms-of-use/';
const FALLBACK_DIRECTORY = fileURLToPath(new URL('./license-fallbacks/', import.meta.url));
const FALLBACKS = JSON.parse(readFileSync(path.join(FALLBACK_DIRECTORY, 'manifest.json'), 'utf8'));

/** Hash the exact bytes that will be included in the distributable package. */
function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Resolve a bundled module to its nearest dependency package, including scopes. */
function packageRoot(id) {
  const clean = id.replace(/^\0+/, '').split('?')[0];
  const marker = `${path.sep}node_modules${path.sep}`;
  const at = clean.lastIndexOf(marker);
  if (at < 0) return null;
  const segments = clean.slice(at + marker.length).split(path.sep);
  const count = segments[0]?.startsWith('@') ? 2 : 1;
  if (segments.length < count) return null;
  const directory = clean.slice(0, at + marker.length) + segments.slice(0, count).join(path.sep);
  return existsSync(path.join(directory, 'package.json')) ? directory : null;
}

/** Find license and attribution files without traversing package dependencies. */
function noticeFiles(directory) {
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isFile() && NOTICE_NAME.test(entry.name)) found.push(entry.name);
    if (entry.isDirectory() && /^(?:licenses?|licences?|notices?)$/i.test(entry.name)) {
      for (const child of readdirSync(path.join(directory, entry.name), { withFileTypes: true })) {
        if (child.isFile()) found.push(path.join(entry.name, child.name));
      }
    }
  }
  return found.sort();
}

/** Read SPDX metadata, rejecting packages that do not declare distribution terms. */
function declaredLicense(metadata) {
  const value = typeof metadata.license === 'string' ? metadata.license : metadata.license?.type;
  const legacy = metadata.licenses?.map(item => item.type).filter(Boolean).join(' OR ');
  const result = value || legacy;
  if (!result || /^(?:UNLICENSED|UNKNOWN|NONE)$/i.test(result)) {
    throw new Error(`Bundled package ${metadata.name}@${metadata.version} has no usable declared license. Review its upstream terms before shipping.`);
  }
  return result;
}

/** Preserve useful package attribution without embedding paths from the build host. */
function attribution(metadata) {
  const author = typeof metadata.author === 'string' ? metadata.author : metadata.author?.name;
  const repository = typeof metadata.repository === 'string' ? metadata.repository : metadata.repository?.url;
  return { ...(author ? { author } : {}), ...(repository ? { repository } : {}) };
}

/** Validate every dependency before replacing an earlier complete notice set. */
function preparePackage(directory) {
  const metadata = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
  if (!metadata.name || !metadata.version) throw new Error(`Incomplete package metadata in ${directory}`);
  const license = declaredLicense(metadata);
  const files = noticeFiles(directory).map(relative => ({
    name: relative.replaceAll(path.sep, '__'),
    source: `npm package: ${relative.replaceAll(path.sep, '/')}`,
    bytes: readFileSync(path.join(directory, relative)),
    isLicense: LICENSE_NAME.test(path.basename(relative)) || /^(?:licenses?|licences?)[/\\]/i.test(relative),
  }));
  let fallback;
  if (!files.some(file => file.isLicense && file.bytes.length > 100)) {
    // Some upstream npm archives omit their LICENSE file. Only reviewed exact
    // versions may use a checked-in copy fetched from that upstream release.
    const snapshot = FALLBACKS[`${metadata.name}@${metadata.version}`];
    if (snapshot && snapshot.license === license) {
      const bytes = readFileSync(path.join(FALLBACK_DIRECTORY, snapshot.file));
      if (digest(bytes) !== snapshot.sha256) throw new Error(`Reviewed upstream license snapshot changed for ${metadata.name}@${metadata.version}.`);
      fallback = `This npm release omits the full license text. An unchanged copy is supplied from its upstream source: ${snapshot.upstream}`;
      files.push({ name: 'UPSTREAM-LICENSE.txt', source: snapshot.upstream, bytes, isLicense: true });
    } else {
      throw new Error(`Full license text missing for bundled dependency ${metadata.name}@${metadata.version} (${license}). Add a reviewed, version-specific upstream license fallback in scripts/native-notices.mjs before shipping.`);
    }
  }
  if (files.some(file => file.bytes.length === 0)) throw new Error(`Empty license/notice file in ${metadata.name}@${metadata.version}.`);
  const slug = `${metadata.name.replace(/^@/, '').replaceAll('/', '__')}@${metadata.version}`.replace(/[^A-Za-z0-9@._+-]/g, '_');
  return { directory, name: metadata.name, version: metadata.version, license, slug, files, ...attribution(metadata), ...(fallback ? { fallback } : {}) };
}

/** Produce complete notices for native assets; never fetch remote license text. */
export function nativeNotices({ appDirectory }) {
  const app = path.resolve(appDirectory);
  return {
    name: 'vansor-native-third-party-notices',
    apply: 'build',
    writeBundle: {
      order: 'post',
      handler(output, bundle) {
        const moduleIds = new Set();
        for (const item of Object.values(bundle)) {
          if (item.type === 'chunk') for (const id of Object.keys(item.modules)) moduleIds.add(id);
        }
        // Vite extracts dependency CSS into assets, so its original modules may
        // disappear from JS chunks while their styles are still distributed.
        for (const id of this.getModuleIds()) {
          if (/\.(?:css|scss|sass|less)(?:\?|$)/i.test(id) && this.getModuleInfo(id)?.isIncluded !== false) moduleIds.add(id);
        }
        const roots = [...new Set([...moduleIds].map(packageRoot).filter(Boolean))];
        const packages = [];
        const errors = [];
        for (const directory of roots) {
          try { packages.push(preparePackage(directory)); } catch (error) { errors.push(error.message); }
        }
        if (errors.length) throw new Error(`Native third-party notice collection failed:\n${errors.join('\n')}`);
        packages.sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`, 'en'));
        if (!packages.some(item => item.name === '@nextcloud/vue') || !packages.some(item => item.name === 'leaflet')) {
          throw new Error('Native dependency discovery missed Nextcloud Vue or Leaflet. Do not package incomplete notices.');
        }
        const assets = Object.values(bundle).filter(item => /\.(?:js|css)$/.test(item.fileName)).map(item => {
          const bytes = readFileSync(path.resolve(output.dir, item.fileName));
          return { path: `${item.fileName.endsWith('.js') ? 'js' : 'css'}/${item.fileName}`, bytes: bytes.length, sha256: digest(bytes) };
        }).sort((a, b) => a.path.localeCompare(b.path));
        const target = path.join(app, 'resources/licenses');
        rmSync(target, { recursive: true, force: true });
        mkdirSync(target, { recursive: true });
        const manifest = { schemaVersion: 1, generatedBy: 'scripts/native-notices.mjs', assets, packages: [], mapData: { provider: 'Natural Earth', license: 'public domain', source: MAP_SOURCE } };
        const lines = [
          '# Third-party notices', '',
          'Generated from the modules and styles included in the compiled native frontend. Full upstream license and notice texts are included under `resources/licenses`. Build tools that are not distributed in the app are excluded.', '',
          '## Bundled packages', '',
        ];
        for (const item of packages) {
          const entry = { name: item.name, version: item.version, license: item.license, ...attribution(item), ...(item.fallback ? { fallback: item.fallback } : {}), files: [] };
          lines.push(`### ${item.name} ${item.version}`, '', `License: ${item.license}.`, '');
          if (item.author) lines.push(`Upstream attribution: ${item.author}.`, '');
          if (item.repository) lines.push(`Upstream source: ${item.repository}`, '');
          if (item.fallback) lines.push(item.fallback, '');
          mkdirSync(path.join(target, item.slug), { recursive: true });
          for (const file of item.files) {
            const relative = `resources/licenses/${item.slug}/${file.name}`;
            writeFileSync(path.join(app, relative), file.bytes);
            entry.files.push({ path: relative, source: file.source, bytes: file.bytes.length, sha256: digest(file.bytes), fullLicense: file.isLicense });
            lines.push(`- [${file.name}](${relative})`);
          }
          lines.push('');
          manifest.packages.push(entry);
        }
        lines.push('## Bundled map data', '', `The coarse world land geometry comes from Natural Earth and is public domain. Source and terms: ${MAP_SOURCE}`, '', 'The default map uses bundled geometry and does not request external map tiles or send addresses to a geocoder.', '');
        writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
        writeFileSync(path.join(app, 'THIRD_PARTY_NOTICES.md'), lines.join('\n'));
        this.info(`Prepared complete third-party notices for ${packages.length} bundled packages.`);
      },
    },
  };
}
