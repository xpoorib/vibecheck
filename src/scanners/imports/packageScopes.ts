import type { FileIndex } from '../../core/fileIndex.js';
import type { PackageManifest } from '../project/packageJson.js';
import { parseManifest } from '../project/packageJson.js';

/**
 * Understands `package.json` scopes inside a repository, which matters for
 * monorepos: an import is "declared" if it appears in the nearest package.json
 * (or the workspace root).
 */
export class PackageScopes {
  private readonly manifests: Map<string, PackageManifest>;
  private readonly workspaceNames: Map<string, string>;
  private readonly rootDir: string;

  private constructor(
    rootDir: string,
    manifests: Map<string, PackageManifest>,
    workspaceNames: Map<string, string>,
  ) {
    this.rootDir = rootDir;
    this.manifests = manifests;
    this.workspaceNames = workspaceNames;
  }

  static async create(
    index: FileIndex,
    rootManifest: PackageManifest,
    options: { maxManifests?: number } = {},
  ): Promise<PackageScopes> {
    const manifests = new Map<string, PackageManifest>();
    manifests.set('', rootManifest);
    const workspaceNames = new Map<string, string>();
    if (rootManifest.name) workspaceNames.set(rootManifest.name, '');

    const candidates = index.files
      .filter((file) => /(^|\/)package\.json$/.test(file))
      .filter((file) => file.split('/').length <= 4)
      .slice(0, options.maxManifests ?? 100);

    await Promise.all(
      candidates.map(async (file) => {
        const directory = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
        if (directory === '') return;
        const raw = await index.read(file);
        const manifest = parseManifest(raw);
        if (!manifest.valid) return;
        manifests.set(directory, manifest);
        if (manifest.name) workspaceNames.set(manifest.name, directory);
      }),
    );

    return new PackageScopes(index.root, manifests, workspaceNames);
  }

  get root(): string {
    return this.rootDir;
  }

  /** The nearest package.json directory for a file ('' = repository root). */
  scopeOf(relativeFile: string): string {
    let directory = relativeFile.includes('/')
      ? relativeFile.slice(0, relativeFile.lastIndexOf('/'))
      : '';
    for (;;) {
      if (this.manifests.has(directory)) return directory;
      if (directory === '') return '';
      const nextSlash = directory.lastIndexOf('/');
      directory = nextSlash === -1 ? '' : directory.slice(0, nextSlash);
    }
  }

  /** All dependency names visible to a file (nearest scope plus root). */
  dependenciesOf(relativeFile: string): Set<string> {
    const names = new Set<string>();
    const scope = this.scopeOf(relativeFile);
    const add = (manifest: PackageManifest | undefined) => {
      if (!manifest) return;
      for (const key of [
        manifest.dependencies,
        manifest.devDependencies,
        manifest.peerDependencies,
        manifest.optionalDependencies,
      ]) {
        for (const name of Object.keys(key)) names.add(name);
      }
    };
    add(this.manifests.get(scope));
    if (scope !== '') add(this.manifests.get(''));
    return names;
  }

  isWorkspacePackage(name: string): boolean {
    return this.workspaceNames.has(name);
  }

  workspaceDirectory(name: string): string | undefined {
    return this.workspaceNames.get(name);
  }

  manifestFor(relativeFile: string): PackageManifest | undefined {
    return this.manifests.get(this.scopeOf(relativeFile)) ?? this.manifests.get('');
  }

  allManifests(): Array<{ directory: string; manifest: PackageManifest }> {
    return [...this.manifests.entries()].map(([directory, manifest]) => ({ directory, manifest }));
  }
}
