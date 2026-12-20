/**
 * Tracks note names renamed during autosave so queued saves keep writing to
 * the renamed file. Each alias is temporary: once the old save queue drains,
 * the alias is released so a new note can safely reuse the old name.
 */
export class NoteAliases {
  private readonly aliases = new Map<string, string>();

  resolve(name: string): string {
    let current = name;
    const seen = new Set<string>();
    while (this.aliases.has(current) && !seen.has(current)) {
      seen.add(current);
      current = this.aliases.get(current)!;
    }
    return current;
  }

  follow(oldName: string, nextName: string): void {
    if (oldName !== nextName) this.aliases.set(oldName, nextName);
  }

  /** Release one old name so a fresh note may be created under it. */
  forget(name: string): void {
    this.aliases.delete(name);
  }

  /**
   * A real file now occupies (or vacated) this name: drop both an alias for
   * the name and any older alias that still pointed at it.
   */
  discard(name: string): void {
    this.aliases.delete(name);
    for (const [oldName, target] of this.aliases) {
      if (target === name) this.aliases.delete(oldName);
    }
  }

  /** Release an alias only if it still points at the expected target. */
  release(oldName: string, nextName: string): void {
    if (this.aliases.get(oldName) === nextName) this.aliases.delete(oldName);
  }

  target(name: string): string | undefined {
    return this.aliases.get(name);
  }

  has(name: string): boolean {
    return this.aliases.has(name);
  }
}
