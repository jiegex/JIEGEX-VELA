import type { VelaMediaSource, VelaMediaRoute } from "../../vela-contract/src/types";

export type SourceAdapterKind = "M3U" | "XTREAM" | "CMS_JSON" | "UZ_JS" | "WEB";

export interface SourceDefinition {
  id: string;
  name: string;
  kind: SourceAdapterKind;
  enabled: boolean;
  config: Record<string, string | number | boolean>;
}

export interface SourceAdapter {
  readonly kind: SourceAdapterKind;
  load(definition: SourceDefinition): Promise<VelaMediaSource[]>;
  resolve?(definition: SourceDefinition, media: VelaMediaSource): Promise<VelaMediaRoute[]>;
}

export interface SourceLoadResult {
  sourceId: string;
  items: VelaMediaSource[];
  loadedAt: number;
  error?: string;
}

export class SourceManager {
  private readonly adapters = new Map<SourceAdapterKind, SourceAdapter>();
  private readonly definitions = new Map<string, SourceDefinition>();

  registerAdapter(adapter: SourceAdapter): void {
    this.adapters.set(adapter.kind, adapter);
  }

  registerSource(definition: SourceDefinition): void {
    if (!definition.id.trim()) throw new Error("Source id is required");
    this.definitions.set(definition.id, { ...definition, config: { ...definition.config } });
  }

  setEnabled(sourceId: string, enabled: boolean): boolean {
    const current = this.definitions.get(sourceId);
    if (!current) return false;
    this.definitions.set(sourceId, { ...current, enabled });
    return true;
  }

  listSources(): SourceDefinition[] {
    return [...this.definitions.values()].map((item) => ({
      ...item,
      config: { ...item.config },
    }));
  }

  async loadSource(sourceId: string): Promise<SourceLoadResult> {
    const definition = this.definitions.get(sourceId);
    if (!definition) throw new Error(`Unknown source: ${sourceId}`);
    if (!definition.enabled) throw new Error(`Source is disabled: ${sourceId}`);

    const adapter = this.adapters.get(definition.kind);
    if (!adapter) throw new Error(`No adapter registered for source kind: ${definition.kind}`);

    try {
      const items = await adapter.load(definition);
      return { sourceId, items, loadedAt: Date.now() };
    } catch (error) {
      return {
        sourceId,
        items: [],
        loadedAt: Date.now(),
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async loadEnabledSources(): Promise<SourceLoadResult[]> {
    const enabled = [...this.definitions.values()].filter((source) => source.enabled);
    return Promise.all(enabled.map((source) => this.loadSource(source.id)));
  }
}
